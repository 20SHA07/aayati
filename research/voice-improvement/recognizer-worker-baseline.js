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

function resetPhrase() {
  phraseLength = 0;
  lastDecodeLength = 0;
  trailingSilence = 0;
  hasSpeech = false;
  lastText = '';
}

function send(message) { self.postMessage(message); }
function freeStream() {
  if (stream) stream.free();
  stream = null;
  sessionId = null;
  resetPhrase();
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

function decodePhrase(isFinal) {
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
    try {
      stream.acceptWaveform(SAMPLE_RATE, phrase.subarray(0, phraseLength));
      recognizer.decode(stream);
      text = (recognizer.getResult(stream).text || '').trim();
    } finally { stream.free(); stream = null; }
  }
  emitResult(text, isFinal);
  lastDecodeLength = phraseLength;
  if (isFinal) { utteranceId += 1; resetPhrase(); }
}

function acceptAudio(samples) {
  // 20ms energy blocks support phrase boundaries while preserving actual PCM.
  // This is phrase transcription with cumulative partials, not cache streaming.
  for (let offset = 0; offset < samples.length; offset += 320) {
    const block = samples.subarray(offset, Math.min(offset + 320, samples.length));
    if (phraseLength + block.length > phrase.length) decodePhrase(true);
    phrase.set(block, phraseLength);
    phraseLength += block.length;
    let energy = 0;
    for (const sample of block) energy += sample * sample;
    const speech = Math.sqrt(energy / block.length) >= 0.003;
    if (speech) { trailingSilence = 0; hasSpeech = true; }
    else trailingSilence += block.length;
    if (hasSpeech && trailingSilence >= SAMPLE_RATE * 1.2 && phraseLength >= SAMPLE_RATE) {
      decodePhrase(true);
    } else if (!hasSpeech && phraseLength > SAMPLE_RATE) {
      // Retain a brief lead-in; do not grow a buffer while the room is quiet.
      phrase.copyWithin(0, phraseLength - 3200, phraseLength);
      phraseLength = 3200;
      lastDecodeLength = 0;
    }
  }
  if (hasSpeech && phraseLength - lastDecodeLength >= SAMPLE_RATE * 2) decodePhrase(false);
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
