/* eslint-disable @typescript-eslint/no-require-imports -- Executes the shipped classic worker in a Node VM. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, createHash } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '../public/offline-recitation/recognizer-worker.js'), 'utf8');
const base = 'https://voice-cache.test/offline-recitation/';
const manifestUrl = base + 'model-manifest.json';
const prefix = 'hifz-offline-recitation-';
const sha = value => createHash('sha256').update(value).digest('hex');
function fixturePack(version, suffix = '', withVocabulary = false) {
  const paths = ['models/encoder.onnx', 'models/decoder.onnx', 'models/joiner.onnx', 'models/tokens.txt', 'runtime/sherpa-onnx-asr.js', 'runtime/sherpa-onnx-wasm-main-asr.js', 'runtime/sherpa-onnx-wasm-main-asr.wasm'];
  if (withVocabulary) paths.push('models/bpe.vocab');
  const data = new Map(paths.map(name => [base + name, Buffer.from(name + suffix)]));
  return { manifest: { packVersion: version, files: paths.map(name => ({ path: name, size: data.get(base + name).length, sha256: sha(data.get(base + name)) })) }, data };
}
function memoryStorage() {
  const entries = new Map(), removed = [];
  let rejectPut = () => false;
  return { entries, removed, setRejectPut(fn) { rejectPut = fn; },
    async keys() { return [...entries.keys()]; },
    async delete(name) { removed.push(name); return entries.delete(name); },
    async open(name) {
      if (!entries.has(name)) entries.set(name, new Map());
      const values = entries.get(name);
      return { match: async url => values.has(url) ? new Response(values.get(url)) : undefined,
        put: async (url, response) => { if (rejectPut(name, url)) throw new Error('QuotaExceededError'); values.set(url, new Uint8Array(await response.arrayBuffer())); },
        delete: async url => values.delete(url) };
    },
  };
}
async function seed(storage, pack) {
  await (await storage.open(prefix + 'bootstrap')).put(manifestUrl, new Response(JSON.stringify(pack.manifest)));
  const cache = await storage.open(prefix + pack.manifest.packVersion);
  for (const [url, data] of pack.data) await cache.put(url, new Response(data));
}
async function savedVersion(storage) {
  const response = await (await storage.open(prefix + 'bootstrap')).match(manifestUrl);
  return response ? (await response.json()).packVersion : null;
}
function worker(storage, fetcher, { failInit = false, locks = false, hotwords = true } = {}) {
  const messages = [], requests = [], lockNames = [], configs = [];
  const sandbox = { URL, Response, Uint8Array, Float32Array, AbortController, DOMException, crypto: webcrypto, console, performance, setTimeout, clearTimeout,
    location: { href: base + 'recognizer-worker.js' }, caches: storage,
    postMessage: message => messages.push(message), close() {},
    fetch: async (url, options) => { requests.push(url); return fetcher(url, options); },
    fakeRuntime: { FS_unlink() {}, FS_createDataFile() {}, ...(hotwords ? { _SherpaOnnxCreateOfflineStreamWithHotwords() {} } : {}) },
    OfflineRecognizer: class { constructor(config) { configs.push(config); if (config.modelConfig.bpeVocab && !sandbox.hasVocabulary) throw new Error('Missing BPE vocabulary'); if (failInit) throw new Error('Initialization failed'); this.handle = 1; } free() {} },
    ...(locks ? { navigator: { locks: { request: async (name, callback) => { lockNames.push(name); return callback(); } } } } : {}),
  };
  sandbox.hasVocabulary = false;
  sandbox.fakeRuntime.FS_createDataFile = (_root, name) => { if (name === 'bpe.vocab') sandbox.hasVocabulary = true; };
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(source + '\nruntime = fakeRuntime;', context);
  return { context, sandbox, messages, requests, lockNames, configs, load: () => context.onmessage({ data: { type: 'load' } }) };
}
const network = pack => async url => url === manifestUrl ? new Response(JSON.stringify(pack.manifest)) : pack.data.has(url) ? new Response(pack.data.get(url)) : new Response('', { status: 404 });

test('invalid cached size, hash, status and body streams are evicted and repaired once from the network', async () => {
  const bytes = Buffer.from('verified bytes');
  const file = { path: 'models/tokens.txt', size: bytes.length, sha256: sha(bytes) };
  const cases = [() => new Response(Buffer.concat([bytes, Buffer.from('x')])), () => new Response(bytes.subarray(1)),
    () => new Response(Buffer.alloc(bytes.length)), () => new Response(bytes, { status: 206 }),
    () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1])); controller.error(new Error('broken cache stream')); } }))];
  for (const response of cases) {
    const f = worker(memoryStorage(), async () => new Response(bytes));
    let deleted = 0, saved = 0, loaded = 0;
    Object.assign(f.sandbox, { file, signal: new AbortController().signal,
      cache: { match: async () => response(), delete: async () => { deleted++; }, put: async (_url, value) => { assert.deepEqual(Buffer.from(await value.arrayBuffer()), bytes); saved++; } },
      progress: amount => { loaded += amount; assert.ok(loaded >= 0 && loaded <= file.size); } });
    const result = await vm.runInContext('readAsset(file, cache, progress, signal)', f.context);
    assert.deepEqual(Buffer.from(result), bytes); assert.equal(deleted, 1); assert.equal(saved, 1); assert.equal(f.requests.length, 1); assert.equal(loaded, bytes.length);
  }
});

test('corrupt network responses do not loop or become cached, and cancellation does not delete a good cache', async () => {
  const bytes = Buffer.from('verified bytes');
  const f = worker(memoryStorage(), async () => new Response('bad'));
  let deletions = 0, puts = 0;
  const abort = new AbortController();
  Object.assign(f.sandbox, { file: { path: 'models/tokens.txt', size: bytes.length, sha256: sha(bytes) }, signal: abort.signal,
    cache: { match: async () => new Response('bad'), delete: async () => { deletions++; }, put: async () => { puts++; } } });
  await assert.rejects(vm.runInContext('readAsset(file, cache, () => {}, signal)', f.context), /interrupted/);
  // A corrupt network response is retried at most twice — three requests
  // total, never a loop — and the bad bytes are never written to cache.
  assert.equal(deletions, 1); assert.equal(f.requests.length, 3); assert.equal(puts, 0);
  abort.abort();
  await assert.rejects(vm.runInContext('readAsset(file, cache, () => {}, signal)', f.context), { name: 'AbortError' });
  assert.equal(deletions, 1); assert.equal(f.requests.length, 3);
});

test('failed upgrade falls back to complete old pack and a fresh offline worker still loads it', async () => {
  const storage = memoryStorage(), old = fixturePack('old'), next = fixturePack('next', 'new');
  await seed(storage, old);
  const f = worker(storage, async url => {
    if (url === manifestUrl) return new Response(JSON.stringify(next.manifest));
    throw new Error('Network unavailable');
  }, { locks: true });
  await f.load();
  assert.ok(f.messages.some(m => m.type === 'ready'));
  assert.ok(f.messages.some(m => m.type === 'cache-warning' && /saved voice pack/.test(m.message)));
  assert.equal(await savedVersion(storage), 'old');
  assert.equal(storage.removed.length, 0, 'Fallback preserves partially downloaded update files');
  const offline = worker(storage, async () => { throw new Error('Offline'); });
  await offline.load(); assert.ok(offline.messages.some(m => m.type === 'ready'));
  assert.deepEqual(offline.requests, [manifestUrl]);
});

test('manifest promotion waits for model initialization; initialization failure preserves old bootstrap', async () => {
  const storage = memoryStorage(), old = fixturePack('old'), next = fixturePack('next', 'new');
  await seed(storage, old);
  const f = worker(storage, network(next), { failInit: true, locks: true });
  await f.load();
  assert.ok(f.messages.some(m => m.type === 'error' && /Initialization/.test(m.message)));
  assert.equal(await savedVersion(storage), 'old'); assert.deepEqual(storage.removed, []);
});

test('asset or bootstrap quota failures keep the previous offline entry and still allow this session', async () => {
  for (const failure of ['asset', 'bootstrap']) {
    const storage = memoryStorage(), old = fixturePack('old'), next = fixturePack('next', 'new');
    await seed(storage, old);
    storage.setRejectPut(name => failure === 'asset' ? name === prefix + 'next' : name === prefix + 'bootstrap');
    const f = worker(storage, network(next), { locks: true }); await f.load();
    assert.ok(f.messages.some(m => m.type === 'ready')); assert.ok(f.messages.some(m => m.type === 'cache-warning'));
    assert.equal(await savedVersion(storage), 'old'); assert.deepEqual(storage.removed, []);
  }
});

test('successful locked promotion retires only old voice caches; lockless browsers preserve them', async () => {
  for (const locks of [true, false]) {
    const storage = memoryStorage(), old = fixturePack('old'), next = fixturePack('next', 'new');
    await seed(storage, old); await storage.open('hifz-offline-quran-v1'); await storage.open('unrelated');
    const f = worker(storage, network(next), { locks }); await f.load();
    assert.ok(f.messages.some(m => m.type === 'ready')); assert.equal(await savedVersion(storage), 'next');
    assert.equal(storage.entries.has(prefix + 'old'), !locks);
    assert.ok(storage.entries.has(prefix + 'next')); assert.ok(storage.entries.has(prefix + 'bootstrap'));
    assert.ok(storage.entries.has('hifz-offline-quran-v1')); assert.ok(storage.entries.has('unrelated'));
    if (locks) assert.deepEqual(f.lockNames, ['hifz-voice-pack']);
  }
});

test('changed model bytes cannot overwrite a previous pack under the same version', async () => {
  const storage = memoryStorage(), old = fixturePack('same'), next = fixturePack('same', 'changed');
  await seed(storage, old);
  const f = worker(storage, network(next)); await f.load();
  assert.ok(f.messages.some(m => m.type === 'ready')); assert.deepEqual(f.requests, [manifestUrl]);
  const saved = await (await storage.open(prefix + 'same')).match(base + 'models/encoder.onnx');
  assert.deepEqual(Buffer.from(await saved.arrayBuffer()), old.data.get(base + 'models/encoder.onnx'));
});

test('malformed fetched manifests fall back without replacing the working bootstrap', async () => {
  const storage = memoryStorage(), old = fixturePack('old'); await seed(storage, old);
  const f = worker(storage, async () => new Response('{invalid JSON')); await f.load();
  assert.ok(f.messages.some(m => m.type === 'ready')); assert.equal(await savedVersion(storage), 'old');
});

test('published recognition tuning matches actual worker constants', () => {
  const f = worker(memoryStorage(), async () => { throw new Error('unused'); });
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/offline-recitation/model-manifest.json'), 'utf8'));
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(TUNING)', f.context)), manifest.recognitionTuning);
});


test('legacy saved packs load offline without BPE settings and ignore unsupported word bias', async () => {
  const storage = memoryStorage(); await seed(storage, fixturePack('legacy'));
  const f = worker(storage, async () => { throw new Error('Offline'); }); await f.load();
  assert.ok(f.messages.some(m => m.type === 'ready'));
  assert.equal(f.configs[0].decodingMethod, 'greedy_search');
  assert.equal(f.configs[0].modelConfig.bpeVocab, undefined);
  f.sandbox.plainStream = {};
  vm.runInContext("recognizer.createStream = () => plainStream; biasText = 'الله';", f.context);
  assert.equal(vm.runInContext('newStream()', f.context), f.sandbox.plainStream);
});

test('a separately versioned update enables BPE only with both vocabulary and runtime support', async () => {
  for (const hotwords of [true, false]) {
    const storage = memoryStorage(); await seed(storage, fixturePack('legacy'));
    const next = fixturePack('updated', 'new', true); next.manifest.recognitionDecoder = 'contextual-beam-v1';
    const f = worker(storage, network(next), { hotwords }); await f.load();
    assert.ok(f.messages.some(m => m.type === 'ready'));
    assert.equal(await savedVersion(storage), 'updated');
    assert.equal(f.configs[0].decodingMethod, hotwords ? 'modified_beam_search' : 'greedy_search');
    assert.equal(f.configs[0].modelConfig.bpeVocab, hotwords ? '/bpe.vocab' : undefined);
  }
});

test('a versioned runtime update reuses verified unchanged assets without downloading models again', async () => {
  const storage = memoryStorage(), old = fixturePack('old'), next = fixturePack('next');
  await seed(storage, old);
  const f = worker(storage, async url => {
    if (url === manifestUrl) return new Response(JSON.stringify(next.manifest));
    throw new Error('Assets are offline');
  });
  await f.load();
  assert.ok(f.messages.some(message => message.type === 'ready' && message.saved));
  assert.equal(await savedVersion(storage), 'next');
  assert.deepEqual(f.requests, [manifestUrl]);
  for (const [url, bytes] of next.data) {
    const cached = await (await storage.open(prefix + 'next')).match(url);
    assert.deepEqual(Buffer.from(await cached.arrayBuffer()), bytes);
  }
});

test('corrupt previous assets are repaired in the new cache and failed reuse persistence keeps the old bootstrap', async () => {
  const old = fixturePack('old'), next = fixturePack('next');
  const storage = memoryStorage(); await seed(storage, old);
  await (await storage.open(prefix + 'old')).put(base + 'models/encoder.onnx', new Response('bad'));
  const f = worker(storage, network(next)); await f.load();
  assert.deepEqual(f.requests, [manifestUrl, base + 'models/encoder.onnx']);
  assert.ok(f.messages.some(message => message.type === 'ready'));
  const quotaStorage = memoryStorage(); await seed(quotaStorage, old);
  quotaStorage.setRejectPut(name => name === prefix + 'next');
  const quota = worker(quotaStorage, network(next)); await quota.load();
  assert.ok(quota.messages.some(message => message.type === 'ready' && !message.saved));
  assert.equal(await savedVersion(quotaStorage), 'old');
});

test('hybrid decoding is enabled only by a compatible pack and runtime capability', async () => {
  for (const hotwords of [true, false]) {
    const next = fixturePack('hybrid', '', true); next.manifest.recognitionDecoder = 'greedy-with-context-verification-v1';
    const f = worker(memoryStorage(), network(next), { hotwords }); await f.load();
    assert.ok(f.messages.some(message => message.type === 'ready'));
    assert.equal(f.configs[0].decodingMethod, hotwords ? 'greedy_search_with_hotwords' : 'greedy_search');
  }
});

test('the default decoder stays unbiased even when a pack contains BPE and hotword support', async () => {
  const pack = fixturePack('default', '', true);
  const f = worker(memoryStorage(), network(pack)); await f.load();
  assert.equal(f.configs[0].decodingMethod, 'greedy_search');
  assert.equal(f.configs[0].modelConfig.bpeVocab, undefined);
});

test('the word-by-word engine loads alone, without a second copy of the model', async () => {
  const storage = memoryStorage(), pack = fixturePack('one');
  const f = worker(storage, network(pack), { locks: true });
  vm.runInContext('ensureFollowEngine = async () => { followEngine = { begin() {}, accept() {}, cancel() {}, expect() {}, async finish() {} }; return followEngine; };', f.context);
  await f.context.onmessage({ data: { type: 'load', engine: 'follow' } });
  assert.ok(f.messages.some(m => m.type === 'ready' && m.saved)); assert.equal(await savedVersion(storage), 'one');
  assert.equal(f.configs.length, 0, 'the standard recognizer was not built');
  await f.context.onmessage({ data: { type: 'start', sessionId: 's', engine: 'follow' } });
  await f.context.onmessage({ data: { type: 'audio', sessionId: 's', sequence: 1, sampleRate: 16000, samples: new Float32Array(160) } });
  assert.ok(f.messages.some(m => m.type === 'consumed' && m.sequence === 1));
  await f.context.onmessage({ data: { type: 'stop', sessionId: 's' } });
  assert.ok(f.messages.some(m => m.type === 'stopped')); assert.ok(!f.messages.some(m => m.type === 'error'));
});

test('when the word-by-word engine cannot start, the standard one is loaded from clean model bytes', async () => {
  const storage = memoryStorage(), pack = fixturePack('one');
  const f = worker(storage, network(pack), { locks: true });
  const given = [];
  f.sandbox.fakeRuntime.FS_createDataFile = (_root, name, data) => { given.push([name, Buffer.from(data).toString()]); };
  f.sandbox.console = { warn() {} };
  vm.runInContext('ensureFollowEngine = async () => { followAssets.encoder.fill(0); throw new Error("no memory"); };', f.context);
  await f.context.onmessage({ data: { type: 'load', engine: 'follow' } });
  assert.ok(f.messages.some(m => m.type === 'ready')); assert.equal(f.configs.length, 1);
  assert.deepEqual(given.find(([name]) => name === 'encoder.onnx'), ['encoder.onnx', 'models/encoder.onnx']);
});
