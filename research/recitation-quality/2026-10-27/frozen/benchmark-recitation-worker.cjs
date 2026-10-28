/* eslint-disable @typescript-eslint/no-require-imports -- Executes a classic browser worker in a Node VM. */
// Real vendored WASM; no browser automation, microphone, network, or real-time sleeps.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const os = require('node:os');
const assert = require('node:assert/strict');
const { webcrypto, createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { pathToFileURL } = require('node:url');

const app = path.resolve(__dirname, '../../../../apps/web');
const assets = path.join(__dirname, 'pack');
const base = 'https://worker-benchmark.test/offline-recitation/';
const args = process.argv.slice(2);
function option(name, fallback) { const index = args.indexOf(name); return index < 0 ? fallback : args[index + 1]; }
const workerPath = path.resolve(option('--worker', path.join(assets, 'recognizer-worker.js')));
const outputPath = path.resolve(option('--output', path.join(app, '../../research/voice-improvement/worker-benchmark.json')));
const desktopServer = option('--server', null);
if (desktopServer) assert.ok(/^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/$/.test(desktopServer), 'Only loopback desktop servers are permitted');
const fixtureManifestPath = option('--fixtures', null);
const wavPath = option('--wav', null);
const expectedRange = option('--expected', null);
let cases = option('--cases', wavPath ? '' : fixtureManifestPath ? '' : 'normal,quiet04,quiet02,continuous').split(',').filter(Boolean);
const workerSource = fs.readFileSync(workerPath, 'utf8');
const packDir = option('--pack', null) ? path.resolve(option('--pack')) : null;
const pack = JSON.parse(fs.readFileSync(path.join(packDir || assets, 'model-manifest.json'), 'utf8'));
// --bias <N>: emulate the reader — after each final, feed the worker the next N
// canonical reference words past the aligner cursor as per-stream hotwords
// (needs a worker that handles {type:'bias'} and a hotwords-capable wasm).
const biasWindow = parseInt(option('--bias', '0'), 10) || 0;
const biasScore = parseFloat(option('--bias-score', '1.2'));
const biasPathologicalMs = parseInt(option('--bias-pathological-ms', '60000'), 10);
const round = value => Math.round(value * 1000) / 1000;
const cpuMs = usage => (usage.user + usage.system) / 1000;

class MemoryCacheStorage {
  constructor() { this.entries = new Map(); }
  async open(name) {
    if (!this.entries.has(name)) this.entries.set(name, new Map());
    const entries = this.entries.get(name);
    return {
      match: async url => { const entry = entries.get(String(url)); return entry ? new Response(entry.bytes, { headers: entry.headers }) : undefined; },
      put: async (url, response) => entries.set(String(url), { bytes: new Uint8Array(await response.arrayBuffer()), headers: [...response.headers] }),
      delete: async url => entries.delete(String(url)),
    };
  }
  async keys() { return [...this.entries.keys()]; }
  async delete(name) { return this.entries.delete(name); }
}

// This test-only adapter adds Node process startup time per request. Browser
// workers use XMLHttpRequest directly; do not treat these timings as browser latency.
class DesktopRequest {
  open(method, url, async) { assert.equal(method, 'POST'); assert.equal(async, false); assert.equal(url, new URL('recognize', desktopServer).href); this.url=url; }
  setRequestHeader() {}
  send(samples) {
    const code = "const http=require('http');const chunks=[];process.stdin.on('data',c=>chunks.push(c));process.stdin.on('end',()=>{const body=Buffer.concat(chunks);const r=http.request(process.argv[1],{method:'POST',headers:{'Content-Type':'application/octet-stream','Content-Length':body.length}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>process.stdout.write(JSON.stringify({status:res.statusCode,text})));});r.on('error',()=>process.exit(1));r.end(body);});";
    const result = require('node:child_process').spawnSync(process.execPath, ['-e',code,this.url], {input:Buffer.from(samples.buffer,samples.byteOffset,samples.byteLength),maxBuffer:131072,timeout:20000,windowsHide:true});
    if(result.status!==0) throw new Error('Desktop engine request failed');
    const response=JSON.parse(result.stdout.toString());this.status=response.status;this.responseText=response.text;
  }
}

function createHarness({ onMessage = null, drainPartials = true } = {}) {
  const blobs = new Map();
  let nextBlob = 0;
  let closed = false;
  let run = null;
  let audioSeconds = 0;
  let messageStarted = 0;
  let virtualStart = 0;
  let virtualFinish = 0;
  let runStart = 0;
  const messages = [];
  const rawExamples = [];
  const queuedTimers = [];
  function scheduleTimer(callback, delay, ...values) { if (!drainPartials || !run || delay > 0) return setTimeout(callback, delay, ...values); const timer = { callback: () => callback(...values), cancelled: false }; queuedTimers.push(timer); return timer; }
  function cancelTimer(timer) { if (timer && typeof timer === 'object' && 'cancelled' in timer) timer.cancelled = true; else clearTimeout(timer); }
  class ScriptBlob { constructor(parts) { this.parts = parts; } }
  class WorkerURL extends URL {
    static createObjectURL(blob) { const url = `blob:benchmark-${++nextBlob}`; blobs.set(url, blob.parts.map(part => typeof part === 'string' ? part : Buffer.from(part).toString('utf8')).join('')); return url; }
    static revokeObjectURL(url) { blobs.delete(url); }
  }
  const sandbox = {
    console, performance, WebAssembly, XMLHttpRequest: DesktopRequest, crypto: webcrypto, caches: new MemoryCacheStorage(),
    BIAS_HOTWORD_SCORE: biasScore,
    URL: WorkerURL, Blob: ScriptBlob, Response, Request, Headers, AbortController, DOMException,
    TextEncoder, TextDecoder, ArrayBuffer, Uint8Array, Uint8ClampedArray, Int8Array, Int16Array,
    Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array,
    atob, btoa, setTimeout: scheduleTimer, clearTimeout: cancelTimer, location: { href: base + 'recognizer-worker.js' },
    close: () => { closed = true; },
    postMessage: message => {
      messages.push(message);
      onMessage?.(message);
      if (!run) return;
      if (message.type === 'error') run.errors.push(message.message);
      if (message.type === 'consumed') run.acknowledgements++;
      if (message.type === 'result') {
        run.results.push({ ...message, audioSeconds: round(audioSeconds), processingElapsedMs: round(performance.now() - runStart), simulatedAvailableMs: round(virtualStart + performance.now() - messageStarted) });
        if (run.bias) {
          const b = run.bias;
          const snap = b.aligner.update({ utteranceId: `${run.name}:${message.utteranceId}`, text: message.text || '', isFinal: message.isFinal === true });
          const lastKey = snap.confirmedWordKeys.at(-1);
          if (message.isFinal && lastKey && lastKey !== b.cursorKey) {
            b.cursorKey = lastKey;
            const idx = b.referenceOrdinal(lastKey);
            const words = [...new Set(b.words.slice(idx + 1, idx + 1 + biasWindow))];
            const joined = words.join('/');
            if (joined !== b.sent) { b.sent = joined; b.pending = words; b.updates = (b.updates || 0) + 1; }
          }
        }
      }
    },
    fetch: async (input, options = {}) => {
      const url = String(input);
      if (desktopServer && url === new URL('health', desktopServer).href) return fetch(url, options);
      assert.ok(url.startsWith(base), 'No external requests permitted');
      if (options.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const relative = url.slice(base.length);
      let location = path.resolve(assets, relative);
      assert.ok(location.startsWith(assets + path.sep), 'Asset escaped its directory');
      if (packDir) {
        const override = path.resolve(packDir, relative);
        assert.ok(override.startsWith(packDir + path.sep), 'Pack asset escaped its directory');
        if (fs.existsSync(override)) location = override;
      }
      const bytes = fs.readFileSync(location);
      return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
    },
    __benchmarkDecode: (samples, wall, cpu) => { if (run) run.decodes.push({ audioSeconds: round(audioSeconds), windowSeconds: round(samples / 16000), wallMs: round(wall), cpuMs: round(cpu) }); },
    __benchmarkCpu: () => process.cpuUsage(),
    __benchmarkCpuDelta: start => cpuMs(process.cpuUsage(start)),
    __benchmarkRaw: result => {
      if (rawExamples.length >= 3 || !result?.text) return;
      const copied = JSON.parse(JSON.stringify(result));
      rawExamples.push({ keys: Object.keys(copied), example: Object.fromEntries(Object.entries(copied).map(([key, value]) => [key, Array.isArray(value) ? value.slice(0, 20) : value])) });
    },
  };
  sandbox.self = sandbox;
  let context = vm.createContext(sandbox);
  sandbox.importScripts = url => { assert.ok(blobs.has(url)); vm.runInContext(blobs.get(url), context, { filename: url }); };
  vm.runInContext(workerSource, context, { filename: workerPath });
  return {
    messages, rawExamples,
    async load() {
      const start = performance.now(); const cpu = process.cpuUsage();
      await context.onmessage({ data: { type: 'load', ...(desktopServer ? {serverUrl:desktopServer} : {}) } });
      assert.ok(messages.some(message => message.type === 'ready'), JSON.stringify(messages.filter(message => message.type === 'error')));
      const duration = { wallMs: round(performance.now() - start), cpuMs: round(cpuMs(process.cpuUsage(cpu))) };
      // Observe the native boundary without changing PCM, decode scheduling, or returned results.
      vm.runInContext(`{
        const lengths = new WeakMap();
        // Contextual streams bypass recognizer.createStream; instrument the
        // common prototype so their window lengths are measured as well.
        if (typeof OfflineStream !== 'undefined') {
          const accept = OfflineStream.prototype.acceptWaveform;
          OfflineStream.prototype.acceptWaveform = function(rate, samples) { lengths.set(this,samples.length);return accept.call(this,rate,samples); };
        } else {
          const create=recognizer.createStream;
          recognizer.createStream=function(...args) {
            const stream=create.apply(this,args), accept=stream.acceptWaveform;
            stream.acceptWaveform=function(rate,samples) {lengths.set(this,samples.length);return accept.call(this,rate,samples);};return stream;
          };
        }
        const decode = recognizer.decode;
        recognizer.decode = function(stream, ...args) {
          const start = performance.now(); const cpu = __benchmarkCpu();
          try { return decode.call(this, stream, ...args); }
          finally { __benchmarkDecode(lengths.get(stream) || 0, performance.now() - start, __benchmarkCpuDelta(cpu)); }
        };
        const result = recognizer.getResult;
        recognizer.getResult = function(...args) { const value = result.apply(this, args); __benchmarkRaw(value); return value; };
      }`, context);
      return duration;
    },
    startRun(value) { run = value; audioSeconds = 0; virtualFinish = 0; runStart = performance.now(); },
    async send(data, atSeconds = audioSeconds) {
      assert.ok(!closed); audioSeconds = atSeconds; messageStarted = performance.now(); virtualStart = Math.max(virtualFinish, audioSeconds * 1000);
      await context.onmessage({ data });
      // Drain the worker's deferred zero-delay work between simulated microphone
      // arrivals. This avoids suppressing partials when no real-time sleeps run.
      while (queuedTimers.length) { const timer = queuedTimers.shift(); if (!timer.cancelled) await timer.callback(); }
      virtualFinish = virtualStart + performance.now() - messageStarted;
      if (run) run.maxSimulatedBacklogMs = Math.max(run.maxSimulatedBacklogMs, virtualFinish - audioSeconds * 1000);
    },
    endRun() { if (run) { run.simulatedFinishMs = round(virtualFinish); run.maxSimulatedBacklogMs = round(run.maxSimulatedBacklogMs); } run = null; },
    async dispose() { await context.onmessage({ data: { type: 'dispose' } }); context = null; },
  };
}

function readWav(filename) {
  const wav = fs.readFileSync(filename);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  let format; let data;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const size = wav.readUInt32LE(offset + 4); const tag = wav.toString('ascii', offset, offset + 4);
    if (tag === 'fmt ') format = { encoding: wav.readUInt16LE(offset + 8), channels: wav.readUInt16LE(offset + 10), sampleRate: wav.readUInt32LE(offset + 12), bits: wav.readUInt16LE(offset + 22) };
    if (tag === 'data') data = wav.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + size % 2;
  }
  assert.deepEqual(format, { encoding: 1, channels: 1, sampleRate: 16000, bits: 16 });
  assert.ok(data);
  return Float32Array.from({ length: data.length / 2 }, (_, index) => data.readInt16LE(index * 2) / 32768);
}
function normalize(word) { return word.normalize('NFKC').replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/ک/g, 'ك').replace(/[^\u0621-\u063a\u0641-\u064a\u066e-\u066f\u0671-\u06d3\u06fa-\u06fc]/g, ''); }
function score(expected, text) {
  const actual = text.split(/\s+/).map(normalize).filter(Boolean);
  const reference = expected.map(word => new Set([normalize(word.text), normalize(word.text.replace(/\u0670/g, 'ا'))]));
  const lcs = Array.from({ length: reference.length + 1 }, () => new Uint16Array(actual.length + 1));
  const edit = Array.from({ length: reference.length + 1 }, (_, i) => { const row = new Uint16Array(actual.length + 1); row[0] = i; return row; });
  for (let j = 0; j <= actual.length; j++) edit[0][j] = j;
  for (let i = 1; i <= reference.length; i++) for (let j = 1; j <= actual.length; j++) {
    lcs[i][j] = reference[i - 1].has(actual[j - 1]) ? lcs[i - 1][j - 1] + 1 : Math.max(lcs[i - 1][j], lcs[i][j - 1]);
    edit[i][j] = Math.min(edit[i - 1][j] + 1, edit[i][j - 1] + 1, edit[i - 1][j - 1] + (reference[i - 1].has(actual[j - 1]) ? 0 : 1));
  }
  const matched = []; let i = reference.length; let j = actual.length;
  while (i && j) { if (reference[i - 1].has(actual[j - 1])) { matched.push(expected[i - 1].key); i--; j--; } else if (lcs[i - 1][j] >= lcs[i][j - 1]) i--; else j--; }
  const count = lcs[reference.length][actual.length];
  return { expectedWords: expected.length, predictedWords: actual.length, matchedWordOccurrences: count, canonicalWordCoverage: [...new Set(matched)].length, canonicalWordTotal: new Set(expected.map(word => word.key)).size, sequenceRecall: round(count / expected.length), sequencePrecision: round(actual.length ? count / actual.length : 0), wordErrorRate: round(edit[reference.length][actual.length] / expected.length) };
}
function compactSilence(samples) {
  const blocks = []; let quiet = 0;
  for (let offset = 0; offset < samples.length; offset += 320) {
    const block = samples.subarray(offset, offset + 320); const rms = Math.sqrt(block.reduce((sum, value) => sum + value * value, 0) / block.length);
    quiet = rms < .003 ? quiet + block.length : 0;
    if (quiet <= 1600) blocks.push(block);
  }
  const result = new Float32Array(blocks.reduce((sum, block) => sum + block.length, 0));
  let offset = 0; for (const block of blocks) { result.set(block, offset); offset += block.length; }
  return result;
}

async function main() {
  const samplePath = path.join(assets, 'sample.wav');
  const original = readWav(samplePath);
  const words = JSON.parse(fs.readFileSync(path.join(app, 'public/quran-pages-v1/1.json'), 'utf8')).words.filter(word => word.charType === 'word' && word.verseId <= 3).map(word => ({ key: `${word.chapterId}:${word.verseId}:${word.position}`, text: word.text }));
  const compact = compactSilence(original);
  const copies = Math.ceil(45 * 16000 / compact.length);
  const continuous = new Float32Array(compact.length * copies);
  for (let i = 0; i < copies; i++) continuous.set(compact, i * compact.length);
  const fixtures = {
    normal: { samples: original, expected: words, description: 'Existing unmodified sample.wav; 2 s trailing silence.' },
    quiet04: { samples: original.map(value => value * .04), expected: words, description: 'Same waveform at 0.04 amplitude (-28 dB), no added noise; 2 s trailing silence.' },
    quiet02: { samples: original.map(value => value * .02), expected: words, description: 'Same waveform at 0.02 amplitude (-34 dB), no added noise; 2 s trailing silence.' },
    continuous: { samples: continuous, expected: Array.from({ length: copies }, () => words).flat(), description: `Synthetic ${copies}x repetition of sample; runs below .003 RMS capped at 100 ms to prevent long-pause endpoints, then 2 s trailing silence. This is a compute stress test, not natural recitation accuracy.` },
  };
  const canonicalWords = () => {
    const canonical = [];
    for (let page = 1; page <= 604; page++) {
      const data = JSON.parse(fs.readFileSync(path.join(app, `public/quran-pages-v1/${page}.json`), 'utf8'));
      canonical.push(...data.words.filter(word => word.charType === 'word').map(word => ({ key: `${word.chapterId}:${word.verseId}:${word.position}`, text: word.text, chapterId: word.chapterId, verseId: word.verseId })));
    }
    return canonical;
  };
  if (wavPath) {
    assert.ok(expectedRange, '--wav requires --expected <chapter>:<firstVerse>-<lastVerse>');
    const match = /^(\d+):(\d+)-(\d+)$/.exec(expectedRange);
    assert.ok(match, '--expected must look like 2:1-5');
    const [, chapterId, firstVerse, lastVerse] = match.map(Number);
    const expected = canonicalWords().filter(word => word.chapterId === chapterId && word.verseId >= firstVerse && word.verseId <= lastVerse);
    assert.ok(expected.length, 'Expected range has no canonical words');
    const filename = path.resolve(wavPath);
    const name = option('--label', path.basename(filename, path.extname(filename)));
    fixtures[name] = { samples: readWav(filename), expected, description: `Exported diagnostic WAV replay; ${chapterId}:${firstVerse}-${lastVerse}.`, source: { path: filename, sha256: createHash('sha256').update(fs.readFileSync(filename)).digest('hex') } };
    cases = [name];
  }
  if (fixtureManifestPath) {
    const manifestPath = path.resolve(fixtureManifestPath);
    const extra = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.ok(Array.isArray(extra.fixtures), 'Fixture manifest must contain a fixtures array');
    const canonical = canonicalWords();
    for (const item of extra.fixtures) {
      assert.ok(typeof item.id === 'string' && typeof item.path === 'string' && Number.isInteger(item.chapterId) && Array.isArray(item.verseIds), 'Fixture requires id/path/chapterId/verseIds');
      const filename = path.resolve(path.dirname(manifestPath), item.path);
      assert.ok(filename.startsWith(path.dirname(manifestPath) + path.sep), 'Fixture path escaped its manifest directory');
      let expected = canonical.filter(word => word.chapterId === item.chapterId && item.verseIds.includes(word.verseId));
      if (item.expectedPrefix === 'basmala') expected.unshift(...words.filter(word => word.key.startsWith('1:1:')));
      if (Number.isInteger(item.repeat) && item.repeat > 1) expected = Array.from({ length: item.repeat }, () => expected).flat();
      assert.ok(expected.length, 'Fixture has no canonical expected words');
      fixtures[item.id] = { samples: readWav(filename), expected, description: `${item.reciter || 'Existing reciter'} ${item.chapterId}:${item.verseIds.join(',')} from existing local audio; 2 s trailing silence.`, source: { ...item, path: filename, sha256: createHash('sha256').update(fs.readFileSync(filename)).digest('hex') } };
    }
    if (!cases.length) cases = extra.fixtures.map(item => item.id);
  }
  if (args.includes('--self-test')) {
    const text = 'بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم';
    assert.equal(score(words, text).matchedWordOccurrences, 10);
    assert.equal(score(words, '').matchedWordOccurrences, 0);
    assert.equal(score(words, 'بسم الله الرحمن').matchedWordOccurrences, 3);
    assert.equal(score([...words, ...words, ...words], `${text} ${text}`).matchedWordOccurrences, 20);
    assert.equal(score(words, `${text} إضافي`).sequenceRecall, 1);
    assert.equal(score(words, `${text} إضافي`).predictedWords, 11);
    assert.ok(fixtures.continuous.samples.length / 16000 >= 45 && fixtures.continuous.samples.length / 16000 <= 60);
    assert.equal(fixtures.quiet02.samples.length, original.length);
    console.log('Scorer, repetition counting, empty output, extra-word precision, and fixture bounds pass.'); return;
  }
  const rescore = option('--rescore', null);
  if (rescore) {
    const target = path.resolve(rescore); const report = JSON.parse(fs.readFileSync(target, 'utf8'));
    for (const scenario of report.scenarios) scenario.coverage = score(fixtures[scenario.name].expected, scenario.finalText);
    report.scoring = 'Exact normalized canonical words, accepting both Quran dagger-alif spelling variants; LCS gives occurrence recall and precision. Rescoring preserves original raw transcripts and timing measurements.';
    fs.writeFileSync(target, JSON.stringify(report, null, 2)); console.log(`Rescored ${target}`); return;
  }
  const worker = createHarness();
  const report = { label: option('--label', 'worker'), createdAt: new Date().toISOString(), workerPath, workerSha256: createHash('sha256').update(workerSource).digest('hex'), sampleSha256: createHash('sha256').update(fs.readFileSync(samplePath)).digest('hex'), model: pack.model, revision: pack.revision, packVersion: pack.packVersion, recognitionDecoder: pack.recognitionDecoder ?? null, runtimeSha256: pack.files.find(file => file.path.endsWith('.wasm'))?.sha256, environment: { node: process.version, platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model }, method: 'Actual worker and vendored WASM in Node VM. Sequential 200 ms PCM chunks without sleeps; deferred zero-delay work drains between chunks. Virtual backlog assumes chunks arriving every 200 ms on this measured host; it is not browser microphone latency. Coverage is normalized exact-word LCS against this fixture only, not pronunciation grading or population accuracy.', load: await worker.load(), scenarios: [], rawResultExamples: worker.rawExamples };
  // Per-stream expected-word biasing (--bias): replay results through the real
  // aligner so each decode gets the next N reference words past the cursor.
  let biasLib = null;
  if (biasWindow > 0) {
    const { QuranTranscriptAligner, orthographicForms } = await import(pathToFileURL(path.join(app, '../../packages/recitation-core/src/recitation-alignment.ts')).href);
    const { RecitationReferenceWindow, referenceOrdinal } = await import(pathToFileURL(path.join(app, '../../packages/recitation-core/src/recitation-reference.ts')).href);
    const words = JSON.parse(fs.readFileSync(path.join(app, '../../packages/quran-data/assets/quran-reference-v1.json'), 'utf8')).words;
    const knownWords = new Set(words.flatMap(word => [...orthographicForms(word)]));
    biasLib = { QuranTranscriptAligner, RecitationReferenceWindow, referenceOrdinal, words, knownWords };
    report.bias = { window: biasWindow, score: biasScore };
  }
  const dedupe = values => [...new Set(values)];
  for (const name of cases) {
    const fixture = fixtures[name]; assert.ok(fixture, `Unknown case ${name}`);
    const run = { name, description: fixture.description, ...(fixture.source ? { source: fixture.source } : {}), audioSeconds: round(fixture.samples.length / 16000), maxSimulatedBacklogMs: 0, results: [], decodes: [], errors: [], acknowledgements: 0 };
    if (biasLib) {
      const startKey = fixture.expected[0].key;
      const win = new biasLib.RecitationReferenceWindow(biasLib.words, startKey);
      run.bias = { aligner: new biasLib.QuranTranscriptAligner(win.take(null), { continuePastIssues: true, knownWords: biasLib.knownWords }), words: biasLib.words, referenceOrdinal: biasLib.referenceOrdinal, cursorKey: null, sent: '', pending: null };
      const startIdx = biasLib.referenceOrdinal(startKey);
      run.initialBias = dedupe(biasLib.words.slice(startIdx, startIdx + biasWindow));
    }
    worker.startRun(run); const start = performance.now(); const cpu = process.cpuUsage();
    await worker.send({ type: 'start', sessionId: name, diagnostics: args.includes('--diagnostics') });
    if (run.initialBias) await worker.send({ type: 'bias', sessionId: name, words: run.initialBias });
    let sequence = 0;
    const samples = new Float32Array(fixture.samples.length + 32000); samples.set(fixture.samples);
    for (let offset = 0; offset < samples.length; offset += 3200) {
      await worker.send({ type: 'audio', sessionId: name, sequence: ++sequence, sampleRate: 16000, samples: samples.slice(offset, offset + 3200) }, Math.min(offset + 3200, samples.length) / 16000);
      if (run.bias?.pending) { const pending = run.bias.pending; run.bias.pending = null; await worker.send({ type: 'bias', sessionId: name, words: pending }); }
    }
    await worker.send({ type: 'stop', sessionId: name }, samples.length / 16000);
    if (run.bias?.pending) { const pending = run.bias.pending; run.bias.pending = null; await worker.send({ type: 'bias', sessionId: name, words: pending }); }
    run.processingWallMs = round(performance.now() - start); run.processingCpuMs = round(cpuMs(process.cpuUsage(cpu))); worker.endRun();
    if (run.decodes.some(decode => decode.wallMs > biasPathologicalMs)) run.pathological = true;
    if (args.includes('--diagnostics')) for (const message of worker.messages.filter(m => m.type === 'diagnostic' && m.sessionId === name)) console.log('  diag', JSON.stringify(message));
    assert.equal(run.errors.length, 0, JSON.stringify(run.errors));
    assert.equal(run.acknowledgements, sequence, `Missing PCM acknowledgement in ${name}`);
    const first = run.results.find(message => message.text.trim());
    const finals = run.results.filter(message => message.isFinal && message.text.trim());
    run.firstTextAudioSeconds = first?.audioSeconds ?? null; run.firstTextSimulatedAvailableMs = first?.simulatedAvailableMs ?? null;
    run.firstFinalAudioSeconds = finals[0]?.audioSeconds ?? null;
    run.finalText = finals.map(message => message.text).join(' ');
    run.coverage = score(fixture.expected, run.finalText);
    run.decodeCount = run.decodes.length; run.decodeWallMs = round(run.decodes.reduce((sum, value) => sum + value.wallMs, 0)); run.maxDecodeWallMs = round(Math.max(0, ...run.decodes.map(value => value.wallMs))); run.computeRealTimeFactor = round(run.processingWallMs / (samples.length / 16));
    if (run.bias) { run.biasStats = { updates: run.bias.updates || 0, lastBias: run.bias.sent }; delete run.bias; delete run.initialBias; }
    report.scenarios.push(run);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true }); fs.writeFileSync(outputPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ name, audioSeconds: run.audioSeconds, firstTextAudioSeconds: run.firstTextAudioSeconds, firstFinalAudioSeconds: run.firstFinalAudioSeconds, decodeCount: run.decodeCount, processingWallMs: run.processingWallMs, maxDecodeWallMs: run.maxDecodeWallMs, maxSimulatedBacklogMs: run.maxSimulatedBacklogMs, coverage: run.coverage }));
  }
  await worker.dispose();
  console.log(`Saved ${outputPath}`);
}
module.exports = { createHarness, readWav };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
