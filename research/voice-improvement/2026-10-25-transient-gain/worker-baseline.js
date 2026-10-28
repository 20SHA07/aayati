/* global OfflineRecognizer, createVad */
/* Licensed local speech inference. See NOTICE.md and model-manifest.json. */
'use strict';

const BASE = new URL('./', self.location.href).href;
const CACHE_PREFIX = 'hifz-offline-recitation-';
const BOOTSTRAP_CACHE = CACHE_PREFIX + 'bootstrap';
const PACK_LOCK = 'hifz-voice-pack';
const TUNING = Object.freeze({ partialMinSeconds: 0.6, partialMaxSeconds: 5, maxPhraseSeconds: 30, silenceEndpointSeconds: 0.5, longPhraseSeconds: 4, longPhraseSilenceEndpointSeconds: 0.28, speechDetector: 'silero', forcedCommitSeconds: 5, forcedCommitHardSeconds: 7, commitWindowSeconds: 0.2, commitGatedWindowSeconds: 0.12, commitMinLeadSeconds: 1.0, commitTailSeconds: 0.8, commitOverlapSeconds: 0.8, hotwordsScore: 0.8, maxActivePaths: 2 });
let manifest;
let runtime;
let recognizer;
let vad;
let stream;
let sessionId = null;
let utteranceId = 0;
let lastText = '';
let loading = null;
let abortController = null;
let generation = 0;
let runtimeImported = false;
const SAMPLE_RATE = 16000;
const MAX_PHRASE_SAMPLES = SAMPLE_RATE * TUNING.maxPhraseSeconds;
const phrase = new Float32Array(MAX_PHRASE_SAMPLES);
// Per-block DC-removed RMS for the current phrase; the forced commit picks
// its cut from these because token timestamps do not track acoustic pauses.
const blockRms = new Float32Array(Math.floor(MAX_PHRASE_SAMPLES / 320) + 1);
let phraseLength = 0;
let lastDecodeLength = 0;
let trailingSilence = 0;
let speechRun = 0;
let hasSpeech = false;
let speechSamples = 0;
let candidateSpeech = 0;
// Set when the energy rule fired at least once during the current phrase; a
// phrase voiced only by the VAD must prove its level before it is decoded —
// a stale VAD segment can otherwise onset on the silence after a reset.
let energySeen = false;
let phrasePeakRms = 0;
// Samples at the head of the phrase retained from the last forced commit.
// They already produced a final, so they must not count toward the commit
// bound or be cut again — only provide left context for a split word.
let overlapCarried = 0;
let commitDeferred = false;
// Loudest voice level observed this session; survives phrase resets so a
// noise-only phrase can be measured against real speech, not the recalibrated
// floor of its own quiet tail.
let sessionVoiceLevel = 0;
let partialTimer = null;
let decodeInterval = SAMPLE_RATE * TUNING.partialMinSeconds;
let lastInferenceMs = 0;
// '/'-separated expected words for per-stream hotword biasing (type:'bias').
// Empty means decode unbiased; each new decode stream picks up the latest set.
let biasText = '';
// Track the quietest recent frames rather than assuming every microphone has
// the same gain. Energy is measured after removing DC; PCM itself is unchanged.
const energyHistory = [];
let noiseFloor = 0.00006;
let voiceLevel = 0;
let energyFrames = 0;
let diagnostics = false;
let lastGain = 1;
let lastDcOffset = 0;

function cancelPartial() {
  if (partialTimer !== null) clearTimeout(partialTimer);
  partialTimer = null;
}

function resetPhrase() {
  cancelPartial();
  phraseLength = 0;
  lastDecodeLength = 0;
  trailingSilence = 0;
  speechRun = 0;
  blockRms.fill(0);
  hasSpeech = false;
  speechSamples = 0;
  candidateSpeech = 0;
  energySeen = false;
  phrasePeakRms = 0;
  overlapCarried = 0;
  commitDeferred = false;
  // Prior voiced frames must never become the next phrase's noise baseline.
  energyHistory.length = 0;
  voiceLevel = 0;
  energyFrames = 0;
  decodeInterval = SAMPLE_RATE * TUNING.partialMinSeconds;
  lastText = '';
}

function send(message) { self.postMessage(message); }
// Per-stream expected-word biasing: the plain path is unchanged; when the
// reader has supplied upcoming reference words, the raw export creates a
// hotword-biased stream (this wrapper build exposes no per-stream method).
function newStream() {
  if (!biasText) return recognizer.createStream();
  const len = runtime.lengthBytesUTF8(biasText) + 1;
  const buf = runtime._malloc(len);
  runtime.stringToUTF8(biasText, buf, len);
  const handle = runtime._SherpaOnnxCreateOfflineStreamWithHotwords(recognizer.handle, buf);
  runtime._free(buf);
  return new OfflineStream(handle, runtime);
}

function freeStream() {
  if (stream) stream.free();
  stream = null;
  sessionId = null;
  diagnostics = false;
  resetPhrase();
}

function diag(event, data) {
  if (diagnostics && sessionId) send({ type: 'diagnostic', sessionId, event, ...data });
}

// Silero VAD augments the adaptive-energy detector when it loaded. The VAD
// consumes every block (its windowSize is 512; sherpa buffers partial windows
// internally) and reports the in-progress segment via isDetected(). Energy
// still drives the pause clock so endpoints keep their measured timing; the
// VAD can only rescue speech the energy rule misses (onset) and veto a pause
// endpoint while it still considers the audio voiced.
function detectSpeech(block) {
  const energySpeech = frameHasSpeech(block);
  if (!vad) return { speech: energySpeech, energySpeech, detected: false };
  vad.acceptWaveform(block);
  const detected = vad.isDetected();
  let ended = false;
  while (!vad.isEmpty()) { vad.pop(); ended = true; }
  if (ended) diag('vad-segment', { phraseSeconds: phraseLength / SAMPLE_RATE });
  return { speech: energySpeech || detected, energySpeech, detected };
}

function frameHasSpeech(block) {
  let sum = 0;
  let square = 0;
  for (const sample of block) { sum += sample; square += sample * sample; }
  const mean = sum / block.length;
  const rms = Math.sqrt(Math.max(0, square / block.length - mean * mean));
  blockRms[Math.floor((phraseLength - block.length) / 320)] = rms;
  phrasePeakRms = Math.max(phrasePeakRms, rms);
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
    if (energySeen || !hasSpeech) sessionVoiceLevel = Math.max(sessionVoiceLevel, voiceLevel);
    // hasSpeech without energySeen means a VAD-only onset; its frames are not
    // proven voice yet, so they may not raise the session voice reference.
  }
  // A recording can have a nonzero room/reverb bed throughout every pause.
  // Detect its valleys relative to recent voice level instead of requiring
  // near-digital silence. The 90th percentile ignores isolated loud clicks.
  return blockIsSpeech(rms);
}

// The same level predicate that decides speech for the pause clock also gates
// forced-commit cut windows, so the two can never disagree about a pause.
function blockIsSpeech(rms) {
  return rms >= Math.max(0.0002, noiseFloor * (hasSpeech ? 2.2 : 3.2), hasSpeech ? voiceLevel * 0.18 : 0);
}

// The forced commit is a backstop for unbroken recitation, in two tiers:
// past forcedCommitSeconds only a genuinely quiet window may be cut — every
// 20 ms block in it must fail the speech predicate — while past
// forcedCommitHardSeconds the quietest 200 ms window is cut regardless, the
// previous single-tier behaviour. The gated window is shorter
// (commitGatedWindowSeconds) because any real pause wider than
// longPhraseSilenceEndpointSeconds already ended the phrase, so in-phrase
// gaps are too narrow to host a full 200 ms of non-speech. Windows are
// bounded away from the phrase edges so the tail keeps right context.
// Quieter-but-voiced sounds like fricatives cannot be separated from pauses
// by level, so nothing commits before the soft bound and a still-voiced
// stretch defers instead of splitting a word.
function findCommitCut(gated) {
  const window = Math.round(SAMPLE_RATE * (gated ? TUNING.commitGatedWindowSeconds : TUNING.commitWindowSeconds) / 320);
  // A cut inside the carried overlap would re-commit already-finalized audio.
  const firstStart = Math.max(
    Math.ceil(SAMPLE_RATE * TUNING.commitMinLeadSeconds / 320),
    Math.ceil((overlapCarried + SAMPLE_RATE * TUNING.commitMinLeadSeconds - SAMPLE_RATE * TUNING.commitWindowSeconds / 2) / 320));
  const lastEnd = Math.floor((phraseLength - SAMPLE_RATE * TUNING.commitTailSeconds) / 320);
  if (lastEnd - firstStart < window) return -1;
  let cut = -1;
  let bestMean = Infinity;
  for (let s = firstStart; s + window <= lastEnd; s++) {
    let sum = 0;
    let voiced = false;
    for (let b = s; b < s + window; b++) {
      sum += blockRms[b];
      if (gated && blockIsSpeech(blockRms[b])) voiced = true;
    }
    if (!voiced && sum < bestMean) { bestMean = sum; cut = s; }
  }
  return cut < 0 ? -1 : Math.round((cut + window / 2) * 320);
}

function cancelled(signal) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }
function packLock(task) { return self.navigator?.locks ? self.navigator.locks.request(PACK_LOCK, task) : task(); }
function samePack(left, right) {
  return left?.packVersion === right?.packVersion && JSON.stringify(left?.files) === JSON.stringify(right?.files);
}
function validManifest(value) {
  if (!value || typeof value !== 'object' || typeof value.packVersion !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,149}$/.test(value.packVersion)
    || value.packVersion === 'bootstrap' || !Array.isArray(value.files) || !value.files.length || value.files.length > 32) throw new Error('The voice pack manifest is invalid. Please retry.');
  const paths = new Set();
  for (const file of value.files) {
    if (!file || typeof file.path !== 'string' || !/^(?:models|runtime)\/[a-zA-Z0-9._-]+$/.test(file.path) || paths.has(file.path)
      || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > 1024 * 1024 * 1024 || !/^[a-f0-9]{64}$/.test(file.sha256)) throw new Error('The voice pack manifest is invalid. Please retry.');
    paths.add(file.path);
  }
  return value;
}

async function readAsset(file, cache, progress, signal, storage = { complete: Boolean(cache) }) {
  const url = new URL(file.path, BASE).href;
  async function readVerified(response) {
    if (!response?.ok || response.status === 206 || !response.body) throw new Error(`Could not download the complete voice pack (${response?.status ?? 'empty response'}). Please retry.`);
    const data = new Uint8Array(file.size);
    const reader = response.body.getReader();
    let offset = 0;
    try {
      while (true) {
        cancelled(signal);
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.length > data.length) throw new Error('The downloaded voice pack has the wrong size. Please retry.');
        data.set(value, offset); offset += value.length; progress(value.length);
      }
      if (offset !== file.size) throw new Error('The voice pack download was interrupted. Please retry.');
      cancelled(signal);
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
      const hash = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
      if (hash !== file.sha256) throw new Error('The voice pack failed its integrity check. Please retry.');
      cancelled(signal);
      return data;
    } catch (error) {
      // The retry must not double-count bytes or leave an unused response flowing.
      progress(-offset);
      try { await reader.cancel(); } catch { /* A failed stream may already be closed. */ }
      throw error;
    } finally { reader.releaseLock(); }
  }
  cancelled(signal);
  let cached;
  try { cached = cache ? await cache.match(url) : undefined; } catch { storage.complete = false; }
  if (cached) {
    try { return await readVerified(cached); }
    catch (error) {
      if (signal.aborted) throw error;
      // Evict size, status, body-read and integrity failures alike, then fetch once.
      try { await cache.delete(url); } catch { storage.complete = false; }
    }
  }
  storage.fetched = true;
  // Up to three tries per file with a short backoff: dropped connections on a
  // 170 MB model should not fail the whole first-run download on flaky wifi.
  let data;
  for (let attempt = 0; ; attempt++) {
    try { data = await readVerified(await fetch(url, { signal, cache: 'no-cache' })); break; }
    catch (error) {
      if (attempt >= 2 || signal.aborted) throw error;
      await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  if (cache) {
    try { await cache.put(url, new Response(data, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(data.length) } })); }
    catch { storage.complete = false; }
  } else storage.complete = false;
  return data;
}

async function load() {
  if (recognizer) { send({ type: 'ready', packVersion: manifest?.packVersion }); return; }
  if (loading) return loading;
  const currentGeneration = generation;
  abortController = new AbortController();
  const { signal } = abortController;
  loading = packLock(async () => {
    cancelled(signal);
    let bootstrap;
    try { bootstrap = await caches.open(BOOTSTRAP_CACHE); } catch {
      send({ type: 'cache-warning', message: 'This browser cannot save the voice pack. It will be available for this session only.' });
    }
    const manifestUrl = new URL('model-manifest.json', BASE).href;
    let previous;
    try {
      const stored = bootstrap ? await bootstrap.match(manifestUrl) : undefined;
      if (stored?.ok) previous = validManifest(await stored.json());
    } catch { /* A corrupt bootstrap must not block a fresh network download. */ }
    try {
      const response = await fetch(manifestUrl, { signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('Voice pack manifest is unavailable');
      manifest = validManifest(await response.json());
    } catch (error) {
      if (signal.aborted) throw error;
      if (!previous) throw new Error('Connect once to download the voice pack, then it can work offline.');
      manifest = previous;
    }
    if (previous?.packVersion === manifest.packVersion && !samePack(previous, manifest)) {
      // Different bytes need a different version; never overwrite a working pack
      // in place and destroy the only last-known-good copy during an upgrade.
      manifest = previous;
      send({ type: 'cache-warning', message: 'The voice update needs a new version. Your saved voice pack is still available.' });
    }
    const assets = new Map();
    let storage;
    async function loadAssets() {
      let cache;
      try { cache = await caches.open(CACHE_PREFIX + manifest.packVersion); } catch { /* Online loading still works. */ }
      storage = { complete: Boolean(cache), fetched: false };
      const update = Boolean(previous && !samePack(previous, manifest));
      const source = () => (storage.fetched ? 'network' : 'cache');
      const total = manifest.files.reduce((sum, file) => sum + file.size, 0);
      let loaded = 0, lastProgress = 0;
      send({ type: 'progress', phase: 'downloading', loaded, total, source: source(), update });
      for (const file of manifest.files) {
        assets.set(file.path, await readAsset(file, cache, amount => {
          loaded += amount;
          if (amount < 0 || performance.now() - lastProgress >= 100 || loaded === total) {
            lastProgress = performance.now(); send({ type: 'progress', phase: 'downloading', loaded, total, source: source(), update });
          }
        }, signal, storage));
      }
    }
    try { await loadAssets(); }
    catch (error) {
      if (signal.aborted || !previous || samePack(previous, manifest)) throw error;
      assets.clear(); manifest = previous;
      send({ type: 'cache-warning', message: 'The update could not be downloaded. Using your saved voice pack; try loading again later to update.' });
      await loadAssets();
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
        for (const name of ['sherpa-onnx-wasm-main-asr.js', 'sherpa-onnx-asr.js', 'sherpa-onnx-vad.js']) {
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
        modelType: 'nemo_transducer', modelingUnit: 'bpe', bpeVocab: '/bpe.vocab',
      },
      // modified_beam_search is measured neutral vs greedy (beam2-control);
      // hotwordsScore only applies when the app sends expected words to bias.
      decodingMethod: 'modified_beam_search', maxActivePaths: TUNING.maxActivePaths, hotwordsScore: TUNING.hotwordsScore,
    }, runtime);
    if (!recognizer.handle) { recognizer = null; throw new Error('The voice engine could not load this model. Please retry.'); }
    // Silero VAD supplies segment boundaries; a load failure keeps the
    // adaptive-energy decision path (diagnosed as 'vad-fallback' at start).
    vad = null;
    try {
      vad = createVad(runtime, {
        sileroVad: { model: '/silero_vad.onnx', threshold: 0.5, minSilenceDuration: 0.5, minSpeechDuration: 0.1, windowSize: 512, maxSpeechDuration: 30 },
        tenVad: { model: '', threshold: 0.5, minSilenceDuration: 0.5, minSpeechDuration: 0.25, windowSize: 256, maxSpeechDuration: 20 },
        sampleRate: 16000, numThreads: 1, provider: 'cpu', debug: 0, bufferSizeInSeconds: 40,
      });
      if (!vad || !vad.handle) vad = null;
    } catch (error) {
      vad = null;
      console.warn('[offline-recitation] VAD unavailable, using energy detection', error);
    }
    // ONNX sessions now own the parameters; remove MEMFS copies.
    for (const name of ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt', 'silero_vad.onnx']) {
      try { runtime.FS_unlink('/' + name); } catch { /* Some builds do not expose unlink. */ }
    }
    assets.clear();
    // Only a complete, verified, initialized and durably saved pack may replace
    // the bootstrap. A failed update always leaves the old offline entry intact.
    if (bootstrap && storage.complete) {
      let committed = false;
      try {
        cancelled(signal);
        await bootstrap.put(manifestUrl, new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/json' } }));
        committed = true;
      } catch (error) {
        if (signal.aborted) throw error;
        send({ type: 'cache-warning', message: 'The voice pack works now, but its offline update could not be saved. Your previous saved pack has been kept.' });
      }
      // Other tabs can be loading a previous cache. Prune only while all pack
      // loads/removals are serialized by the shared browser lock. A fallback
      // keeps completed update files so the next online retry can reuse them.
      if (committed && self.navigator?.locks && !samePack(previous, manifest)) {
        try {
          for (const key of await caches.keys()) {
            if (key.startsWith(CACHE_PREFIX) && key !== BOOTSTRAP_CACHE && key !== CACHE_PREFIX + manifest.packVersion) await caches.delete(key);
          }
        } catch { /* The complete active pack is saved; old files can be removed later. */ }
      }
    } else send({ type: 'cache-warning', message: 'The voice pack is ready for this session, but this browser could not save the complete pack for offline use.' });
    send({ type: 'progress', phase: 'loading', loaded: 1, total: 1 });
    send({ type: 'ready', packVersion: manifest.packVersion, saved: Boolean(bootstrap && storage.complete) });
  }).catch(error => {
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

function recognitionPcm(start, end) {
  const samples = phrase.subarray(start, end);
  // The energy detector already ignores DC. Apply that same correction to
  // inference before choosing gain: a microphone bias must not consume the
  // quiet voice's normalization headroom. Never change the captured buffer.
  let mean = 0;
  for (const sample of samples) mean += sample;
  mean /= samples.length;
  // Avoid a new allocation and round-off changes for already centered PCM.
  if (Math.abs(mean) < 1e-7) mean = 0;
  lastDcOffset = mean;
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample - mean));
  // The model is not fully gain-invariant at low microphone levels. Normalize
  // only a phrase already classified as voiced, and bound amplification. Keep
  // the captured PCM unchanged so repeated decodes never compound the gain.
  lastGain = peak > 0 ? Math.min(32, Math.max(1, 0.5 / peak)) : 1;
  if (lastGain === 1 && mean === 0) return samples;
  return Float32Array.from(samples, sample => (sample - mean) * lastGain);
}

function decodePhrase(isFinal) {
  cancelPartial();
  if (!sessionId || !phraseLength) return;
  if (!hasSpeech && !lastText) {
    if (isFinal) {
      diag('skip-decode', { phraseSeconds: phraseLength / SAMPLE_RATE });
      resetPhrase();
    }
    return;
  }
  // A VAD-only onset that the energy rule never corroborated must still prove
  // its level against this session's voice (or the noise floor on the first
  // phrase). Otherwise a stale VAD segment can decode near-silence into a
  // hallucinated final.
  if (hasSpeech && !energySeen) {
    const threshold = sessionVoiceLevel > 0 ? sessionVoiceLevel * 0.3 : noiseFloor * 4;
    if (phrasePeakRms < threshold) {
      diag('vad-rescue-rejected', { phraseSeconds: phraseLength / SAMPLE_RATE, peakRms: Math.round(phrasePeakRms * 100000) / 100000, threshold: Math.round(threshold * 100000) / 100000 });
      resetPhrase();
      return;
    }
  }
  // Stop can arrive immediately after a partial, with no new captured PCM.
  // Its already computed transcript is the result for this exact waveform;
  // promoting it avoids another full CPU decode without reusing older audio.
  if (isFinal && lastDecodeLength === phraseLength && hasSpeech) {
    emitResult(lastText, true);
    utteranceId += 1;
    resetPhrase();
    return;
  }
  // The forced commit runs before every decode — partial and final alike.
  // Between the soft and hard bounds only an all-quiet window may be cut, so
  // a voiced stretch keeps growing instead of being split mid-word; past the
  // hard bound the quietest window is cut as before, so no decode window
  // exceeds forcedCommitHardSeconds by more than a chunk. The prefix becomes
  // its own final; the retained tail is decoded by the ordinary path below.
  const uncommittedSeconds = (phraseLength - overlapCarried) / SAMPLE_RATE;
  let cut = -1;
  if (uncommittedSeconds >= TUNING.forcedCommitHardSeconds) cut = findCommitCut(false);
  else if (uncommittedSeconds >= TUNING.forcedCommitSeconds) {
    cut = findCommitCut(true);
    if (cut < 0 && !commitDeferred) { commitDeferred = true; diag('commit-deferred', { phraseSeconds: uncommittedSeconds }); }
  }
  if (cut > 0) {
    stream = newStream();
    if (!stream.handle) throw new Error('The voice engine could not start a phrase. Please retry.');
    let committed = '';
    try {
      stream.acceptWaveform(SAMPLE_RATE, recognitionPcm(0, cut));
      recognizer.decode(stream);
      committed = ((recognizer.getResult(stream).text) || '').trim();
    } finally { stream.free(); stream = null; }
    if (committed) { emitResult(committed, true); utteranceId += 1; }
    // The quietest window can still land inside a word — a sukun or held
    // vowel gap reads as a dip. Keep a short overlap so the tail re-decodes
    // the split word whole; the aligner treats the repeat like a re-read.
    const overlap = Math.min(cut, Math.round(SAMPLE_RATE * TUNING.commitOverlapSeconds));
    const tailStart = cut - overlap;
    const tailBlocks = Math.floor(tailStart / 320);
    phrase.copyWithin(0, tailStart, phraseLength);
    phraseLength -= tailStart;
    blockRms.copyWithin(0, tailBlocks);
    speechSamples = Math.max(0, speechSamples - tailStart);
    overlapCarried = overlap;
    lastDecodeLength = 0;
    lastText = '';
    diag('commit', { cutSeconds: cut / SAMPLE_RATE, forced: true, gated: uncommittedSeconds < TUNING.forcedCommitHardSeconds, committedText: committed, remainingSeconds: phraseLength / SAMPLE_RATE });
    commitDeferred = false;
  }
  let text = '';
  // Silence-only audio never reaches the recognizer, avoiding forced guesses.
  if (hasSpeech && phraseLength >= SAMPLE_RATE * 0.35) {
    stream = newStream();
    if (!stream.handle) throw new Error('The voice engine could not start a phrase. Please retry.');
    const began = performance.now();
    try {
      stream.acceptWaveform(SAMPLE_RATE, recognitionPcm(0, phraseLength));
      recognizer.decode(stream);
      text = ((recognizer.getResult(stream).text) || '').trim();
    } finally { stream.free(); stream = null; }
    lastInferenceMs = performance.now() - began;
    diag('decode', { isFinal, utteranceId, phraseSeconds: phraseLength / SAMPLE_RATE, inferenceMs: Math.round(lastInferenceMs * 10) / 10, gain: Math.round(lastGain * 1000) / 1000, dcOffset: Math.round(lastDcOffset * 1000000) / 1000000, text });
    // Leave headroom for capture and final decoding on slower devices. Never
    // repeatedly decode obsolete prefixes faster than this CPU can consume them.
    decodeInterval = Math.max(SAMPLE_RATE * TUNING.partialMinSeconds, Math.min(SAMPLE_RATE * TUNING.partialMaxSeconds, Math.ceil(lastInferenceMs * SAMPLE_RATE / 1000 * 1.2)));
  }
  emitResult(text, isFinal);
  lastDecodeLength = phraseLength;
  if (isFinal) { utteranceId += 1; resetPhrase(); }
}

function schedulePartial() {
  if (partialTimer !== null || !hasSpeech) return;
  // A phrase past the hard commit bound cannot wait out the adaptive interval:
  // the ungated commit must run promptly. Between the soft and hard bounds the
  // gated check simply rides the normal decode cadence — one attempt per
  // decodeInterval of new audio, so a deferred cut cannot spin.
  if (phraseLength - lastDecodeLength < decodeInterval && phraseLength < SAMPLE_RATE * TUNING.forcedCommitHardSeconds) return;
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
    if (phraseLength + block.length > phrase.length) {
      diag('endpoint', { reason: 'max-phrase', phraseSeconds: phraseLength / SAMPLE_RATE, speechSeconds: speechSamples / SAMPLE_RATE, trailingSilenceSeconds: trailingSilence / SAMPLE_RATE, noiseFloor });
      decodePhrase(true);
    }
    phrase.set(block, phraseLength);
    phraseLength += block.length;
    const { speech, energySpeech, detected } = detectSpeech(block);
    if (speech) {
      candidateSpeech += block.length;
      if (!hasSpeech && candidateSpeech >= SAMPLE_RATE * 0.06) {
        hasSpeech = true;
        diag('speech-onset', { phraseSeconds: phraseLength / SAMPLE_RATE, noiseFloor, voiceLevel });
      }
      speechSamples += block.length;
    } else candidateSpeech = 0;
    if (energySpeech) energySeen = true;
    // A single isolated speech block inside a pause is a blip, not speech: it
    // neither resets nor extends the quiet run, so a noisy but real pause
    // still meets the endpoint's measured duration.
    if (energySpeech) { speechRun += 1; if (speechRun >= 2) trailingSilence = 0; }
    else { speechRun = 0; trailingSilence += block.length; }
    // Normal pauses settle quickly. Long uninterrupted recitation can also
    // settle at a natural 280ms valley once enough phrase context is available,
    // keeping windows short without an arbitrary time cut or replaying words.
    // The VAD vetoes only the short-phrase pause endpoint: a sustained valley
    // inside a long phrase still ends it, since the energy rule's measured
    // boundary proved more reliable than the VAD's segment persistence there.
    const settled = phraseLength >= SAMPLE_RATE * TUNING.longPhraseSeconds
      ? trailingSilence >= SAMPLE_RATE * TUNING.longPhraseSilenceEndpointSeconds
      : trailingSilence >= SAMPLE_RATE * TUNING.silenceEndpointSeconds && !detected;
    if (hasSpeech && speechSamples >= SAMPLE_RATE * 0.12 && settled && phraseLength >= SAMPLE_RATE * 0.8) {
      // A confirmed quiet valley is a better ambient estimate than the initial
      // hardware-independent floor. Carry it into the next onset so residual
      // room sound/reverb does not immediately become a new spoken phrase.
      const quietFrames = energyHistory.slice(-Math.max(1, Math.floor(trailingSilence / 320))).sort((a, b) => a - b);
      if (quietFrames.length && voiceLevel > 0) noiseFloor = Math.max(0.00004, Math.min(voiceLevel * 0.08, quietFrames[Math.floor(quietFrames.length / 2)]));
      diag('endpoint', { reason: phraseLength >= SAMPLE_RATE * TUNING.longPhraseSeconds ? 'long-pause' : 'pause', phraseSeconds: phraseLength / SAMPLE_RATE, speechSeconds: speechSamples / SAMPLE_RATE, trailingSilenceSeconds: trailingSilence / SAMPLE_RATE, noiseFloor, energySeen, peakRms: Math.round(phrasePeakRms * 100000) / 100000 });
      decodePhrase(true);
    } else if (!hasSpeech && phraseLength > SAMPLE_RATE) {
      // Retain a brief lead-in; do not grow a buffer while the room is quiet.
      phrase.copyWithin(0, phraseLength - 3200, phraseLength);
      blockRms.copyWithin(0, Math.floor((phraseLength - 3200) / 320));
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
        diagnostics = data.diagnostics === true;
        utteranceId = 0;
        energyHistory.length = 0;
        noiseFloor = 0.00006;
        sessionVoiceLevel = 0;
        decodeInterval = SAMPLE_RATE * TUNING.partialMinSeconds;
        lastInferenceMs = 0;
        biasText = '';
        if (vad) vad.reset();
        if (!vad) diag('vad-fallback', {});
        break;
      case 'bias':
        // Expected-word biasing: the reader sends the upcoming reference words
        // after each final; every new decode stream is created biased toward them.
        biasText = (data.words || []).join('/');
        diag('bias', { words: (data.words || []).length });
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
        diag('endpoint', { reason: 'stop', phraseSeconds: phraseLength / SAMPLE_RATE, speechSeconds: speechSamples / SAMPLE_RATE, trailingSilenceSeconds: trailingSilence / SAMPLE_RATE, noiseFloor });
        decodePhrase(true);
        freeStream();
        send({ type: 'stopped', sessionId: data.sessionId });
        break;
      case 'dispose':
        generation += 1;
        abortController?.abort();
        freeStream();
        if (vad) { vad.free(); vad = null; }
        if (recognizer) recognizer.free();
        recognizer = null;
        loading = null;
        self.close();
        break;
      case 'clear-cache':
        generation += 1;
        abortController?.abort();
        freeStream();
        if (vad) { vad.free(); vad = null; }
        if (recognizer) recognizer.free();
        recognizer = null;
        loading = null;
        await packLock(async () => { for (const key of await caches.keys()) if (key.startsWith(CACHE_PREFIX)) await caches.delete(key); });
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
