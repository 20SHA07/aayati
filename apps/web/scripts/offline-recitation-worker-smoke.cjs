/* eslint-disable @typescript-eslint/no-require-imports -- Node VM harness for the classic worker. */
/* Executes the real worker source and vendored WASM. No browser automation. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '../public/offline-recitation');
const base = 'https://offline-worker.test/offline-recitation/';
const workerSource = fs.readFileSync(path.join(root, 'recognizer-worker.js'), 'utf8');
const pack = JSON.parse(fs.readFileSync(path.join(root, 'model-manifest.json'), 'utf8'));

class MemoryCacheStorage {
  constructor() { this.entries = new Map(); }
  async open(name) {
    if (!this.entries.has(name)) this.entries.set(name, new Map());
    const values = this.entries.get(name);
    return {
      match: async url => values.has(String(url)) ? new Response(values.get(String(url)).bytes, { status: values.get(String(url)).status, headers: values.get(String(url)).headers }) : undefined,
      put: async (url, response) => values.set(String(url), { bytes: new Uint8Array(await response.arrayBuffer()), status: response.status, headers: [...response.headers] }),
      delete: async url => values.delete(String(url)),
    };
  }
  async keys() { return [...this.entries.keys()]; }
  async delete(name) { return this.entries.delete(name); }
}

function harness(cacheStorage, { offline = false, corrupt = false } = {}) {
  const messages = [];
  const requests = [];
  const blobs = new Map();
  let closed = false;
  let nextBlob = 0;
  class ScriptBlob { constructor(parts) { this.parts = parts; } }
  class WorkerURL extends URL {
    static createObjectURL(blob) {
      const url = 'blob:worker-test-' + ++nextBlob;
      blobs.set(url, blob.parts.map(part => typeof part === 'string' ? part : Buffer.from(part).toString('utf8')).join(''));
      return url;
    }
    static revokeObjectURL(url) { blobs.delete(url); }
  }
  const sandbox = {
    console, performance, WebAssembly, crypto: webcrypto, caches: cacheStorage,
    URL: WorkerURL, Blob: ScriptBlob, Response, Request, Headers,
    AbortController, DOMException, TextEncoder, TextDecoder,
    ArrayBuffer, Uint8Array, Uint8ClampedArray, Int8Array, Int16Array,
    Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array,
    BigInt64Array, BigUint64Array, atob, btoa, setTimeout, clearTimeout,
    location: { href: base + 'recognizer-worker.js' },
    postMessage: message => messages.push(message),
    close: () => { closed = true; },
    fetch: async (input, options = {}) => {
      const url = String(input);
      requests.push(url);
      if (options.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      if (offline) throw new TypeError('Network disabled for offline reload test');
      assert.ok(url.startsWith(base), 'Worker requested an external origin');
      const relative = url.slice(base.length);
      if (corrupt && relative === 'model-manifest.json') {
        return new Response(JSON.stringify({ ...pack, files: pack.files.filter(file => file.path === 'models/tokens.txt') }));
      }
      const bytes = fs.readFileSync(path.join(root, relative));
      if (corrupt && relative === 'models/tokens.txt') bytes[0] ^= 1;
      return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
    },
  };
  sandbox.self = sandbox;
  let context = vm.createContext(sandbox);
  sandbox.importScripts = url => {
    assert.ok(blobs.has(url), 'Runtime must execute from verified cached bytes');
    vm.runInContext(blobs.get(url), context, { filename: url });
  };
  vm.runInContext(workerSource, context, { filename: 'recognizer-worker.js' });
  return {
    messages, requests,
    async send(data) { assert.ok(!closed); await context.onmessage({ data }); },
    async dispose() { await context.onmessage({ data: { type: 'dispose' } }); context = null; },
  };
}

function samplePcm() {
  const wav = fs.readFileSync(path.join(root, 'sample.wav'));
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const length = wav.readUInt32LE(offset + 4);
    if (wav.toString('ascii', offset, offset + 4) === 'data') {
      const pcm = new Float32Array(length / 2);
      for (let i = 0; i < pcm.length; i++) pcm[i] = wav.readInt16LE(offset + 8 + i * 2) / 32768;
      return pcm;
    }
    offset += 8 + length + length % 2;
  }
  throw new Error('Sample WAV has no PCM block');
}

async function main() {
  const began = performance.now();
  const checks = [];
  const brokenStorage = new MemoryCacheStorage();
  const brokenCache = await brokenStorage.open('hifz-offline-recitation-' + pack.packVersion);
  const brokenTokens = fs.readFileSync(path.join(root, 'models/tokens.txt'));
  brokenTokens[0] ^= 1;
  await brokenCache.put(base + 'models/tokens.txt', new Response(brokenTokens));
  let broken = harness(brokenStorage, { corrupt: true });
  await broken.send({ type: 'load' });
  assert.ok(broken.messages.some(message => message.type === 'error' && message.message.includes('integrity')));
  assert.ok(!broken.messages.some(message => message.type === 'ready'));
  assert.equal(await brokenCache.match(base + 'models/tokens.txt'), undefined);
  await broken.dispose(); broken = null;
  checks.push('Corrupt cached-pack bytes fail integrity, are removed, and never become ready');

  const storage = new MemoryCacheStorage();
  const foreign = await storage.open('unrelated-application-cache');
  await foreign.put('https://unrelated.test/keep', new Response('keep'));
  let first = harness(storage);
  await first.send({ type: 'load' });
  assert.ok(first.messages.some(message => message.type === 'ready'), JSON.stringify(first.messages.filter(message => message.type === 'error')));
  assert.equal(first.requests.length, pack.files.length + 1);
  const firstDownload = first.messages.filter(message => message.type === 'progress' && message.phase === 'downloading');
  assert.equal(firstDownload.at(-1).source, 'network', 'fresh load reports a network source');
  assert.equal(first.messages.find(message => message.type === 'ready').saved, true, 'ready reports the pack was saved');
  checks.push('Real model and verified runtime load through the unmodified worker');
  checks.push('Fresh load progress reports source "network" and ready reports saved');

  await first.send({ type: 'start', sessionId: 'fixture' });
  const beforeStale = first.messages.length;
  await first.send({ type: 'audio', sessionId: 'stale', sampleRate: 16000, sequence: -1, samples: new Float32Array([NaN]) });
  assert.equal(first.messages.length, beforeStale);
  const audio = samplePcm();
  let sequence = 0;
  for (let i = 0; i < audio.length; i += 3200) {
    await first.send({ type: 'audio', sessionId: 'fixture', sampleRate: 16000, sequence: ++sequence, samples: audio.slice(i, i + 3200) });
    assert.ok(first.messages.some(message => message.type === 'consumed' && message.sessionId === 'fixture' && message.sequence === sequence));
  }
  await first.send({ type: 'audio', sessionId: 'fixture', sampleRate: 16000, sequence: ++sequence, samples: new Float32Array(32000) });
  const beforeStop = first.messages.length;
  await first.send({ type: 'stop', sessionId: 'fixture' });
  assert.ok(!first.messages.slice(beforeStop).some(message => message.type === 'result' && message.text === ''), 'Stop emitted an empty correction for a new silent phrase');
  const finals = first.messages.filter(message => message.type === 'result' && message.isFinal && message.sessionId === 'fixture');
  const text = finals.map(message => message.text).join(' ').normalize('NFKC').replace(/[\u064b-\u065f\u0670]/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(text, 'بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم');
  const stopped = first.messages.findIndex(message => message.type === 'stopped');
  assert.ok(stopped > first.messages.lastIndexOf(finals.at(-1)));
  assert.equal(first.messages.filter(message => message.type === 'consumed').length, sequence);
  checks.push('Exact sample traverses worker PCM protocol; every chunk acknowledged; final result precedes stopped');
  checks.push('Stale session audio produces no result, error, or acknowledgement');
  checks.push('Stop after automatic finalization does not erase the transcript with an empty silent phrase');
  await first.send({ type: 'start', sessionId: 'biased-fixture', diagnostics: true });
  const beforeBias = first.messages.length;
  await first.send({ type: 'bias', sessionId: 'fixture', words: ['unrelated'] });
  await first.send({ type: 'bias', sessionId: 'biased-fixture', words: ['invalid/phrase'] });
  assert.equal(first.messages.length, beforeBias, 'Stale and malformed context updates must be ignored');
  await first.send({ type: 'bias', sessionId: 'biased-fixture', words: ['بسم', 'الله', 'الرحمن', 'الرحيم', 'الحمد', 'لله', 'رب', 'العالمين'] });
  assert.ok(first.messages.some(message => message.type === 'diagnostic' && message.event === 'bias' && message.words === 8));
  let biasSequence = 0;
  for (let i = 0; i < audio.length; i += 3200) {
    await first.send({ type: 'audio', sessionId: 'biased-fixture', sampleRate: 16000, sequence: ++biasSequence, samples: audio.slice(i, i + 3200) });
  }
  await first.send({ type: 'stop', sessionId: 'biased-fixture' });
  const biasedText = first.messages.filter(message => message.type === 'result' && message.isFinal && message.sessionId === 'biased-fixture')
    .map(message => message.text).join(' ').normalize('NFKC').replace(/[\u064b-\u065f\u0670]/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(biasedText, text);
  assert.ok(!first.messages.some(message => message.type === 'error' && message.sessionId === 'biased-fixture'));
  checks.push('Session-scoped expected words run through real WASM; stale/malformed contexts are ignored and the full sample is retained');
  await first.dispose(); first = null;
  if (global.gc) global.gc();

  // Replay a pre-BPE cached pack with the current worker and real runtime.
  const legacy = { ...pack, packVersion: 'legacy-before-bpe', files: pack.files.filter(file => file.path !== 'models/bpe.vocab') };
  storage.entries.set('hifz-offline-recitation-' + legacy.packVersion, storage.entries.get('hifz-offline-recitation-' + pack.packVersion));
  await (await storage.open('hifz-offline-recitation-bootstrap')).put(base + 'model-manifest.json', new Response(JSON.stringify(legacy)));
  let second = harness(storage, { offline: true });
  await second.send({ type: 'load' });
  assert.ok(second.messages.some(message => message.type === 'ready'), JSON.stringify(second.messages.filter(message => message.type === 'error')));
  assert.deepEqual(second.requests, [base + 'model-manifest.json']);
  const secondDownload = second.messages.filter(message => message.type === 'progress' && message.phase === 'downloading');
  assert.ok(secondDownload.length > 0 && secondDownload.every(message => message.source === 'cache'), 'offline reload progress reports source "cache"');
  assert.equal(second.messages.find(message => message.type === 'ready').saved, true, 'offline ready reports the saved pack');
  assert.equal(second.messages.find(message => message.type === 'ready').packVersion, legacy.packVersion);
  checks.push('Legacy pack without BPE initializes with real WASM entirely offline');
  checks.push('Offline reload progress reports source "cache" and ready reports saved');
  await second.send({ type: 'start', sessionId: 'silence' });
  await second.send({ type: 'audio', sessionId: 'silence', sampleRate: 16000, sequence: 1, samples: new Float32Array(16000 * 8) });
  await second.send({ type: 'stop', sessionId: 'silence' });
  assert.ok(!second.messages.some(message => message.type === 'result' && message.text));
  checks.push('Eight seconds of silence produce no text through the real worker');
  await second.send({ type: 'start', sessionId: 'invalid' });
  await second.send({ type: 'audio', sessionId: 'invalid', sampleRate: 16000, sequence: 1, samples: new Float32Array([Infinity]) });
  assert.ok(second.messages.some(message => message.type === 'error' && message.sessionId === 'invalid' && message.message.includes('invalid audio')));
  checks.push('Non-finite PCM is rejected with the matching session error');
  await second.dispose(); second = null;
  if (global.gc) global.gc();
  second = harness(storage);
  await second.send({ type: 'load' });
  assert.equal(second.messages.find(message => message.type === 'ready')?.packVersion, pack.packVersion);
  const promoted = await (await storage.open('hifz-offline-recitation-bootstrap')).match(base + 'model-manifest.json');
  assert.equal((await promoted.json()).packVersion, pack.packVersion);
  checks.push('Versioned update initializes and promotes over the legacy bootstrap without deleting user data');
  await second.send({ type: 'clear-cache' });
  assert.ok(second.messages.some(message => message.type === 'cleared'));
  assert.deepEqual(await storage.keys(), ['unrelated-application-cache']);
  assert.equal(await (await foreign.match('https://unrelated.test/keep')).text(), 'keep');
  checks.push('Removing the voice pack preserves unrelated caches');
  await second.dispose(); second = null;
  const report = { runtime: 'real worker source + actual WASM in Node VM', elapsedSeconds: (performance.now()-began)/1000, checks, sampleFinalText: text };
  const outputIndex = process.argv.indexOf('--output');
  const output = outputIndex >= 0 ? path.resolve(process.argv[outputIndex + 1]) : path.join(require('node:os').tmpdir(), 'worker-smoke-result.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
