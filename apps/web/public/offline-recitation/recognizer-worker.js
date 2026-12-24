/* global OfflineRecognizer, createVad */
/* Licensed local speech inference. See NOTICE.md and model-manifest.json. */
'use strict';

const BASE = new URL('./', self.location.href).href;
const CACHE_PREFIX = 'hifz-offline-recitation-';
const BOOTSTRAP_CACHE = CACHE_PREFIX + 'bootstrap';
const PACK_LOCK = 'hifz-voice-pack';
const TUNING = Object.freeze({ partialMinSeconds: 0.6, partialMaxSeconds: 5, maxPhraseSeconds: 30, silenceEndpointSeconds: 0.5, longPhraseSeconds: 4, longPhraseSilenceEndpointSeconds: 0.28, speechDetector: 'silero', forcedCommitSeconds: 5, forcedCommitHardSeconds: 7, commitWindowSeconds: 0.2, commitGatedWindowSeconds: 0.12, commitMinLeadSeconds: 1.0, commitTailSeconds: 0.8, commitOverlapSeconds: 1.0, hotwordsScore: 0.8, maxActivePaths: 2 });
let manifest;
let runtime;
let recognizer;
let supportsHotwords = false;
let hybridDecoder = false;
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
let lastDecodeBias = null;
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
  lastDecodeBias = null;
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

// --- Follow engine (opt-in): tracks the known text through the encoder's
// per-frame output instead of transcribing phrases. It reuses the verified
// encoder bytes of the loaded pack; its code and runtime live in follow/.
let followAssets = null;      // { encoder, tokens }: verified bytes of the loaded pack
let nativeVoice = null;       // the iPhone app runs the audio model itself: what it reported about it
let followEngine = null;
let followThreads = 1;
let followLoading = null;
let followActive = false;     // this session is routed to the follow engine
let followPending = null;     // audio that arrived while the engine was starting
let followExpected = null;
// Threaded WebAssembly needs this worker to start workers of its own, running
// the runtime's thread script. Some environments cannot (and starting the
// threads would then hang), so try it first: no error within a moment = fine.
function threadWorkersStart() {
  return new Promise(resolve => {
    let thread;
    const done = ok => { clearTimeout(timer); try { if (thread) thread.terminate(); } catch { /* already gone */ } resolve(ok); };
    const timer = setTimeout(() => done(true), 1500);
    try {
      thread = new Worker(new URL('follow/ort/ort-wasm-simd-threaded.mjs', BASE), { type: 'module', name: 'thread-probe' });
      thread.onerror = () => done(false);
    } catch { done(false); }
  });
}
// Everything the engine needs besides the model: its code, a small add-on and
// whether threads work here. Fetched while the 200 MB pack is still being read.
let followParts = null;
function loadFollowParts() {
  followParts ??= Promise.all([
    import(new URL('follow/ort/ort.wasm.min.mjs', BASE).href),
    import(new URL('follow/follow-engine.mjs', BASE).href),
    fetch(new URL('follow/ctc-head.bin', BASE).href).then(async response => {
      if (!response.ok) throw new Error('The follow engine add-on could not be downloaded.');
      return new Float32Array(await response.arrayBuffer());
    }),
    self.crossOriginIsolated === true ? threadWorkersStart() : false,
  ]);
  followParts.catch(() => { followParts = null; });      // a later try fetches again
  return followParts;
}
function ensureFollowEngine() {
  if (followEngine) return Promise.resolve(followEngine);
  if (!followAssets) return Promise.reject(new Error('The follow engine needs the browser voice pack.'));
  followLoading ??= (async () => {
    const builtFrom = Date.now();
    const loadReference = () => fetch(new URL('../quran-reference-v1.json', BASE).href).then(response => { if (!response.ok) throw new Error('Quran reference unavailable'); return response.json(); }).then(data => data.words);
    const output = {
      post: message => { if (message.sessionId === sessionId || message.type === 'error') send(message); },
      diag: (event, data) => diag(event, data),
    };
    if (nativeVoice) {
      const engine = await import(new URL('follow/follow-engine.mjs', BASE).href);
      followEngine = await engine.createFollowEngine({ tokensText: new TextDecoder().decode(followAssets.tokens), nativeModel: runNativeModel, loadReference, ...output });
      return followEngine;
    }
    const [ort, engine, head, threaded] = await loadFollowParts();
    ort.env.wasm.wasmPaths = new URL('follow/ort/', BASE).href;
    // Several threads when the page is cross-origin isolated (it is when the
    // server sends the isolation headers); otherwise, or if that fails, one.
    // Timed on a 10-core, 12-thread laptop: with nothing else running 8 is a
    // little faster than 6 (6.5 s of audio in ~228 against ~272 ms). With other
    // programs busy it is far slower (6 s in ~450 against ~300 ms), because every
    // thread waits for the slowest. Devices reporting 8 or fewer (phones) keep half.
    const cores = (self.navigator && self.navigator.hardwareConcurrency) || 2;
    let threads = threaded ? Math.max(1, Math.min(6, Math.max(Math.floor(cores / 2), cores - 4))) : 1;
    const create = () => engine.createFollowEngine({
      ort, encoder: followAssets.encoder, tokensText: new TextDecoder().decode(followAssets.tokens), head,
      ...output, loadReference,
    });
    ort.env.wasm.numThreads = threads;
    try { followEngine = await create(); }
    catch (error) {
      if (threads <= 1) throw error;
      threads = 1; ort.env.wasm.numThreads = 1;      // threads unavailable here: one thread still works
      followEngine = await create();
    }
    followThreads = threads;
    followAssets.encoder = null;      // the engine holds its own copy; this one is 174 MB
    diag('follow-engine-built', { ms: Date.now() - builtFrom, threads: followThreads, isolated: self.crossOriginIsolated === true, duringSession: sessionId != null });
    return followEngine;
  })().catch(error => { followLoading = null; throw error; });
  return followLoading;
}
async function startFollow(session) {
  followActive = true; followPending = []; followExpected = null;
  try {
    const engine = await ensureFollowEngine();
    if (sessionId !== session || !followActive) return;
    engine.begin(session);
    if (followExpected) engine.expect(followExpected);
    const queued = followPending; followPending = null;
    for (const samples of queued) engine.accept(samples);
    diag('follow-ready', nativeVoice ? { native: true, ...nativeVoice } : { threads: followThreads, isolated: self.crossOriginIsolated === true });
  } catch (error) {
    // Fall back to the classic recognizer for this session; nothing is lost.
    if (sessionId !== session) return;
    if (nativeVoice || !recognizer) { followActive = false; followPending = null; freeStream(); send({ type: 'error', sessionId: session, message: 'The voice engine could not start. Please try again.' }); return; }
    const queued = followPending || []; followActive = false; followPending = null;
    diag('follow-unavailable', { message: String((error && error.message) || error) });
    for (const samples of queued) acceptAudio(samples);
  }
}
// Experimental contextual packs may request a biased stream. Default packs
// stay unbiased even when the reader supplies reference context.
function newStream(useContext = true) {
  if (!useContext || !biasText || !supportsHotwords) return recognizer.createStream();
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
  commitTail = null;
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

async function readAsset(file, cache, progress, signal, storage = { complete: Boolean(cache) }, previousCache = null) {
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
  let data;
  if (previousCache) {
    // Reuse unchanged assets across versioned runtime updates. Verify against
    // the NEW manifest and copy durably before promoting its bootstrap.
    try {
      const previous = await previousCache.match(url);
      if (previous) data = await readVerified(previous);
    } catch (error) { if (signal.aborted) throw error; }
  }
  if (!data) {
    storage.fetched = true;
    // At most three tries per file; never cache an incomplete response.
    for (let attempt = 0; ; attempt++) {
      try { data = await readVerified(await fetch(url, { signal, cache: 'no-cache' })); break; }
      catch (error) {
        if (attempt >= 2 || signal.aborted) throw error;
        await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
  }
  if (cache) {
    try { await cache.put(url, new Response(data, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(data.length) } })); }
    catch { storage.complete = false; }
  } else storage.complete = false;
  return data;
}

// A synchronous loopback request is confined to this worker, like WASM
// inference. It preserves serialized phrase/session handling and never blocks
// the reader UI. Cancellation terminates the worker; capture retains its
// existing bounded-backlog watchdog. No remote server URLs are accepted.
async function loadDesktop(serverUrl) {
  const url = new URL(serverUrl);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('The desktop engine must run on this computer.');
  }
  if (recognizer) { send({ type: 'ready', packVersion: manifest?.packVersion }); return; }
  const currentGeneration = generation;
  abortController = new AbortController();
  const signal = abortController.signal;
  send({ type: 'progress', phase: 'loading', loaded: 0, total: 1 });
  try {
    const response = await fetch(new URL('health', url), { signal, cache: 'no-store' });
    if (!response.ok) throw new Error('Desktop engine unavailable');
    const health = await response.json();
    if (signal.aborted || currentGeneration !== generation) return;
    if (health.ready !== true || health.sampleRate !== SAMPLE_RATE || typeof health.packVersion !== 'string') throw new Error('Desktop engine is incompatible');
    supportsHotwords = false; hybridDecoder = false; vad = null;
    manifest = { packVersion: health.packVersion };
    recognizer = {
      handle: 1,
      createStream() { return { handle: 1, acceptWaveform(_rate, pcm) { this.pcm = pcm; }, free() { this.pcm = null; } }; },
      decode(value) {
        const request = new XMLHttpRequest();
        request.open('POST', new URL('recognize', url).href, false);
        request.setRequestHeader('Content-Type', 'application/octet-stream');
        request.send(value.pcm);
        if (request.status !== 200) throw new Error('The desktop engine stopped responding. Restart it or switch to the browser engine.');
        const result = JSON.parse(request.responseText);
        if (typeof result.text !== 'string' || result.text.length > 20000) throw new Error('The desktop engine returned an invalid phrase.');
        value.result = result;
      },
      getResult(value) { return value.result; },
      free() {},
    };
    send({ type: 'ready', packVersion: health.packVersion, saved: false, backend: 'desktop' });
  } catch {
    if (signal.aborted) return;
    throw new Error('Start the desktop engine on this computer, then retry. You can also switch to the browser engine.');
  } finally { if (generation === currentGeneration) abortController = null; }
}

// The iPhone app (ios-shell) carries the audio model and runs it natively:
// faster than WebAssembly, and the model is never held in the web view's
// limited memory. The word following stays the same code as on the web.
async function runNativeModel(features) {
  const response = await fetch(new URL('/native/voice', BASE).href, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: features, cache: 'no-store' });
  if (!response.ok) throw new Error('The voice engine stopped responding. Please restart recitation.');
  return new Float32Array(await response.arrayBuffer());
}
/** @returns {Promise<boolean>} false when the app cannot run the model; the browser engine is used then */
async function loadNative() {
  if (recognizer) { send({ type: 'ready', packVersion: manifest?.packVersion }); return true; }
  const currentGeneration = generation;
  send({ type: 'progress', phase: 'loading', loaded: 0, total: 1 });
  try {
    const [status, tokens] = await Promise.all([fetch(new URL('/native/voice', BASE).href, { cache: 'no-store' }), fetch(new URL('models/tokens.txt', BASE).href)]);
    if (!status.ok || !tokens.ok) return false;
    const report = await status.json();
    if (report.ready !== true || typeof report.packVersion !== 'string') return false;
    const bytes = new Uint8Array(await tokens.arrayBuffer());
    if (generation !== currentGeneration) return true;
    nativeVoice = { threads: report.threads, runMs: report.runMs, loadMs: report.loadMs };
    followAssets = { tokens: bytes }; followEngine = null; followLoading = null;
    supportsHotwords = false; hybridDecoder = false; vad = null;
    manifest = { packVersion: report.packVersion };
    // Every session uses the follow engine; there is no phrase recognizer here.
    recognizer = { handle: 1, free() {} };
    send({ type: 'ready', packVersion: report.packVersion, saved: true, backend: 'native' });
    return true;
  } catch { return false; }
}

// engine 'follow': build only the word-by-word engine. The standard recognizer
// holds a second copy of the same 174 MB model, which costs a phone seconds and
// hundreds of megabytes for something that session never uses. It is built when
// asked for, or when the word-by-word engine cannot start on this device.
async function load(engine) {
  if (recognizer || (engine === 'follow' && followEngine)) { send({ type: 'ready', packVersion: manifest?.packVersion }); return; }
  if (loading) return loading;
  const currentGeneration = generation;
  abortController = new AbortController();
  const { signal } = abortController;
  if (engine === 'follow') void loadFollowParts().catch(() => { /* reported when the engine is built */ });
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
      let previousCache;
      if (update && previous.packVersion !== manifest.packVersion) {
        try { previousCache = await caches.open(CACHE_PREFIX + previous.packVersion); } catch { /* Download normally. */ }
      }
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
        }, signal, storage, previousCache && previous.files.some(saved => saved.path === file.path && saved.size === file.size && saved.sha256 === file.sha256) ? previousCache : null));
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
    // Shared, read-only: the follow engine builds its own session from these.
    followAssets = assets.has('models/encoder.onnx') && assets.has('models/tokens.txt')
      ? { encoder: assets.get('models/encoder.onnx'), tokens: assets.get('models/tokens.txt') } : null;
    followEngine = null; followLoading = null;
    let followOnly = engine === 'follow' && Boolean(followAssets);
    if (followOnly) {
      try { await ensureFollowEngine(); }
      catch (error) {
        // Building it may have edited the model bytes, so read them again.
        console.warn('[offline-recitation] word-by-word engine unavailable, using the standard one', error);
        followOnly = false; followAssets = null; assets.clear();
        await loadAssets();
      }
      if (signal.aborted || generation !== currentGeneration) return;
    }
    if (!followOnly) {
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
            if (name === 'sherpa-onnx-vad.js' && !assets.has('runtime/' + name)) continue;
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
      // Older saved packs have no BPE vocabulary or hotword runtime export.
      // Keep them usable offline with the decoder they originally shipped with.
      const contextualMode = ['contextual-beam-v1', 'greedy-with-context-verification-v1'].includes(manifest.recognitionDecoder);
      supportsHotwords = contextualMode && manifest.files.some(file => file.path === 'models/bpe.vocab')
        && typeof runtime._SherpaOnnxCreateOfflineStreamWithHotwords === 'function';
      // This mode shares one model between greedy live following and a
      // contextual beam decoder used only for completed phrases.
      hybridDecoder = supportsHotwords && manifest.recognitionDecoder === 'greedy-with-context-verification-v1';
      recognizer = new OfflineRecognizer({
        featConfig: { sampleRate: 16000, featureDim: 80 },
        modelConfig: {
          transducer: { encoder: '/encoder.onnx', decoder: '/decoder.onnx', joiner: '/joiner.onnx' },
          tokens: '/tokens.txt', numThreads: 1, provider: 'cpu', debug: 0,
          modelType: 'nemo_transducer',
          ...(supportsHotwords ? { modelingUnit: 'bpe', bpeVocab: '/bpe.vocab' } : {}),
        },
        // Greedy is the measured default. Context modes require an explicit
        // experimental manifest; their boosted scores are not probabilities.
        decodingMethod: hybridDecoder ? 'greedy_search_with_hotwords' : supportsHotwords ? 'modified_beam_search' : 'greedy_search', maxActivePaths: TUNING.maxActivePaths, hotwordsScore: TUNING.hotwordsScore,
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

// Kept out of TUNING: transcript clean-up measured on the benchmark fixtures
// (research/voice-improvement/engine-tuning, 2026-11-21). A word whose tokens
// the model itself scores below this mean log-prob is dropped; at -0.8 no
// correct word was lost on any fixture, while some hallucinated words on
// silence or chatter go. Stricter cuts (-0.5) started losing real words.
const MIN_WORD_LOG_PROB = -0.8;
// Per-word mean token log-prob of the most recent decode. Applied only when
// the transcript being emitted is exactly the one it was computed for.
let lastWordScores = [];
// After a forced commit, the committed final's last words (diacritics
// stripped). The 1 s overlap re-decodes them at the head of the next
// utterance; an exact repeat there is dropped rather than shown twice.
let commitTail = null;
const plainWord = word => String(word).normalize('NFKC').replace(/[ؐ-ًؚ-ٰٟۖ-ۭ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي');

function scoreWords(result) {
  const tokens = result.tokens || [];
  const logProbs = result.ys_log_probs || result.ysLogProbs || [];
  const words = [];
  tokens.forEach((token, i) => {
    if (!words.length || /^[\s▁]/.test(token)) words.push({ word: '', logProbs: [] });
    const current = words[words.length - 1];
    current.word += token.replace(/[\s▁]/g, '');
    current.logProbs.push(typeof logProbs[i] === 'number' ? logProbs[i] : 0);
  });
  return words.filter(w => w.word).map(w => ({ word: w.word, mean: w.logProbs.reduce((a, b) => a + b, 0) / w.logProbs.length }));
}

function cleanTranscript(text, isFinal) {
  if (text && lastWordScores.map(w => w.word).join(' ') === text.split(/\s+/).filter(Boolean).join(' ')) {
    text = lastWordScores.filter(w => w.mean >= MIN_WORD_LOG_PROB).map(w => w.word).join(' ');
  }
  if (commitTail && text) {
    const head = text.split(/\s+/);
    for (let k = Math.min(2, head.length, commitTail.length); k >= 1; k--) {
      if (head.slice(0, k).map(plainWord).join(' ') === commitTail.slice(-k).join(' ')) { text = head.slice(k).join(' '); break; }
    }
    if (isFinal) commitTail = null;
  }
  return text;
}

function emitResult(text, isFinal, hardCut = false, tailSamples = 0) {
  if (!sessionId) return;
  text = cleanTranscript(text, isFinal);
  if (isFinal || text !== lastText) {
    // hardCut: the phrase was ended by the ungated forced commit, which can
    // land inside a word. The reader then distrusts this final's last word.
    // tailSamples: audio already taken in that comes after this final's words.
    send({ type: 'result', sessionId, utteranceId, text, isFinal, ...(hardCut ? { hardCut: true } : {}), ...(tailSamples > 0 ? { tailSamples } : {}) });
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
  // A handling click must not set the gain for seconds of quiet speech.
  // Disregard at most 0.1% isolated high samples, and only when their peak is
  // over four times the remaining signal. Ordinary speech keeps peak gain.
  // Histogram upper bounds avoid overstating gain at a quantized boundary.
  let gainPeak = peak;
  const outlierBudget = Math.floor(samples.length * 0.001);
  if (peak > 0.5 / 32 && outlierBudget > 0) {
    const bins = new Uint32Array(2048);
    for (const sample of samples) bins[Math.min(2047, Math.floor(Math.abs(sample - mean) / peak * 2048))]++;
    let discarded = 0;
    for (let bin = 2047; bin >= 0; bin--) {
      if (discarded + bins[bin] > outlierBudget) {
        const retainedPeak = Math.min(peak, (bin + 1) / 2048 * peak);
        if (peak > retainedPeak * 4) gainPeak = retainedPeak;
        break;
      }
      discarded += bins[bin];
    }
  }
  lastGain = gainPeak > 0 ? Math.min(32, Math.max(1, 0.5 / gainPeak)) : 1;
  if (lastGain === 1 && mean === 0) return samples;
  // Bound the exceptional impulses after amplification, never the stored PCM.
  return Float32Array.from(samples, sample => Math.max(-1, Math.min(1, (sample - mean) * lastGain)));
}

// One greedy/beam pass over phrase[start, end).
function decodeRange(start, end, streamArgs) {
  stream = newStream(...streamArgs);
  if (!stream.handle) throw new Error('The voice engine could not start a phrase. Please retry.');
  try {
    stream.acceptWaveform(SAMPLE_RATE, recognitionPcm(start, end));
    recognizer.decode(stream);
    const result = recognizer.getResult(stream);
    lastWordScores = scoreWords(result);
    return ((result.text) || '').trim();
  } finally { stream.free(); stream = null; }
}

// Kept out of TUNING: these guard a model fault, they are not pack tuning.
const COLLAPSE_MIN_VOICED_SECONDS = 1.5;
const COLLAPSE_RETRY_SHIFT_SECONDS = [0.1, 0.25];
const wordCount = text => (text ? text.split(/\s+/).length : 0);

// The model occasionally collapses on one exact window: clearly voiced audio
// decodes to nothing, or to a fraction of what the same phrase read a moment
// ago, while a start moved by 0.1 s reads it whole (recorded 2026-11-12, the
// tail after a forced commit lost "إلى عذاب السعير"). Retry such a result
// from a slightly later start and keep whichever pass heard more words.
function decodeRobust(start, end, streamArgs, previousText, voicedSeconds) {
  let text = decodeRange(start, end, streamArgs);
  const collapsed = value => (!value && voicedSeconds >= COLLAPSE_MIN_VOICED_SECONDS)
    || (wordCount(previousText) >= 3 && wordCount(value) * 2 < wordCount(previousText));
  if (!collapsed(text)) return text;
  for (const shiftSeconds of COLLAPSE_RETRY_SHIFT_SECONDS) {
    const shifted = start + Math.round(SAMPLE_RATE * shiftSeconds);
    if (end - shifted < SAMPLE_RATE * 0.35) break;
    const retry = decodeRange(shifted, end, streamArgs);
    diag('decode-retry', { shiftSeconds, words: wordCount(text), retryWords: wordCount(retry) });
    if (wordCount(retry) > wordCount(text)) text = retry;
    if (!collapsed(text)) break;
  }
  return text;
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
  if (isFinal && lastDecodeLength === phraseLength && (!supportsHotwords || lastDecodeBias === biasText) && hasSpeech && (!hybridDecoder || !biasText)) {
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
    const committed = decodeRobust(0, cut, [], '', Math.min(cut, speechSamples) / SAMPLE_RATE);
    if (committed) { emitResult(committed, true, uncommittedSeconds >= TUNING.forcedCommitHardSeconds, phraseLength - cut); utteranceId += 1; commitTail = committed.split(/\s+/).slice(-2).map(plainWord); }
    // The quietest window can still land inside a word — a sukun or held
    // vowel gap reads as a dip. Keep a short overlap so the tail re-decodes
    // the split word whole; the aligner treats the repeat like a re-read.
    const overlap = Math.min(Math.max(0, cut - Math.round(SAMPLE_RATE * TUNING.commitWindowSeconds)), Math.round(SAMPLE_RATE * TUNING.commitOverlapSeconds));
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
    const began = performance.now();
    text = decodeRobust(0, phraseLength, [!hybridDecoder || isFinal], lastText, speechSamples / SAMPLE_RATE);
    lastInferenceMs = performance.now() - began;
    diag('decode', { decoder: hybridDecoder ? (isFinal && biasText ? 'contextual-beam' : 'greedy') : supportsHotwords ? 'beam' : 'greedy', contextual: Boolean(supportsHotwords && biasText && (!hybridDecoder || isFinal)), isFinal, utteranceId, phraseSeconds: phraseLength / SAMPLE_RATE, inferenceMs: Math.round(lastInferenceMs * 10) / 10, gain: Math.round(lastGain * 1000) / 1000, dcOffset: Math.round(lastDcOffset * 1000000) / 1000000, text });
    // Leave headroom for capture and final decoding on slower devices. Never
    // repeatedly decode obsolete prefixes faster than this CPU can consume them.
    decodeInterval = Math.max(SAMPLE_RATE * TUNING.partialMinSeconds, Math.min(SAMPLE_RATE * TUNING.partialMaxSeconds, Math.ceil(lastInferenceMs * SAMPLE_RATE / 1000 * 1.2)));
  }
  emitResult(text, isFinal);
  lastDecodeLength = phraseLength;
  lastDecodeBias = biasText;
  if (isFinal) { utteranceId += 1; resetPhrase(); }
}

function schedulePartial() {
  if (partialTimer !== null || !hasSpeech) return;
  // A phrase past the hard commit bound cannot wait out the adaptive interval:
  // the ungated commit must run promptly. Between the soft and hard bounds the
  // gated check simply rides the normal decode cadence — one attempt per
  // decodeInterval of new audio, so a deferred cut cannot spin.
  // Carried context was already committed. Use the same hard-bound clock as
  // decodePhrase; otherwise overlap alone can force a decode on every packet.
  const uncommittedLength = phraseLength - overlapCarried;
  if (phraseLength - lastDecodeLength < decodeInterval && uncommittedLength < SAMPLE_RATE * TUNING.forcedCommitHardSeconds) return;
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
      case 'load': if (data.serverUrl) await loadDesktop(data.serverUrl); else if (data.native !== true || !await loadNative()) await load(data.engine); break;
      // Build the follow engine (its audio model session and the Quran start
      // index, several seconds in all) before a session asks for it, so the
      // first words of a recitation are not spent waiting for it.
      case 'warm':
        if (data.engine === 'follow' && followAssets) void ensureFollowEngine().catch(() => { /* a session falls back to the standard engine */ });
        break;
      case 'start':
        if (!recognizer && !(data.engine === 'follow' && followEngine)) throw new Error('Download the voice pack before starting recitation.');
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
        if (!vad && !nativeVoice) diag('vad-fallback', {});
        if (followEngine) followEngine.cancel();
        followActive = false; followPending = null;
        if ((data.engine === 'follow' || nativeVoice) && followAssets) void startFollow(data.sessionId);
        break;
      case 'expect':
        if (!sessionId || data.sessionId !== sessionId || !followActive) return;
        if (!Number.isSafeInteger(data.base) || !Number.isSafeInteger(data.next) || !Array.isArray(data.forms) || data.forms.length > 2000
          || data.forms.some(forms => !Array.isArray(forms) || forms.length > 16 || forms.some(form => typeof form !== 'string' || form.length > 60))) return;
        followExpected = { base: data.base, next: data.next, forms: data.forms };
        if (followEngine && !followPending) followEngine.expect(followExpected);
        break;
      case 'bias':
        if (!sessionId || data.sessionId !== sessionId) return;
        if (!Array.isArray(data.words) || data.words.length > 40
          || data.words.some(word => typeof word !== 'string' || !word.length || word.length >= 200 || /[\/\0\r\n]/.test(word))) return;
        // Expected-word biasing: the reader sends the upcoming reference words
        // after each final; every new decode stream is created biased toward them.
        biasText = (data.words || []).join('/');
        diag('bias', { words: (data.words || []).length, applied: supportsHotwords, verificationOnly: hybridDecoder });
        break;
      case 'audio':
        if (data.sessionId !== sessionId || !(recognizer || followEngine)) return;
        if (data.sampleRate !== 16000 || !(data.samples instanceof Float32Array)) throw new Error('The microphone supplied an unsupported audio format.');
        if (data.samples.length > 16000 * 12) throw new Error('The microphone supplied too much audio at once. Please restart recitation.');
        if (!data.samples.every(Number.isFinite)) throw new Error('The microphone supplied invalid audio. Please restart recitation.');
        if (followActive) { if (followPending) followPending.push(data.samples); else followEngine.accept(data.samples); }
        else acceptAudio(data.samples);
        send({ type: 'consumed', sessionId, sequence: data.sequence });
        break;
      case 'stop':
        if (data.sessionId !== sessionId || !(recognizer || followEngine)) return;
        diag('endpoint', { reason: 'stop', phraseSeconds: phraseLength / SAMPLE_RATE, speechSeconds: speechSamples / SAMPLE_RATE, trailingSilenceSeconds: trailingSilence / SAMPLE_RATE, noiseFloor });
        if (followActive && !followPending && followEngine) { await followEngine.finish(); followActive = false; }
        else { followActive = false; followPending = null; if (recognizer && !nativeVoice) decodePhrase(true); }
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
        followEngine = null; followLoading = null; followAssets = null;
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
