'use client';

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { RecitationDiagnosticsRecorder } from './recitation-diagnostics.ts';

export type VoiceStatus = 'unloaded' | 'downloading' | 'loading' | 'ready' | 'starting' | 'listening' | 'stopping' | 'error';
export type VoiceResult = { text: string; isFinal: boolean; utteranceId: string };
export type VoiceDiagnostics = { available: boolean; seconds: number; events: number; note: (kind: string, data?: Record<string, unknown>) => void; download: () => void };
type RuntimeMessage = { type: string; phase?: 'downloading' | 'loading'; loaded?: number; total?: number; sessionId?: string; utteranceId?: string | number; sequence?: number; text?: string; isFinal?: boolean; message?: string; event?: string; packVersion?: string; [key: string]: unknown };

/** Applies the worker's stable session/utterance protocol before UI delivery.
 * Reordered, repeated, malformed, and already-final packets cannot reopen text. */
export class RecitationResultGate {
  private session: string | null = null;
  private retired = new Set<string>();
  private current: { id: string; final: boolean; signature: string } | null = null;
  private greatestNumericId = -1;

  begin(sessionId: string | null) {
    this.session = sessionId;
    this.retired.clear();
    this.current = null;
    this.greatestNumericId = -1;
  }

  accept(message: RuntimeMessage): VoiceResult | null {
    if (message.type !== 'result' || !this.session || message.sessionId !== this.session
      || typeof message.text !== 'string' || typeof message.isFinal !== 'boolean') return null;
    const rawId = message.utteranceId;
    if (!(typeof rawId === 'string' && rawId.length > 0)
      && !(typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId >= 0)) return null;
    if (typeof rawId === 'number' && rawId < this.greatestNumericId) return null;
    const id = String(rawId);
    if (this.retired.has(id) || (this.current?.id === id && this.current.final)) return null;
    if (this.current?.id !== id) {
      if (this.current) this.retired.add(this.current.id);
      this.current = { id, final: false, signature: '' };
    }
    if (typeof rawId === 'number') this.greatestNumericId = rawId;
    const signature = JSON.stringify([message.text, message.isFinal]);
    if (signature === this.current.signature) return null;
    this.current.signature = signature;
    this.current.final = message.isFinal;
    return { text: message.text, isFinal: message.isFinal, utteranceId: `${this.session}:${id}` };
  }
}

/** Owns microphone lifetime and sends PCM only to a same-origin local Worker. */
export function useOfflineRecitation(onResult: (result: VoiceResult) => void, active = true, options: { diagnostics?: boolean; rawMicrophone?: boolean } = {}) {
  const [status, setStatus] = useState<VoiceStatus>('unloaded');
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const [cacheWarning, setCacheWarning] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [inputKind, setInputKind] = useState<'microphone' | 'sample'>('microphone');
  const workerRef = useRef<Worker | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureRef = useRef<AudioWorkletNode | null>(null);
  const sessionRef = useRef<string | null>(null);
  const generationRef = useRef(0);
  const resultGateRef = useRef(new RecitationResultGate());
  const sequenceRef = useRef(0);
  const pendingRef = useRef(new Map<number, number>());
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushRef = useRef<(() => void) | null>(null);
  const sampleSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const startingRef = useRef(false);
  const activeRef = useRef(active);
  const stopRequestRef = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  const sampleAbortRef = useRef<AbortController | null>(null);
  const resultRef = useRef(onResult);
  const mountedRef = useRef(true);
  const optionsRef = useRef(options);
  useEffect(() => { optionsRef.current = options; }, [options]);
  const diagnosticsRef = useRef(new RecitationDiagnosticsRecorder());
  const packVersionRef = useRef<string | null>(null);
  const lastLevelEventRef = useRef(0);
  const [diagState, setDiagState] = useState({ available: false, seconds: 0, events: 0 });
  useEffect(() => { resultRef.current = onResult; }, [onResult]);

  // Stop hardware immediately, while leaving the worklet's already-captured
  // samples available to flush. No new microphone audio is recorded after this.
  const stopInput = useCallback(() => {
    sampleAbortRef.current?.abort(); sampleAbortRef.current = null;
    const source = sampleSourceRef.current; sampleSourceRef.current = null;
    if (source) { source.onended = null; try { source.stop(); } catch { /* It may not have started. */ } source.disconnect(); }
    startingRef.current = false;
    streamRef.current?.getTracks().forEach((track) => { track.onended = null; track.stop(); }); streamRef.current = null;
  }, []);
  const closeMicrophone = useCallback(() => {
    stopInput();
    flushRef.current?.(); flushRef.current = null;
    const capture = captureRef.current; captureRef.current = null;
    if (capture) { capture.port.onmessage = null; capture.port.close(); capture.disconnect(); }
    const context = contextRef.current; contextRef.current = null;
    if (context) { context.onstatechange = null; if (context.state !== 'closed') void context.close().catch(() => undefined); }
    if (mountedRef.current) setMicLevel(0);
  }, [stopInput]);
  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = null;
  }, []);
  const finishStopRequest = useCallback(() => {
    stopRequestRef.current?.resolve(); stopRequestRef.current = null;
  }, []);
  const fail = useCallback((message: string) => {
    generationRef.current++; sessionRef.current = null;
    resultGateRef.current.begin(null); finishStopRequest();
    closeMicrophone(); clearWatchdog();
    workerRef.current?.terminate(); workerRef.current = null;
    pendingRef.current.clear();
    diagnosticsRef.current.event('fail', { message });
    diagnosticsRef.current.finish();
    const recorder = diagnosticsRef.current;
    if (mountedRef.current) { setError(message); setStatus('error'); setDiagState({ available: recorder.hasData, seconds: recorder.seconds, events: recorder.eventCount }); }
  }, [closeMicrophone, clearWatchdog, finishStopRequest]);
  const armWatchdog = useCallback((milliseconds: number, message: string) => {
    clearWatchdog(); watchdogRef.current = setTimeout(() => fail(message), milliseconds);
  }, [clearWatchdog, fail]);
  const cancel = useCallback(() => {
    generationRef.current++; sessionRef.current = null;
    resultGateRef.current.begin(null); finishStopRequest();
    closeMicrophone(); clearWatchdog();
    workerRef.current?.terminate(); workerRef.current = null;
    pendingRef.current.clear();
    diagnosticsRef.current.event('cancel');
    diagnosticsRef.current.finish();
    const recorder = diagnosticsRef.current;
    if (mountedRef.current) { setStatus('unloaded'); setError(null); setProgress({ loaded: 0, total: 0 }); setDiagState({ available: recorder.hasData, seconds: recorder.seconds, events: recorder.eventCount }); }
  }, [closeMicrophone, clearWatchdog, finishStopRequest]);

  const handleMessage = useCallback((message: RuntimeMessage) => {
    if (!message || typeof message !== 'object') return;
    if (message.sessionId && message.sessionId !== sessionRef.current) return;
    if (['result', 'consumed', 'stopped'].includes(message.type)
      && (!sessionRef.current || message.sessionId !== sessionRef.current)) return;
    if (message.type === 'progress') {
      if (sessionRef.current || startingRef.current) return;
      if (mountedRef.current) {
        setStatus(message.phase === 'loading' ? 'loading' : 'downloading');
        setProgress({ loaded: message.loaded ?? 0, total: message.total ?? 0 });
      }
      armWatchdog(180000, 'The voice engine stopped responding. Try loading it again.');
    } else if (message.type === 'ready') {
      packVersionRef.current = typeof message.packVersion === 'string' ? message.packVersion : null;
      if (sessionRef.current || startingRef.current) return;
      clearWatchdog(); if (mountedRef.current) { setStatus('ready'); setError(null); }
    } else if (message.type === 'result' && sessionRef.current) {
      const result = resultGateRef.current.accept(message);
      if (!result) return;
      diagnosticsRef.current.event('result', { text: result.text, isFinal: result.isFinal, utteranceId: result.utteranceId });
      if (mountedRef.current) setTranscript(result.text);
      resultRef.current(result);
    } else if (message.type === 'diagnostic') {
      diagnosticsRef.current.event(`worker:${message.event ?? 'unknown'}`, Object.fromEntries(Object.entries(message).filter(([key]) => !['type', 'sessionId', 'event'].includes(key))));
    } else if (message.type === 'consumed' && message.sequence !== undefined) {
      pendingRef.current.delete(message.sequence);
    } else if (message.type === 'stopped') {
      clearWatchdog(); sessionRef.current = null; resultGateRef.current.begin(null);
      pendingRef.current.clear(); finishStopRequest(); if (mountedRef.current) setStatus('ready');
      diagnosticsRef.current.event('stopped');
      diagnosticsRef.current.finish();
      const recorder = diagnosticsRef.current;
      if (mountedRef.current) setDiagState({ available: recorder.hasData, seconds: recorder.seconds, events: recorder.eventCount });
    } else if (message.type === 'error') {
      fail(message.message || 'The voice engine could not start. Please try again.');
    } else if (message.type === 'cache-warning') {
      if (mountedRef.current) setCacheWarning(message.message || 'The voice pack could not be saved for offline use.');
    } else if (message.type === 'cleared') {
      cancel();
    }
  }, [armWatchdog, clearWatchdog, fail, cancel, finishStopRequest]);

  const load = useCallback(() => {
    if (workerRef.current) return;
    if (!window.isSecureContext || !window.Worker || !window.WebAssembly) {
      setError('Offline recognition needs a browser with microphone and WebAssembly support, opened over HTTPS or localhost.'); setStatus('error'); return;
    }
    setError(null); setCacheWarning(null); setStatus('loading'); setProgress({ loaded: 0, total: 0 });
    try {
      const worker = new Worker('/offline-recitation/recognizer-worker.js');
      workerRef.current = worker;
      worker.onmessage = ({ data }: MessageEvent<RuntimeMessage>) => { if (workerRef.current === worker) handleMessage(data); };
      worker.onerror = () => { if (workerRef.current === worker) fail('The voice engine could not run in this browser. Reload the pack or try a device with more available memory.'); };
      worker.onmessageerror = () => { if (workerRef.current === worker) fail('The voice engine returned an unreadable response. Please reload it.'); };
      worker.postMessage({ type: 'load' });
      armWatchdog(180000, 'The voice engine took too long to load. Check your connection and available storage, then retry.');
      void navigator.storage?.persist?.().catch(() => false);
    } catch { fail('The voice engine could not be loaded. Please try again.'); }
  }, [fail, armWatchdog, handleMessage]);

  const openAudioContext = useCallback(async () => {
    if (!window.AudioWorkletNode) throw new Error('This browser does not support audio processing. Try a recent Safari, Chrome, or Edge.');
    let context: AudioContext;
    try { context = new AudioContext({ sampleRate: 16000, latencyHint: 'interactive' }); }
    catch { context = new AudioContext({ latencyHint: 'interactive' }); }
    contextRef.current = context;
    // resume() is invoked synchronously when start/startSample is clicked,
    // before fetching audio or waiting for a microphone permission response.
    await context.resume();
    // Prepare the processor before opening microphone hardware. Fetching this
    // module after permission would leave a live microphone with no capture
    // connection, dropping the user's first words on a slower connection.
    await context.audioWorklet.addModule('/audio/recitation-capture.js');
    return context;
  }, []);

  const createCapture = useCallback((context: AudioContext, generation: number, kind: 'microphone' | 'sample') => {
    if (generation !== generationRef.current || contextRef.current !== context || !activeRef.current) return null;
    const capture = new AudioWorkletNode(context, 'recitation-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    captureRef.current = capture;
    const sessionId = crypto.randomUUID(); sessionRef.current = sessionId;
    resultGateRef.current.begin(sessionId); sequenceRef.current = 0; pendingRef.current.clear();
    const recording = optionsRef.current.diagnostics === true;
    if (recording) {
      diagnosticsRef.current.begin({
        sessionId, kind, startedAt: new Date().toISOString(), userAgent: navigator.userAgent,
        hardwareConcurrency: navigator.hardwareConcurrency, deviceMemory: (navigator as { deviceMemory?: number }).deviceMemory,
        rawMicrophone: optionsRef.current.rawMicrophone === true, packVersion: packVersionRef.current,
      });
      lastLevelEventRef.current = 0;
      setDiagState({ available: false, seconds: 0, events: 0 });
    }
    workerRef.current?.postMessage({ type: 'start', sessionId, ...(recording ? { diagnostics: true } : {}) });
    capture.port.onmessage = ({ data }) => {
      if (!data || typeof data !== 'object' || captureRef.current !== capture) return;
      if (data.type === 'flushed') { if (captureRef.current === capture) flushRef.current?.(); return; }
      // A stop retires asynchronous starts immediately, but this exact capture
      // may still be draining its final PCM before the worker's stop command.
      if (sessionRef.current !== sessionId || data.type !== 'audio') return;
      const samples = data.samples;
      if (!(samples instanceof Float32Array) || !samples.length || samples.length > 16000) {
        fail('The microphone supplied an invalid audio packet. Restart recitation to continue.');
        return;
      }
      const sequence = ++sequenceRef.current;
      pendingRef.current.set(sequence, samples.length);
      const queued = [...pendingRef.current.values()].reduce((sum, length) => sum + length, 0);
      if (queued > 16000 * 12) {
        fail(kind === 'sample' ? 'This device could not keep up with the sample. Close other apps and try again.' : 'This device could not keep up with live recognition. The microphone has stopped. Close other apps and try again.');
        return;
      }
      if (mountedRef.current) setMicLevel(Number.isFinite(data.level) ? Math.max(0, Math.min(1, data.level)) : 0);
      if (diagnosticsRef.current.active) {
        diagnosticsRef.current.addPcm(samples);
        const now = performance.now();
        if (now - lastLevelEventRef.current >= 500) { lastLevelEventRef.current = now; diagnosticsRef.current.event('level', { level: data.level, queuedSamples: queued }); }
      }
      workerRef.current?.postMessage({ type: 'audio', sessionId, sequence, sampleRate: 16000, samples }, [samples.buffer]);
    };
    capture.onprocessorerror = () => { if (generation === generationRef.current) fail('Audio processing stopped. Reload the voice engine and try again.'); };
    // The worklet writes silent output. This connection drives processing;
    // neither sample audio nor the microphone is played through the speakers.
    capture.connect(context.destination);
    context.onstatechange = () => {
      if (contextRef.current === context && context.state !== 'running' && generation === generationRef.current)
        fail(kind === 'sample' ? 'The sample was interrupted. Return to the reader and try again.' : 'The microphone was interrupted. Return to the reader and start again.');
    };
    return capture;
  }, [fail]);

  const start = useCallback(async () => {
    if (!workerRef.current || status !== 'ready' || !activeRef.current || document.hidden || startingRef.current || sessionRef.current) return false;
    startingRef.current = true; setInputKind('microphone');
    const generation = ++generationRef.current;
    setError(null); setStatus('starting'); setElapsed(0); setTranscript('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser does not support microphone processing. Try a recent Safari, Chrome, or Edge.');
      const context = await openAudioContext();
      if (generation !== generationRef.current) return false;
      const raw = optionsRef.current.rawMicrophone === true;
      const audioConstraints = { channelCount: 1, echoCancellation: !raw, noiseSuppression: !raw, autoGainControl: !raw };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      if (generation !== generationRef.current) { stream.getTracks().forEach((track) => track.stop()); return false; }
      streamRef.current = stream;
      const capture = createCapture(context, generation, 'microphone');
      if (!capture || generation !== generationRef.current) return false;
      const track = stream.getAudioTracks()[0];
      if (diagnosticsRef.current.active && track) {
        const settings = track.getSettings?.();
        diagnosticsRef.current.setMeta({
          contextSampleRate: context.sampleRate, contextState: context.state, requestedConstraints: audioConstraints,
          micSettings: settings ? { sampleRate: settings.sampleRate, channelCount: settings.channelCount, echoCancellation: settings.echoCancellation, noiseSuppression: settings.noiseSuppression, autoGainControl: settings.autoGainControl } : null,
          micCapabilities: track.getCapabilities?.() ?? null,
          micLabel: track.label ?? null,
        });
      }
      context.createMediaStreamSource(stream).connect(capture);
      for (const track of stream.getAudioTracks()) track.onended = () => { if (generation === generationRef.current) fail('Microphone access ended. Tap start to reconnect.'); };
      startingRef.current = false; setStatus('listening'); return true;
    } catch (reason) {
      if (generation !== generationRef.current) return false;
      const denied = reason instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(reason.name);
      const missing = reason instanceof DOMException && reason.name === 'NotFoundError';
      const failedSession = sessionRef.current;
      generationRef.current++; closeMicrophone(); sessionRef.current = null; resultGateRef.current.begin(null);
      if (failedSession) workerRef.current?.postMessage({ type: 'stop', sessionId: failedSession });
      setStatus('ready');
      setError(denied ? 'Microphone access was denied. Allow it in your browser’s site settings, then tap start.' : missing ? 'No microphone was found. Connect a microphone and try again.' : reason instanceof Error ? reason.message : 'Microphone unavailable. Please try again.');
      return false;
    }
  }, [status, closeMicrophone, fail, openAudioContext, createCapture]);

  const stop = useCallback((immediate = false): Promise<void> => {
    if (stopRequestRef.current) {
      if (immediate) stopInput();
      return stopRequestRef.current.promise;
    }
    const sessionId = sessionRef.current;
    if (!sessionId) {
      if (contextRef.current || startingRef.current) { generationRef.current++; closeMicrophone(); if (mountedRef.current) setStatus(workerRef.current ? 'ready' : 'unloaded'); }
      return Promise.resolve();
    }
    let resolveStop!: () => void;
    const promise = new Promise<void>((resolve) => { resolveStop = resolve; });
    stopRequestRef.current = { promise, resolve: resolveStop };
    // Permission/start callbacks become stale immediately. Capture messages are
    // identified by their exact port/session and can finish draining safely.
    generationRef.current++;
    stopInput();
    if (mountedRef.current) setStatus('stopping');
    void (async () => {
      try {
        const capture = captureRef.current;
        if (capture) await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 200);
          flushRef.current = () => { clearTimeout(timer); resolve(); };
          capture.port.postMessage({ type: 'flush' });
        });
        if (sessionRef.current !== sessionId) return;
        closeMicrophone();
        workerRef.current?.postMessage({ type: 'stop', sessionId });
        armWatchdog(30000, 'The last words could not be processed. Your microphone is stopped; reload the engine to continue.');
      } catch { fail('The microphone has stopped, but its last words could not be processed. Reload the engine to continue.'); }
    })();
    // Resolve only after the worker emits its final transcript and stopped,
    // or cancellation/error retires the session. Callers can safely await it.
    return promise;
  }, [closeMicrophone, stopInput, armWatchdog, fail]);

  const startSample = useCallback(async () => {
    if (!workerRef.current || status !== 'ready' || !activeRef.current || document.hidden || startingRef.current || sessionRef.current) return false;
    startingRef.current = true; setInputKind('sample');
    const generation = ++generationRef.current;
    setError(null); setStatus('starting'); setElapsed(0); setTranscript('');
    try {
      const context = await openAudioContext();
      if (generation !== generationRef.current) return false;
      const abort = new AbortController(); sampleAbortRef.current = abort;
      const response = await fetch('/offline-recitation/sample.wav', { signal: abort.signal });
      if (!response.ok) throw new Error('The sample could not be loaded. Try while connected to the internet.');
      if (generation !== generationRef.current) return false;
      const audio = await context.decodeAudioData(await response.arrayBuffer());
      if (generation !== generationRef.current) return false;
      sampleAbortRef.current = null;
      const capture = createCapture(context, generation, 'sample');
      if (!capture || generation !== generationRef.current) return false;
      const source = context.createBufferSource();
      source.buffer = audio;
      sampleSourceRef.current = source;
      source.onended = () => { if (generation === generationRef.current && sampleSourceRef.current === source) void stop(); };
      source.connect(capture);
      source.start();
      startingRef.current = false; setStatus('listening');
      return true;
    } catch (reason) {
      if (generation !== generationRef.current) return false;
      const failedSession = sessionRef.current;
      generationRef.current++; closeMicrophone(); sessionRef.current = null; resultGateRef.current.begin(null);
      if (failedSession) workerRef.current?.postMessage({ type: 'stop', sessionId: failedSession });
      setStatus('ready');
      setError(reason instanceof Error ? reason.message : 'The sample could not be opened.'); return false;
    }
  }, [status, stop, closeMicrophone, openAudioContext, createCapture]);

  const removePack = useCallback(async () => {
    if (sessionRef.current || startingRef.current) return;
    // Repair must work before the failed engine can load. Releasing it first
    // also frees memory and its cross-tab pack lock before deleting owned data.
    cancel();
    const generation = ++generationRef.current;
    startingRef.current = true; setStatus('loading'); setCacheWarning(null);
    try {
      const remove = async () => {
        if (generation !== generationRef.current) return;
        if (!globalThis.caches) throw new Error('This browser cannot access saved voice files. Check its site storage settings.');
        for (const key of await caches.keys()) {
          if (generation !== generationRef.current) return;
          if (key.startsWith('hifz-offline-recitation-')) await caches.delete(key);
        }
      };
      if (navigator.locks) await navigator.locks.request('hifz-voice-pack', remove);
      else await remove();
      if (generation === generationRef.current && mountedRef.current) {
        startingRef.current = false; setStatus('unloaded'); setProgress({ loaded: 0, total: 0 });
      }
    } catch (reason) {
      if (generation === generationRef.current) fail(reason instanceof Error ? reason.message : 'Saved voice files could not be removed. Please retry.');
    }
  }, [cancel, fail]);
  useEffect(() => {
    if (status !== 'listening') return;
    const startedAt = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [status]);
  useEffect(() => {
    const hide = () => { if (document.hidden) void stop(true); };
    const leave = () => { void stop(true); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', leave); };
  }, [stop]);
  const stopOnReaderExit = useEffectEvent(() => { void stop(true); });
  // Run during the visibility commit, before an older async click callback can
  // request a microphone or play the sample for a reader that is now hidden.
  useLayoutEffect(() => {
    activeRef.current = active;
    return () => { if (active) stopOnReaderExit(); };
  }, [active]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // A normal navigation must not discard queued final words. The stop
      // watchdog bounds retirement; explicit cancel/error still retire at once.
      // Reader's final-result callback may persist evidence after it unmounts.
      void stop(true).finally(() => { if (!mountedRef.current) cancel(); });
    };
  }, [stop, cancel]);
  const diagnosticsNote = useCallback((kind: string, data?: Record<string, unknown>) => {
    const recorder = diagnosticsRef.current;
    if (recorder.active || recorder.hasData) recorder.event(kind, data);
  }, []);
  const diagnosticsDownload = useCallback(() => {
    const recorder = diagnosticsRef.current;
    if (!recorder.hasData || typeof document === 'undefined') return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    recorder.setMeta({ baseName: `hifz-voice-diagnostic-${stamp}` });
    const files: [string, Blob][] = [[`hifz-voice-diagnostic-${stamp}.json`, new Blob([recorder.exportJson()], { type: 'application/json' })]];
    const wav = recorder.exportWav();
    if (wav) files.push([`hifz-voice-diagnostic-${stamp}.wav`, new Blob([wav.buffer as ArrayBuffer], { type: 'audio/wav' })]);
    for (const [name, blob] of files) {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = name; anchor.click();
      URL.revokeObjectURL(url);
    }
  }, []);
  const diagnostics: VoiceDiagnostics = { available: diagState.available && !['listening', 'starting', 'stopping'].includes(status), seconds: diagState.seconds, events: diagState.events, note: diagnosticsNote, download: diagnosticsDownload };
  return { status, progress, error, cacheWarning, micLevel, elapsed, transcript, inputKind, load, start, startSample, stop, cancel, removePack, diagnostics };
}
