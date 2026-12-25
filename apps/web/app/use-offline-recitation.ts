'use client';

import { voiceMeter } from './voice-shape.ts';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { RecitationDiagnosticsRecorder } from './recitation-diagnostics.ts';
import { bugReportSummary, saveBugReport } from './bug-reports.ts';
import type { LetterMessage } from './letter-reveal.ts';
import { prepareRecitationAudio } from './recitation-audio-start.js';

export type VoiceStatus = 'unloaded' | 'downloading' | 'verifying' | 'loading' | 'ready' | 'starting' | 'listening' | 'stopping' | 'error';
export type VoiceResult = { text: string; isFinal: boolean; utteranceId: string; hardCut?: boolean; wrongAt?: number; wrongText?: string; tailSamples?: number };
export type VoiceDiagnostics = { available: boolean; seconds: number; events: number; note: (kind: string, data?: Record<string, unknown>) => void; download: () => void; downloadNow: () => void };
export type RecordingFlag = { wordKey: string; atSeconds: number };
export type VoiceRecordingTake = { wav: Uint8Array; seconds: number; flags: RecordingFlag[] };
/** Opt-in user-owned recording of the microphone stream. Kept in memory while
 * listening; the reader decides whether to persist it after the session is
 * saved. Flags mark the audio position of words flagged for review. */
export type VoiceRecording = {
  active: boolean;
  noteFlag: (wordKey: string) => void;
  /** Detaches and returns the buffered WAV, or null when nothing usable was
   * captured. Calling it ends the in-memory recording. */
  takeWav: () => VoiceRecordingTake | null;
};
type RuntimeMessage = { type: string; hardCut?: boolean; phase?: 'downloading' | 'loading'; source?: 'cache' | 'network'; update?: boolean; saved?: boolean; loaded?: number; total?: number; sessionId?: string; utteranceId?: string | number; sequence?: number; text?: string; isFinal?: boolean; message?: string; event?: string; packVersion?: string; [key: string]: unknown };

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
    return { text: message.text, isFinal: message.isFinal, utteranceId: `${this.session}:${id}`, ...(message.isFinal && message.hardCut === true ? { hardCut: true } : {}), ...(message.isFinal && typeof message.tailSamples === 'number' ? { tailSamples: message.tailSamples } : {}), ...(typeof message.wrongAt === 'number' ? { wrongAt: message.wrongAt } : {}), ...(typeof message.wrongText === 'string' ? { wrongText: message.wrongText } : {}) };
  }
}

/** How much sound the browser may hold before handing it over. The smallest
 * buffer ('interactive', 10 ms) silently dropped 0.9 s of a real microphone in
 * three minutes; 200 ms dropped none of the same stream and adds ~30 ms. */
const CAPTURE_BUFFER_SECONDS = 0.2;

/** Owns microphone lifetime and sends PCM only to a same-origin local Worker. */
export function useOfflineRecitation(onResult: (result: VoiceResult) => void, active = true, options: { diagnostics?: boolean; rawMicrophone?: boolean; saveAudio?: boolean; developerMode?: boolean; followEngine?: boolean; onAudio?: (samples: Float32Array, sessionId: string) => void; onLetters?: (message: LetterMessage) => void; onCursor?: (cursor: { ordinal: number; dueIn: number | null; hold: boolean }) => void; onJump?: (jump: { here: number; start: number; completed: number }) => void } = {}) {
  const [status, setStatus] = useState<VoiceStatus>('unloaded');
  const [desktopMode, setDesktopMode] = useState(false);
  const [desktopAvailable, setDesktopAvailable] = useState(false);
  useEffect(() => {
    // Read the client URL after hydration; server markup keeps browser defaults.
    let disposed = false;
    queueMicrotask(() => {
      if (disposed) return;
      const location = window.location;
      const available = Boolean(location && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
      setDesktopAvailable(available);
      if (available && new URL(location.href).searchParams.get('voice') === 'desktop') setDesktopMode(true);
    });
    return () => { disposed = true; };
  }, []);
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const [cacheWarning, setCacheWarning] = useState<string | null>(null);
  const [packUpdate, setPackUpdate] = useState(false);
  const [savedPack, setSavedPack] = useState<{ version: string } | null>(null);
  // The worker was loaded with the word-by-word engine alone.
  const followOnlyRef = useRef(false);
  // The loudness changes many times a second and only moves the ring round the
  // microphone, so it goes straight to that button instead of through a render.
  const micButtonRef = useRef<HTMLButtonElement | null>(null);
  const showLevel = useCallback((level: number) => {
    const value = (Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0).toFixed(2);
    const button = micButtonRef.current;
    if (button && button.style.getPropertyValue('--mic-level') !== value) button.style.setProperty('--mic-level', value);
  }, []);
  const [elapsed, setElapsed] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [inputKind, setInputKind] = useState<'microphone' | 'sample'>('microphone');
  const workerRef = useRef<Worker | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const preparedAudioRef = useRef<ReturnType<typeof prepareRecitationAudio> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureRef = useRef<AudioWorkletNode | null>(null);
  const sessionRef = useRef<string | null>(null);
  const generationRef = useRef(0);
  const resultGateRef = useRef(new RecitationResultGate());
  const sequenceRef = useRef(0);
  const captureSessionRef = useRef<string | null>(null);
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
  const recordingRef = useRef<{ recorder: RecitationDiagnosticsRecorder; flags: RecordingFlag[] } | null>(null);
  const [recordingActive, setRecordingActive] = useState(false);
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
    const context = contextRef.current; contextRef.current = null; preparedAudioRef.current = null;
    if (context) { context.onstatechange = null; if (context.state !== 'closed') void context.close().catch(() => undefined); }
    voiceMeter.reset();
    showLevel(0);
  }, [showLevel, stopInput]);
  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = null;
  }, []);
  const finishStopRequest = useCallback(() => {
    stopRequestRef.current?.resolve(); stopRequestRef.current = null;
  }, []);
  // Developer mode keeps a finished diagnostic recording of every session in
  // IndexedDB so a bug report can be downloaded later. Persistence failures
  // are swallowed inside bug-reports.
  const persistBugReport = useCallback((reason: string) => {
    if (optionsRef.current.developerMode !== true) return;
    const recorder = diagnosticsRef.current;
    if (!recorder.hasData) return;
    const json = recorder.exportJson();
    void saveBugReport({
      id: crypto.randomUUID(),
      startedAt: recorder.startedAt ?? new Date().toISOString(),
      endedAt: new Date().toISOString(),
      reason,
      seconds: recorder.seconds,
      events: recorder.eventCount,
      json,
      wav: recorder.exportWav(),
      summary: bugReportSummary(json, reason),
    });
  }, []);
  const fail = useCallback((message: string) => {
    generationRef.current++; sessionRef.current = null;
    resultGateRef.current.begin(null); finishStopRequest();
    closeMicrophone(); clearWatchdog();
    workerRef.current?.terminate(); workerRef.current = null;
    pendingRef.current.clear();
    diagnosticsRef.current.event('fail', { message });
    diagnosticsRef.current.finish();
    persistBugReport(`fail: ${message}`);
    recordingRef.current = null;
    if (mountedRef.current) setRecordingActive(false);
    const recorder = diagnosticsRef.current;
    if (mountedRef.current) { setError(message); setStatus('error'); setPackUpdate(false); setDiagState({ available: recorder.hasData, seconds: recorder.seconds, events: recorder.eventCount }); }
  }, [closeMicrophone, clearWatchdog, finishStopRequest, persistBugReport]);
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
    persistBugReport('cancel');
    recordingRef.current = null;
    if (mountedRef.current) setRecordingActive(false);
    const recorder = diagnosticsRef.current;
    if (mountedRef.current) { setStatus('unloaded'); setError(null); setProgress({ loaded: 0, total: 0 }); setDiagState({ available: recorder.hasData, seconds: recorder.seconds, events: recorder.eventCount }); }
  }, [closeMicrophone, clearWatchdog, finishStopRequest, persistBugReport]);

  const handleMessage = useCallback((message: RuntimeMessage) => {
    if (!message || typeof message !== 'object') return;
    if (message.sessionId && message.sessionId !== sessionRef.current) return;
    if (['result', 'consumed', 'stopped'].includes(message.type)
      && (!sessionRef.current || message.sessionId !== sessionRef.current)) return;
    if (message.type === 'progress') {
      if (sessionRef.current || startingRef.current) return;
      if (mountedRef.current) {
        setStatus(message.phase === 'loading' ? 'loading' : message.source === 'cache' ? 'verifying' : 'downloading');
        setPackUpdate(message.update === true);
        setProgress({ loaded: message.loaded ?? 0, total: message.total ?? 0 });
      }
      armWatchdog(desktopMode ? 15000 : 180000, desktopMode ? 'Start the desktop engine on this computer, then retry or use the browser engine.' : 'The voice engine stopped responding. Try loading it again.');
    } else if (message.type === 'ready') {
      packVersionRef.current = typeof message.packVersion === 'string' ? message.packVersion : null;
      if (message.saved && packVersionRef.current) {
        setSavedPack({ version: packVersionRef.current });
        if (!desktopMode) void navigator.storage?.persist?.().catch(() => false);
      }
      if (sessionRef.current || startingRef.current) return;
      clearWatchdog(); if (mountedRef.current) { setStatus('ready'); setError(null); setPackUpdate(false); }
    } else if (message.type === 'result' && sessionRef.current) {
      const result = resultGateRef.current.accept(message);
      if (!result) return;
      diagnosticsRef.current.event('result', { text: result.text, isFinal: result.isFinal, utteranceId: result.utteranceId, ...(result.hardCut ? { hardCut: true } : {}) });
      if (mountedRef.current) setTranscript(result.text);
      resultRef.current(result);
    } else if (message.type === 'letters' && sessionRef.current && message.sessionId === sessionRef.current) {
      // The follow engine's per-word letter timings, for the letter-by-letter reveal.
      if (Array.isArray(message.words) && typeof message.end === 'number') optionsRef.current.onLetters?.({ end: message.end, ...(typeof message.now === 'number' ? { now: message.now } : {}), ...(typeof message.pace === 'number' ? { pace: message.pace } : {}), words: message.words as LetterMessage['words'] });
    } else if (message.type === 'cursor' && sessionRef.current && message.sessionId === sessionRef.current) {
      // Where the reciter probably is now, ahead of the confirmed words.
      if (typeof message.ordinal === 'number') optionsRef.current.onCursor?.({ ordinal: message.ordinal, dueIn: typeof message.dueIn === 'number' ? message.dueIn : null, hold: (message as { hold?: boolean }).hold === true });
    } else if (message.type === 'jump' && sessionRef.current && message.sessionId === sessionRef.current) {
      if (typeof message.here === 'number' && typeof message.start === 'number') optionsRef.current.onJump?.({ here: message.here, start: message.start, completed: typeof message.completed === 'number' ? message.completed : message.start });
    } else if (message.type === 'diagnostic') {
      diagnosticsRef.current.event(`worker:${message.event ?? 'unknown'}`, Object.fromEntries(Object.entries(message).filter(([key]) => !['type', 'sessionId', 'event'].includes(key))));
    } else if (message.type === 'consumed' && message.sequence !== undefined) {
      pendingRef.current.delete(message.sequence);
    } else if (message.type === 'stopped') {
      clearWatchdog(); sessionRef.current = null; resultGateRef.current.begin(null);
      pendingRef.current.clear(); finishStopRequest(); if (mountedRef.current) setStatus('ready');
      diagnosticsRef.current.event('stopped');
      diagnosticsRef.current.finish();
      persistBugReport('stopped');
      recordingRef.current?.recorder.finish();
      if (mountedRef.current) setRecordingActive(false);
      const recorder = diagnosticsRef.current;
      if (mountedRef.current) setDiagState({ available: recorder.hasData, seconds: recorder.seconds, events: recorder.eventCount });
    } else if (message.type === 'error') {
      fail(message.message || 'The voice engine could not start. Please try again.');
    } else if (message.type === 'cache-warning') {
      if (mountedRef.current) setCacheWarning(message.message || 'The voice pack could not be saved for offline use.');
    } else if (message.type === 'cleared') {
      cancel();
      if (mountedRef.current) setSavedPack(null);
    }
  }, [armWatchdog, clearWatchdog, fail, cancel, finishStopRequest, persistBugReport, desktopMode]);

  const load = useCallback(() => {
    if (workerRef.current) return;
    if (!window.isSecureContext || !window.Worker || (!desktopMode && !window.WebAssembly)) {
      setError('Offline recognition needs a browser with microphone and WebAssembly support, opened over HTTPS or localhost.'); setStatus('error'); return;
    }
    setError(null); setCacheWarning(null); setPackUpdate(false); setStatus('loading'); setProgress({ loaded: 0, total: 0 });
    try {
      const worker = new Worker('/offline-recitation/recognizer-worker.js');
      workerRef.current = worker;
      worker.onmessage = ({ data }: MessageEvent<RuntimeMessage>) => { if (workerRef.current === worker) handleMessage(data); };
      worker.onerror = () => { if (workerRef.current === worker) fail('The voice engine could not run in this browser. Reload the pack or try a device with more available memory.'); };
      worker.onmessageerror = () => { if (workerRef.current === worker) fail('The voice engine returned an unreadable response. Please reload it.'); };
      const native = (window as { aayatiApp?: { voice?: boolean } }).aayatiApp?.voice === true;
      worker.postMessage({ type: 'load', ...(desktopMode ? { serverUrl: 'http://127.0.0.1:8765/' } : optionsRef.current.followEngine === true ? { engine: 'follow' } : {}), ...(!desktopMode && native ? { native: true } : {}) });
      followOnlyRef.current = !desktopMode && optionsRef.current.followEngine === true;
      armWatchdog(desktopMode ? 15000 : 180000, desktopMode ? 'Start the desktop engine on this computer, then retry or switch to the browser engine.' : 'The voice engine took too long to load. Check your connection and available storage, then retry.');
      void navigator.storage?.persist?.().catch(() => false);
    } catch { fail('The voice engine could not be loaded. Please try again.'); }
  }, [fail, armWatchdog, handleMessage, desktopMode]);

  const prepareAudio = useCallback(() => {
    if (preparedAudioRef.current && preparedAudioRef.current.context.state !== 'closed') return;
    if (!window.AudioWorkletNode) throw new Error('This browser does not support audio processing. Try a recent Safari, Chrome, or Edge.');
    let context: AudioContext;
    try { context = new AudioContext({ sampleRate: 16000, latencyHint: CAPTURE_BUFFER_SECONDS }); }
    catch { context = new AudioContext({ latencyHint: CAPTURE_BUFFER_SECONDS }); }
    contextRef.current = context;
    preparedAudioRef.current = prepareRecitationAudio(context);
  }, []);

  const openAudioContext = useCallback(async () => {
    prepareAudio();
    return await preparedAudioRef.current!.ready;
  }, [prepareAudio]);

  const createCapture = useCallback((context: AudioContext, generation: number, kind: 'microphone' | 'sample') => {
    if (generation !== generationRef.current || contextRef.current !== context || !activeRef.current) return null;
    const capture = new AudioWorkletNode(context, 'recitation-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    captureRef.current = capture;
    const sessionId = crypto.randomUUID(); sessionRef.current = sessionId; captureSessionRef.current = sessionId;
    resultGateRef.current.begin(sessionId); sequenceRef.current = 0; pendingRef.current.clear();
    const recording = optionsRef.current.diagnostics === true || optionsRef.current.developerMode === true;
    if (recording) {
      diagnosticsRef.current.begin({
        sessionId, kind, startedAt: new Date().toISOString(), userAgent: navigator.userAgent,
        hardwareConcurrency: navigator.hardwareConcurrency, deviceMemory: (navigator as { deviceMemory?: number }).deviceMemory,
        rawMicrophone: optionsRef.current.rawMicrophone === true, packVersion: packVersionRef.current,
      });
      lastLevelEventRef.current = 0;
      setDiagState({ available: false, seconds: 0, events: 0 });
    }
    // The user's own recording is microphone-only; sample audio is the
    // shipped fixture, not the reader's voice.
    if (optionsRef.current.saveAudio === true && kind === 'microphone') {
      const recorder = new RecitationDiagnosticsRecorder();
      recorder.begin({ kind: 'recording', sessionId, startedAt: new Date().toISOString() });
      recordingRef.current = { recorder, flags: [] };
      setRecordingActive(true);
    } else {
      recordingRef.current = null;
      setRecordingActive(false);
    }
    workerRef.current?.postMessage({ type: 'start', sessionId, ...(recording ? { diagnostics: true } : {}), ...(optionsRef.current.followEngine === true ? { engine: 'follow' } : {}) });
    capture.port.onmessage = ({ data }) => {
      if (!data || typeof data !== 'object' || captureRef.current !== capture) return;
      if (data.type === 'flushed') { if (captureRef.current === capture) flushRef.current?.(); return; }
      // A stop retires asynchronous starts immediately, but this exact capture
      // may still be draining its final PCM before the worker's stop command.
      // reseat() swaps the session id under a live capture, so read it per packet.
      const sessionId = sessionRef.current;
      if (!sessionId || captureSessionRef.current !== sessionId || data.type !== 'audio') return;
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
      showLevel(data.level);
      recordingRef.current?.recorder.addPcm(samples);
      voiceMeter.push(samples);
      if (diagnosticsRef.current.active) {
        diagnosticsRef.current.addPcm(samples);
        const now = performance.now();
        if (now - lastLevelEventRef.current >= 500) { lastLevelEventRef.current = now; diagnosticsRef.current.event('level', { level: data.level, queuedSamples: queued }); }
      }
      optionsRef.current.onAudio?.(samples, sessionId); // before the buffer is handed to the worker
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

  /** Start a fresh recognition session on the microphone that is already open:
   * no permission prompt, audio-context rebuild or wait for the old session's
   * last transcript. The worker's `start` replaces its session, so the old
   * session's audio and results are simply dropped. Returns false when there is
   * no live microphone session to reuse (the caller then stops and starts). */
  const reseat = useCallback((): boolean => {
    if (!workerRef.current || status !== 'listening' || !sessionRef.current || !captureRef.current || !streamRef.current
      || stopRequestRef.current || startingRef.current || sampleSourceRef.current) return false;
    const sessionId = crypto.randomUUID();
    sessionRef.current = sessionId; captureSessionRef.current = sessionId;
    resultGateRef.current.begin(sessionId); sequenceRef.current = 0; pendingRef.current.clear();
    const recording = optionsRef.current.diagnostics === true || optionsRef.current.developerMode === true;
    workerRef.current.postMessage({ type: 'start', sessionId, ...(recording ? { diagnostics: true } : {}), ...(optionsRef.current.followEngine === true ? { engine: 'follow' } : {}) });
    setTranscript('');
    return true;
  }, [status]);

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
          const context = contextRef.current;
          const drainFrames = Math.ceil(Math.min(context?.baseLatency || 0, .3) * (context?.sampleRate || 0));
          const timer = setTimeout(resolve, drainFrames ? 800 : 200);
          flushRef.current = () => { clearTimeout(timer); resolve(); };
          capture.port.postMessage(drainFrames ? { type: 'flush', drainFrames } : { type: 'flush' });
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
          if (key.startsWith('hifz-offline-recitation-') || key.startsWith('hifz-vowel-check-')) await caches.delete(key);
        }
      };
      if (navigator.locks) await navigator.locks.request('hifz-voice-pack', remove);
      else await remove();
      if (generation === generationRef.current && mountedRef.current) {
        startingRef.current = false; setStatus('unloaded'); setSavedPack(null); setProgress({ loaded: 0, total: 0 });
      }
    } catch (reason) {
      if (generation === generationRef.current) fail(reason instanceof Error ? reason.message : 'Saved voice files could not be removed. Please retry.');
    }
  }, [cancel, fail]);
  // A pack that was fully verified and committed is marked by its bootstrap
  // manifest; peek once so the sheet can say "Saved on this device".
  useEffect(() => {
    if (typeof caches === 'undefined') return;
    void (async () => {
      try {
        const bootstrap = await caches.open('hifz-offline-recitation-bootstrap');
        const stored = await bootstrap.match(new URL('/offline-recitation/model-manifest.json', window.location.href).href);
        const manifest: { packVersion?: unknown } | null = stored?.ok ? await stored.json() : null;
        if (mountedRef.current) setSavedPack(typeof manifest?.packVersion === 'string' ? { version: manifest.packVersion } : null);
      } catch { /* No saved pack, or storage is unavailable. */ }
    })();
  }, []);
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
  // Developer mode feeds runtime failures and status transitions into the
  // diagnostic recorder so a stopped-mid-session report shows what happened.
  const developerMode = options.developerMode === true;
  useEffect(() => {
    if (!developerMode) return;
    const record = (source: string, error: unknown) => {
      const recorder = diagnosticsRef.current;
      if (!recorder.active && !recorder.hasData) return;
      const message = error instanceof Error ? error.message : typeof error === 'string' ? error : error instanceof PromiseRejectionEvent ? String(error.reason) : String(error ?? '');
      const stack = error instanceof Error ? error.stack?.slice(0, 2000) : error instanceof PromiseRejectionEvent && error.reason instanceof Error ? error.reason.stack?.slice(0, 2000) : undefined;
      recorder.event('console-error', { message: message.slice(0, 2000), stack, source });
    };
    const onError = (event: ErrorEvent) => record('error', event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => record('unhandledrejection', event);
    const consoleError = console.error;
    console.error = (...args: unknown[]) => {
      record('console.error', args.map((arg) => arg instanceof Error ? arg : String(arg)).join(' '));
      consoleError.apply(console, args);
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      console.error = consoleError;
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [developerMode]);
  useEffect(() => {
    if (!developerMode) return;
    diagnosticsRef.current.event('status', { status, error });
  }, [developerMode, status, error]);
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
  const diagnostics: VoiceDiagnostics = { available: diagState.available && !['listening', 'starting', 'stopping'].includes(status), seconds: diagState.seconds, events: diagState.events, note: diagnosticsNote, download: diagnosticsDownload, downloadNow: diagnosticsDownload };
  const noteRecordingFlag = useCallback((wordKey: string) => {
    const recording = recordingRef.current;
    if (recording) recording.flags.push({ wordKey, atSeconds: recording.recorder.seconds });
  }, []);
  const takeRecording = useCallback((): VoiceRecordingTake | null => {
    const recording = recordingRef.current;
    recordingRef.current = null;
    if (mountedRef.current) setRecordingActive(false);
    const wav = recording?.recorder.exportWav();
    return recording && wav ? { wav, seconds: recording.recorder.seconds, flags: recording.flags } : null;
  }, []);
  const recording: VoiceRecording = { active: recordingActive, noteFlag: noteRecordingFlag, takeWav: takeRecording };
  /** Microphone samples sent to the recogniser that it has not worked through yet. */
  const queuedSamples = useCallback(() => [...pendingRef.current.values()].reduce((sum, length) => sum + length, 0), []);
  const sendBias = useCallback((words: readonly string[]) => {
    const sessionId = sessionRef.current;
    if (sessionId) workerRef.current?.postMessage({ type: 'bias', sessionId, words: [...words] });
  }, []);
  /** Follow engine only: accepted spellings for the words from absolute index `base`, and the word expected next. */
  const sendExpect = useCallback((expected: { base: number; next: number; forms: string[][] }) => {
    const sessionId = sessionRef.current;
    if (sessionId && optionsRef.current.followEngine === true) workerRef.current?.postMessage({ type: 'expect', sessionId, ...expected });
  }, []);
  // With the word-by-word engine on, build it as soon as the voice pack is
  // ready (not when recitation starts), so the first words are already followed.
  const followWanted = options.followEngine === true;
  useEffect(() => {
    // Loaded for the word-by-word engine alone, and it was switched off: load again with the standard one.
    if (status === 'ready' && !followWanted && followOnlyRef.current) { cancel(); return; }
    if (status === 'ready' && followWanted && !desktopMode) workerRef.current?.postMessage({ type: 'warm', engine: 'follow' });
  }, [status, followWanted, desktopMode, cancel]);
  const useDesktopEngine = useCallback(() => { cancel(); setDesktopMode(true); setCacheWarning(null); }, [cancel]);
  const useBrowserEngine = useCallback(() => { cancel(); setDesktopMode(false); setCacheWarning(null); }, [cancel]);
  return { desktopMode, desktopAvailable, useDesktopEngine, useBrowserEngine, status, progress, error, cacheWarning, micButtonRef, elapsed, transcript, inputKind, load, prepareAudio, start, reseat, startSample, stop, cancel, removePack, diagnostics, recording, savedPack, packUpdate, sendBias, sendExpect, queuedSamples };
}
