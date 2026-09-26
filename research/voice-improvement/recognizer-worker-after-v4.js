/* global OfflineRecognizer */
/* Licensed local speech inference. See NOTICE.md and model-manifest.json. */
'use strict';

const BASE = new URL('./', self.location.href).href;
const CACHE_PREFIX = 'hifz-offline-recitation-';
const BOOTSTRAP_CACHE = CACHE_PREFIX + 'bootstrap';
let manifest;
let runtime;
let recognizer;
let stream;
let sessionId = null;
let utteranceId = 0;
let lastText = '';
let loading = null;
let abortController = null;
let generation = 0;
let runtimeImported = false;
const SAMPLE_RATE = 16000;
const MAX_PHRASE_SAMPLES = SAMPLE_RATE * 30;
const phrase = new Float32Array(MAX_PHRASE_SAMPLES);
let phraseLength = 0;
let lastDecodeLength = 0;
let trailingSilence = 0;
let hasSpeech = false;
let speechSamples = 0;
let candidateSpeech = 0;
let partialTimer = null;
let decodeInterval = SAMPLE_RATE * 0.8;
let lastInferenceMs = 0;
// Track the quietest recent frames rather than assuming every microphone has
// the same gain. Energy is measured after removing DC; PCM itself is unchanged.
const energyHistory = [];
let noiseFloor = 0.00006;
let voiceLevel = 0;
let energyFrames = 0;

function cancelPartial() {
  if (partialTimer !== null) clearTimeout(partialTimer);
  partialTimer = null;
}

function resetPhrase() {
  cancelPartial();
  phraseLength = 0;
  lastDecodeLength = 0;
  trailingSilence = 0;
  hasSpeech = false;
  speechSamples = 0;
  candidateSpeech = 0;
  // Prior voiced frames must never become the next phrase's noise baseline.
  energyHistory.length = 0;
  voiceLevel = 0;
  energyFrames = 0;
  decodeInterval = SAMPLE_RATE * 0.8;
  lastText = '';
}

function send(message) { self.postMessage(message); }
function freeStream() {
  if (stream) stream.free();
  stream = null;
  sessionId = null;
  resetPhrase();
}

function frameHasSpeech(block) {
  let sum = 0;
  let square = 0;
  for (const sample of block) { sum += sample; square += sample * sample; }
  const mean = sum / block.length;
  const rms = Math.sqrt(Math.max(0, square / block.length - mean * mean));
  energyHistory.push(rms);
  energyFrames += 1;
  if (energyHistory.length > 150) energyHistory.shift();
  if (energyHistory.length >= 25 && energyFrames % 5 === 0) {
    const sorted = [...energyHistory].sort((a, b) => a - b);
    const quiet = Math.max(0.00004, sorted[Math.floor(sorted.length * 0.15)]);
    // Do not learn the reader's sustained voice as ambient noise. While a
    // phrase is active, the floor may fall but cannot rise into soft consonants.
    noiseFloor = hasSpeech ? Math.min(noiseFloor, quiet) : noiseFloor * 0.7 + quiet * 0.3;
    voiceLevel = sorted[Math.floor(sorted.length * 0.9)];
  }
  // A recording can have a nonzero room/reverb bed throughout every pause.
  // Detect its valleys relative to recent voice level instead of requiring
  // near-digital silence. The 90th percentile ignores isolated loud clicks.
  return rms >= Math.max(0.0002, noiseFloor * (hasSpeech ? 2.2 : 3.2), hasSpeech ? voiceLevel * 0.18 : 0);
}

async function readAsset(file, cache, progress, signal) {
  const url = new URL(file.path, BASE).href;
  let response = cache ? await cache.match(url) : undefined;
  const cached = Boolean(response);
  if (!response) response = await fetch(url, { signal, cache: 'no-cache' });
  if (!response.ok) throw new Error(`Could not download the voice pack (${response.status}). Please retry.`);
  const data = new Uint8Array(file.size);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    while (true) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > data.length) throw new Error('The downloaded voice pack has the wrong size. Please retry.');
      data.set(value, offset);
      offset += value.length;
      progress(value.length);
    }
  } finally { reader.releaseLock(); }
  if (offset !== file.size) {
    if (cache && cached) await cache.delete(url);
    throw new Error('The voice pack download was interrupted. Please retry.');
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  const hash = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
  if (hash !== file.sha256) {
    if (cache && cached) await cache.delete(url);
    throw new Error('The voice pack failed its integrity check. Please retry.');
  }
  if (!cached && cache) {
    try {
      await cache.put(url, new Response(data, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(data.length) } }));
    } catch {
      // Recognition still works when storage is full or persistence is denied.
      send({ type: 'cache-warning', message: 'The voice pack is ready for this session, but this browser could not save it for offline use.' });
    }
  }
  return data;
}

async function load() {
  if (recognizer) { send({ type: 'ready' }); return; }
  if (loading) return loading;
  const currentGeneration = generation;
  abortController = new AbortController();
  const { signal } = abortController;
  loading = (async () => {
    let bootstrap;
    try { bootstrap = await caches.open(BOOTSTRAP_CACHE); } catch {
      send({ type: 'cache-warning', message: 'This browser cannot save the voice pack. It will be available for this session only.' });
    }
    const manifestUrl = new URL('model-manifest.json', BASE).href;
    let response;
    try {
      response = await fetch(manifestUrl, { signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('Voice pack manifest is unavailable');
      if (bootstrap) {
        try { await bootstrap.put(manifestUrl, response.clone()); } catch { /* The model cache reports unavailable storage. */ }
      }
    } catch (error) {
      if (signal.aborted) throw error;
      response = bootstrap ? await bootstrap.match(manifestUrl) : null;
    }
    if (!response?.ok) throw new Error('Connect once to download the voice pack, then it can work offline.');
    manifest = await response.json();
    let cache;
    try { cache = await caches.open(CACHE_PREFIX + manifest.packVersion); } catch {
      send({ type: 'cache-warning', message: 'This browser cannot save the voice pack. It will be available for this session only.' });
    }
    const total = manifest.files.reduce((sum, file) => sum + file.size, 0);
    let loaded = 0;
    let lastProgress = 0;
    send({ type: 'progress', phase: 'downloading', loaded, total });
    const assets = new Map();
    for (const file of manifest.files) {
      assets.set(file.path, await readAsset(file, cache, amount => {
        loaded += amount;
        if (performance.now() - lastProgress >= 100 || loaded === total) {
          lastProgress = performance.now();
          send({ type: 'progress', phase: 'downloading', loaded, total });
        }
      }, signal));
    }
    if (signal.aborted || generation !== currentGeneration) return;
    send({ type: 'progress', phase: 'loading', loaded: 0, total: 1 });
    if (!runtime) {
      if (runtimeImported) throw new Error('The voice engine needs a fresh start. Close this panel and try again.');
      runtime = await new Promise((resolve, reject) => {
        self.Module = {
          wasmBinary: assets.get('runtime/sherpa-onnx-wasm-main-asr.wasm'),
          locateFile: name => new URL('runtime/' + name, BASE).href,
          noInitialRun: true,
          print: () => {},
          printErr: text => console.warn('[offline-recitation]', text),
          onAbort: () => reject(new Error('This device could not start the voice engine. Try closing other tabs and retrying.')),
          onRuntimeInitialized: () => resolve(self.Module),
        };
        runtimeImported = true;
        // Execute exactly the SHA-256-verified bytes, also on offline reload.
        for (const name of ['sherpa-onnx-wasm-main-asr.js', 'sherpa-onnx-asr.js']) {
          const scriptUrl = URL.createObjectURL(new Blob([assets.get('runtime/' + name)], { type: 'text/javascript' }));
          try { importScripts(scriptUrl); } finally { URL.revokeObjectURL(scriptUrl); }
        }
      });
    }
    if (signal.aborted || generation !== currentGeneration) return;
    for (const file of manifest.files.filter(file => file.path.startsWith('models/'))) {
      const name = file.path.slice('models/'.length);
      try { runtime.FS_unlink('/' + name); } catch { /* First load. */ }
      runtime.FS_createDataFile('/', name, assets.get(file.path), true, false, true);
      assets.delete(file.path);
    }
    recognizer = new OfflineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: '/encoder.onnx', decoder: '/decoder.onnx', joiner: '/joiner.onnx' },
        tokens: '/tokens.txt', numThreads: 1, provider: 'cpu', debug: 0,
        modelType: 'nemo_transducer', modelingUnit: '', bpeVocab: '',
      },
      decodingMethod: 'greedy_search',
    }, runtime);
    if (!recognizer.handle) { recognizer = null; throw new Error('The voice engine could not load this model. Please retry.'); }
    // ONNX sessions now own the parameters; remove MEMFS copies.
    for (const name of ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt']) {
      try { runtime.FS_unlink('/' + name); } catch { /* Some builds do not expose unlink. */ }
    }
    assets.clear();
    send({ type: 'progress', phase: 'loading', loaded: 1, total: 1 });
    send({ type: 'ready' });
  })().catch(error => {
    if (error.name !== 'AbortError' && generation === currentGeneration) {
      send({ type: 'error', message: error.message || 'The voice pack could not load. Please retry.' });
    }
  }).finally(() => {
    if (generation === currentGeneration) { loading = null; abortController = null; }
  });
  return loading;
}

function emitResult(text, isFinal) {
  if (!sessionId) return;
  if (isFinal || text !== lastText) {
    send({ type: 'result', sessionId, utteranceId, text, isFinal });
    lastText = text;
  }
}

function recognitionPcm() {
  const samples = phrase.subarray(0, phraseLength);
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  // The model is not fully gain-invariant at low microphone levels. Normalize
  // only a phrase already classified as voiced, and bound amplification. Keep
  // the captured PCM unchanged so repeated decodes never compound the gain.
  const gain = peak > 0 ? Math.min(32, Math.max(1, 0.5 / peak)) : 1;
  if (gain === 1) return samples;
  return Float32Array.from(samples, sample => sample * gain);
}

function decodePhrase(isFinal) {
  cancelPartial();
  if (!sessionId || !phraseLength) return;
  if (!hasSpeech && !lastText) {
    if (isFinal) resetPhrase();
    return;
  }
  let text = '';
  // Silence-only audio never reaches the recognizer, avoiding forced guesses.
  if (hasSpeech && phraseLength >= SAMPLE_RATE * 0.35) {
    stream = recognizer.createStream();
    if (!stream.handle) throw new Error('The voice engine could not start a phrase. Please retry.');
    const began = performance.now();
    try {
      stream.acceptWaveform(SAMPLE_RATE, recognitionPcm());
      recognizer.decode(stream);
      text = (recognizer.getResult(stream).text || '').trim();
    } finally { stream.free(); stream = null; }
    lastInferenceMs = performance.now() - began;
    // Leave headroom for capture and final decoding on slower devices. Never
    // repeatedly decode obsolete prefixes faster than this CPU can consume them.
    decodeInterval = Math.max(SAMPLE_RATE * 0.8, Math.min(SAMPLE_RATE * 8, Math.ceil(lastInferenceMs * SAMPLE_RATE / 1000 * 2.5)));
  }
  emitResult(text, isFinal);
  lastDecodeLength = phraseLength;
  if (isFinal) { utteranceId += 1; resetPhrase(); }
}

function schedulePartial() {
  if (partialTimer !== null || !hasSpeech || phraseLength - lastDecodeLength < decodeInterval) return;
  const expectedSession = sessionId;
  const expectedUtterance = utteranceId;
  // Yield to already queued PCM messages. One current prefix is more useful
  // than decoding every outdated prefix in a burst after an expensive inference.
  partialTimer = setTimeout(() => {
    partialTimer = null;
    if (!sessionId || expectedSession !== sessionId || expectedUtterance !== utteranceId) return;
    try { decodePhrase(false); }
    catch (error) {
      const failedSession = sessionId;
      freeStream();
      send({ type: 'error', sessionId: failedSession, message: error.message || 'Voice recognition stopped. Please retry.' });
    }
  }, 0);
}

function acceptAudio(samples) {
  // 20ms energy blocks support phrase boundaries while preserving actual PCM.
  // This is phrase transcription with cumulative partials, not cache streaming.
  for (let offset = 0; offset < samples.length; offset += 320) {
    const block = samples.subarray(offset, Math.min(offset + 320, samples.length));
    if (phraseLength + block.length > phrase.length) decodePhrase(true);
    phrase.set(block, phraseLength);
    phraseLength += block.length;
    const speech = frameHasSpeech(block);
    if (speech) {
      candidateSpeech += block.length;
      if (candidateSpeech >= SAMPLE_RATE * 0.06) hasSpeech = true;
      trailingSilence = 0;
      speechSamples += block.length;
    } else { trailingSilence += block.length; candidateSpeech = 0; }
    // Normal pauses settle quickly. Long uninterrupted recitation can also
    // settle at a natural 280ms valley once enough phrase context is available,
    // keeping windows short without an arbitrary time cut or replaying words.
    const pauseLength = phraseLength >= SAMPLE_RATE * 4 ? SAMPLE_RATE * 0.28 : SAMPLE_RATE * 0.64;
    if (hasSpeech && speechSamples >= SAMPLE_RATE * 0.12 && trailingSilence >= pauseLength && phraseLength >= SAMPLE_RATE * 0.8) {
      // A confirmed quiet valley is a better ambient estimate than the initial
      // hardware-independent floor. Carry it into the next onset so residual
      // room sound/reverb does not immediately become a new spoken phrase.
      const quietFrames = energyHistory.slice(-Math.max(1, Math.floor(trailingSilence / 320))).sort((a, b) => a - b);
      if (quietFrames.length && voiceLevel > 0) noiseFloor = Math.max(0.00004, Math.min(voiceLevel * 0.08, quietFrames[Math.floor(quietFrames.length / 2)]));
      decodePhrase(true);
    } else if (!hasSpeech && phraseLength > SAMPLE_RATE) {
      // Retain a brief lead-in; do not grow a buffer while the room is quiet.
      phrase.copyWithin(0, phraseLength - 3200, phraseLength);
      phraseLength = 3200;
      lastDecodeLength = 0;
    }
  }
  schedulePartial();
}

self.onmessage = async ({ data }) => {
  try {
    switch (data.type) {
      case 'load': await load(); break;
      case 'start':
        if (!recognizer) throw new Error('Download the voice pack before starting recitation.');
        freeStream();
        sessionId = data.sessionId;
        utteranceId = 0;
        energyHistory.length = 0;
        noiseFloor = 0.00006;
        decodeInterval = SAMPLE_RATE * 0.8;
        lastInferenceMs = 0;
        break;
      case 'audio':
        if (data.sessionId !== sessionId || !recognizer) return;
        if (data.sampleRate !== 16000 || !(data.samples instanceof Float32Array)) throw new Error('The microphone supplied an unsupported audio format.');
        if (data.samples.length > 16000 * 12) throw new Error('The microphone supplied too much audio at once. Please restart recitation.');
        if (!data.samples.every(Number.isFinite)) throw new Error('The microphone supplied invalid audio. Please restart recitation.');
        acceptAudio(data.samples);
        send({ type: 'consumed', sessionId, sequence: data.sequence });
        break;
      case 'stop':
        if (data.sessionId !== sessionId || !recognizer) return;
        decodePhrase(true);
        freeStream();
        send({ type: 'stopped', sessionId: data.sessionId });
        break;
      case 'dispose':
        generation += 1;
        abortController?.abort();
        freeStream();
        if (recognizer) recognizer.free();
        recognizer = null;
        loading = null;
        self.close();
        break;
      case 'clear-cache':
        generation += 1;
        abortController?.abort();
        freeStream();
        if (recognizer) recognizer.free();
        recognizer = null;
        loading = null;
        for (const key of await caches.keys()) if (key.startsWith(CACHE_PREFIX)) await caches.delete(key);
        send({ type: 'cleared' });
        break;
      default: break;
    }
  } catch (error) {
    const failedSession = sessionId;
    freeStream();
    send({ type: 'error', message: error.message || 'Voice recognition stopped. Please retry.', ...(failedSession ? { sessionId: failedSession } : {}) });
  }
};
