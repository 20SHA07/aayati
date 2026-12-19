import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../public/service-worker.js', import.meta.url), 'utf8');
const ORIGIN = 'https://hifz.test';
const shellName = 'hifz-offline-shell-v1';
const assetName = 'hifz-offline-assets-v1';
const quranName = 'hifz-offline-quran-v1';
const bootstrap = ['/offline-recitation/recognizer-worker.js', '/offline-recitation/NOTICE.md', '/offline-recitation/sample.wav', '/audio/recitation-capture.js', '/audio/pcm-resampler.js'];

function createCacheStorage() {
  const stores = new Map();
  let failWrites = false;
  let failOpen = false;
  const key = (request) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
  return {
    set failWrites(value) { failWrites = value; },
    set failOpen(value) { failOpen = value; },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
    async open(name) {
      if (failOpen) throw new DOMException('Unavailable', 'SecurityError');
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name);
      return {
        async put(request, response) { if (failWrites) throw new DOMException('Full', 'QuotaExceededError'); entries.set(key(request), response.clone()); },
        async match(request) { return entries.get(key(request))?.clone(); },
        async keys() { return [...entries.keys()].map((url) => new Request(url)); },
        async delete(request) { return entries.delete(key(request)); },
      };
    },
  };
}

function harness() {
  const listeners = new Map();
  const storage = createCacheStorage();
  const routes = new Map();
  const requested = [];
  const delayed = new Map();
  let offline = false;
  let unregistered = false;
  let claimed = false;
  const context = vm.createContext({
    URL, Request, Response, Set, Map, Promise, Error, TypeError, console,
    caches: storage,
    fetch: async (request) => {
      const url = new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;
      requested.push(url);
      if (offline || !routes.has(url)) throw new TypeError('Network unavailable');
      if (delayed.has(url)) await delayed.get(url);
      return routes.get(url).clone();
    },
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type, listener) => listeners.set(type, listener),
      clients: { async claim() { claimed = true; } },
      registration: { async unregister() { unregistered = true; return true; } },
    },
  });
  vm.runInContext(source, context, { filename: 'service-worker.js' });
  return {
    storage, requested,
    get claimed() { return claimed; },
    get unregistered() { return unregistered; },
    set offline(value) { offline = value; },
    route(path, body, init = {}) { routes.set(new URL(path, ORIGIN).href, new Response(body, init)); },
    delay(path) { const url = new URL(path, ORIGIN).href; let release; delayed.set(url, new Promise((resolve) => { release = resolve; })); return () => { delayed.delete(url); release(); }; },
    async lifecycle(type) { const pending = []; listeners.get(type)({ waitUntil: (promise) => pending.push(promise) }); await Promise.all(pending); },
    async fetch(path, { method = 'GET', navigate = false, headers = {} } = {}) {
      const request = new Request(new URL(path, ORIGIN), { method, headers });
      if (navigate) Object.defineProperty(request, 'mode', { value: 'navigate' });
      let response;
      listeners.get('fetch')({ request, respondWith: (promise) => { response = promise; } });
      return response ? await response : null;
    },
    async message(type, extra = {}, origin = ORIGIN) {
      const pending = [];
      let reply;
      listeners.get('message')({ data: { type, ...extra }, source: { id: 'app', url: `${origin}/` }, ports: [{ postMessage: (message) => { reply = message; } }], waitUntil: (promise) => pending.push(promise) });
      await Promise.all(pending);
      return reply;
    },
  };
}

function productionRoutes(app) {
  app.route('/quran-reference-v1.json', '{}', { headers: { 'Content-Type': 'application/json' } });
  app.route('/mushaf-manifest.json', '{}', { headers: { 'Content-Type': 'application/json' } });
  app.route('/', '<!doctype html><html><head><link rel="stylesheet" href="/_next/static/css/main.css"></head><body>Aayati<script src="/_next/static/chunks/entry.js"></script></body></html>', { headers: { 'Content-Type': 'text/html' } });
  app.route('/manifest.webmanifest', '{}', { headers: { 'Content-Type': 'application/manifest+json' } });
  app.route('/_next/static/chunks/entry.js', 'import { start } from "./reader.js"; start();');
  app.route('/_next/static/chunks/reader.js', 'export function start() {}');
  app.route('/_next/static/css/main.css', '@font-face{font-family:Quran;src:url("../media/arabic.woff2")}');
  app.route('/_next/static/media/arabic.woff2', 'font');
  for (const path of bootstrap) app.route(path, '// local audio bootstrap');
}

test('dev/HMR, API, cross-origin, RSC and non-GET requests bypass caches', async () => {
  const app = harness();
  for (const path of ['/@vite/client', '/@react-refresh', '/node_modules/.vite/deps/react.js', '/@fs/C:/project/file.js', '/api/session', '/_next/static/chunks/entry.js?t=15', '/?_rsc=1', 'https://external.test/script.js']) assert.equal(await app.fetch(path), null, path);
  assert.equal(await app.fetch('/quran/1.json', { method: 'POST' }), null);
  assert.equal(await app.fetch('/', { headers: { RSC: '1' } }), null);
  assert.equal(await app.fetch('/?_rsc=1', { navigate: true }), null);
  assert.deepEqual(await app.storage.keys(), []);
});

test('recognition model and runtime are never intercepted, while small bootstrap scripts are cached', async () => {
  const app = harness();
  for (const path of ['/offline-recitation/models/encoder.onnx', '/offline-recitation/runtime/sherpa-onnx-asr.js', '/offline-recitation/model-manifest.json']) assert.equal(await app.fetch(path), null);
  for (const path of bootstrap) { app.route(path, 'worker'); assert.equal(await (await app.fetch(path)).text(), 'worker'); }
  app.offline = true;
  for (const path of bootstrap) assert.equal(await (await app.fetch(path)).text(), 'worker');
  assert.deepEqual(await app.storage.keys(), [assetName]);
});

test('visited Quran page, chapter and page font remain available offline', async () => {
  const app = harness();
  for (const path of ['/quran-pages-v1/597.json', '/quran/95.json', '/quran-en/95.json', '/quran-fonts/v1/p597.woff2', '/quran-search-index-v1.json', '/quran-reference-v1.json']) {
    app.route(path, `saved ${path}`);
    await app.fetch(path);
  }
  app.offline = true;
  assert.equal(await (await app.fetch('/quran-pages-v1/597.json')).text(), 'saved /quran-pages-v1/597.json');
  assert.equal(await (await app.fetch('/quran-fonts/v1/p597.woff2')).text(), 'saved /quran-fonts/v1/p597.woff2');
  assert.equal(await (await app.fetch('/quran-search-index-v1.json')).text(), 'saved /quran-search-index-v1.json');
  assert.equal((await app.fetch('/quran-pages-v1/596.json')).status, 503);
  const { status } = await app.message('HIFZ_OFFLINE_STATUS');
  assert.equal(status.cachedPages, 1);
  assert.equal(status.cachedPageFonts, 1);
  assert.equal(status.quranTextReady, false);
  assert.equal(status.shellReady, false);
});

test('out-of-range Quran paths and Range requests bypass the worker', async () => {
  const app = harness();
  for (const path of ['/quran-pages-v1/0.json', '/quran-pages-v1/605.json', '/quran-en/115.json', '/quran-fonts/v1/p605.woff2', '/quran/1.json?draft=true']) assert.equal(await app.fetch(path), null);
  assert.equal(await app.fetch('/quran-fonts/v1/p1.woff2', { headers: { Range: 'bytes=0-10' } }), null);
});

test('prepare caches the production shell, transitive JS, CSS font and recognition bootstrap', async () => {
  const app = harness(); productionRoutes(app);
  const result = await app.message('HIFZ_OFFLINE_PREPARE');
  assert.equal(result.ok, true, result.error);
  assert.equal(result.status.shellReady, true);
  for (const path of ['/manifest.webmanifest', '/_next/static/chunks/reader.js', '/_next/static/media/arabic.woff2', ...bootstrap]) assert.ok(await (await app.storage.open(assetName)).match(path), path);
  app.offline = true;
  const response = await app.fetch('/', { navigate: true });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Aayati<script/);
  assert.equal((await app.fetch('/_next/static/chunks/reader.js')).status, 200);
});

test('missing favicon and stale observed requests do not prevent a complete first-visit shell', async () => {
  const app = harness(); productionRoutes(app);
  app.route('/favicon.ico', '<html>Not found</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
  app.route('/art/welcome.png', 'welcome illustration');
  const result = await app.message('HIFZ_OFFLINE_PREPARE', { resources: [`${ORIGIN}/favicon.ico`, `${ORIGIN}/_next/static/chunks/old.js`, `${ORIGIN}/art/welcome.png`] });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.status.shellReady, true);
  assert.equal(result.status.error, undefined);
  const assets = await app.storage.open(assetName);
  assert.equal(await assets.match('/favicon.ico'), undefined);
  assert.equal(await assets.match('/_next/static/chunks/old.js'), undefined);
  assert.ok(await assets.match('/art/welcome.png'));
  app.offline = true;
  assert.equal((await app.fetch('/', { navigate: true })).status, 200);
  for (const path of ['/_next/static/chunks/entry.js', '/_next/static/chunks/reader.js', ...bootstrap]) assert.equal((await app.fetch(path)).status, 200, path);
});

test('a missing mandatory dependency identifies the failed file and does not claim readiness', async () => {
  const app = harness(); productionRoutes(app);
  app.route('/_next/static/chunks/reader.js', '<html>Not found</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
  const result = await app.message('HIFZ_OFFLINE_PREPARE', { resources: [`${ORIGIN}/_next/static/chunks/reader.js`] });
  assert.equal(result.ok, false);
  assert.match(result.error, /Could not save reader\.js for offline use: server returned HTTP 404/);
  const { status } = await app.message('HIFZ_OFFLINE_STATUS');
  assert.equal(status.shellReady, false);
  assert.equal(status.error, result.error);
});

test('development HTML cannot be marked offline-ready', async () => {
  const app = harness();
  app.route('/', '<html><script type="module" src="/@vite/client"></script></html>');
  const result = await app.message('HIFZ_OFFLINE_PREPARE');
  assert.equal(result.ok, false);
  assert.match(result.error, /development preview/);
  assert.equal((await app.message('HIFZ_OFFLINE_STATUS')).status.shellReady, false);
});

test('initial preparation has a distinct pending state until the complete shell is saved', async () => {
  const app = harness(); productionRoutes(app);
  const release = app.delay('/_next/static/chunks/reader.js');
  const preparing = app.message('HIFZ_OFFLINE_PREPARE');
  const pending = (await app.message('HIFZ_OFFLINE_STATUS')).status;
  assert.equal(pending.shellReady, false);
  assert.equal(pending.shellPreparing, true);
  release();
  assert.equal((await preparing).status.shellReady, true);
  const finished = (await app.message('HIFZ_OFFLINE_STATUS')).status;
  assert.equal(finished.shellPreparing, false);
  assert.equal(finished.shellReady, true);
});

test('failed preparation remains visible in status and a successful retry clears it', async () => {
  const app = harness();
  await app.message('HIFZ_OFFLINE_PREPARE');
  const failed = (await app.message('HIFZ_OFFLINE_STATUS')).status;
  assert.equal(failed.shellPreparing, false);
  assert.equal(failed.shellReady, false);
  assert.match(failed.error, /Network unavailable/);
  productionRoutes(app);
  await app.message('HIFZ_OFFLINE_PREPARE');
  const ready = (await app.message('HIFZ_OFFLINE_STATUS')).status;
  assert.equal(ready.shellReady, true);
  assert.equal(ready.error, undefined);
});

test('a shell update failure preserves the previous complete document', async () => {
  const app = harness(); productionRoutes(app);
  await app.message('HIFZ_OFFLINE_PREPARE');
  app.route('/', '<html><body>New<script src="/_next/static/chunks/missing.js"></script></body></html>');
  assert.equal((await app.message('HIFZ_OFFLINE_PREPARE')).ok, false);
  app.offline = true;
  assert.match(await (await app.fetch('/', { navigate: true })).text(), /Aayati<script/);
});

test('uncached offline navigation gets a truthful minimal fallback', async () => {
  const app = harness(); app.offline = true;
  const response = await app.fetch('/', { navigate: true });
  assert.equal(response.status, 503);
  assert.match(await response.text(), /saved copy of Aayati is not available/);
  assert.match(response.headers.get('content-type'), /text\/html/);
});

test('navigation uses the network first but does not replace a complete cache early', async () => {
  const app = harness(); productionRoutes(app); await app.message('HIFZ_OFFLINE_PREPARE');
  app.route('/', '<html>New online document</html>');
  assert.match(await (await app.fetch('/', { navigate: true })).text(), /New online/);
  app.offline = true;
  assert.match(await (await app.fetch('/', { navigate: true })).text(), /Aayati<script/);
});

test('404 and partial responses are not cached', async () => {
  const app = harness();
  app.route('/quran/1.json', 'not found', { status: 404 });
  app.route('/quran-fonts/v1/p1.woff2', 'partial', { status: 206 });
  await app.fetch('/quran/1.json'); await app.fetch('/quran-fonts/v1/p1.woff2');
  assert.equal((await (await app.storage.open(quranName)).keys()).length, 0);
});

test('cache quota failure never blocks the online response or claims shell readiness', async () => {
  const app = harness(); productionRoutes(app); app.storage.failWrites = true;
  app.route('/quran/1.json', 'online data');
  assert.equal(await (await app.fetch('/quran/1.json')).text(), 'online data');
  assert.equal((await app.message('HIFZ_OFFLINE_PREPARE')).ok, false);
  assert.equal((await app.message('HIFZ_OFFLINE_STATUS')).status.shellReady, false);
});

test('unavailable browser storage does not prevent online reading', async () => {
  const app = harness(); app.storage.failOpen = true;
  app.route('/quran/1.json', 'online Quran');
  assert.equal(await (await app.fetch('/quran/1.json')).text(), 'online Quran');
  app.offline = true;
  assert.equal((await app.fetch('/', { navigate: true })).status, 503);
});

test('activation retires only this app’s old caches and preserves model storage', async () => {
  const app = harness();
  for (const name of ['hifz-offline-shell-v0', 'hifz-offline-assets-v0', 'hifz-offline-quran-v0', 'hifz-offline-recitation-model-v1', 'another-app', quranName]) await app.storage.open(name);
  await app.lifecycle('install'); await app.lifecycle('activate');
  assert.equal(app.claimed, true);
  assert.deepEqual((await app.storage.keys()).sort(), ['hifz-offline-recitation-model-v1', 'another-app', quranName, shellName].sort());
});

test('development disable removes only owned caches and unregisters the worker', async () => {
  const app = harness();
  for (const name of [shellName, assetName, quranName, 'hifz-offline-recitation-model-v1']) await app.storage.open(name);
  await app.message('HIFZ_OFFLINE_DISABLE');
  assert.equal(app.unregistered, true);
  assert.deepEqual(await app.storage.keys(), ['hifz-offline-recitation-model-v1']);
  assert.equal(await app.fetch('/', { navigate: true }), null);
});

test('cross-origin messages cannot prepare or clear caches', async () => {
  const app = harness();
  await app.storage.open(quranName);
  assert.equal(await app.message('HIFZ_OFFLINE_DISABLE', {}, 'https://other.test'), undefined);
  assert.deepEqual(await app.storage.keys(), [quranName]);
});

test('text readiness requires every page and both chapter sets, without any page fonts', async () => {
  const app = harness();
  const cache = await app.storage.open(quranName);
  const urls = ['/quran-pages-v1/manifest.json', '/quran-reference-v1.json', ...Array.from({ length: 604 }, (_, i) => `/quran-pages-v1/${i + 1}.json`), ...Array.from({ length: 114 }, (_, i) => [`/quran/${i + 1}.json`, `/quran-en/${i + 1}.json`]).flat()];
  for (const path of urls.slice(0, -1)) await cache.put(path, new Response('{}'));
  assert.equal((await app.message('HIFZ_OFFLINE_STATUS')).status.quranTextReady, false);
  await cache.put(urls.at(-1), new Response('{}'));
  const { status } = await app.message('HIFZ_OFFLINE_STATUS');
  assert.equal(status.quranTextReady, true);
  assert.equal(status.cachedPages, 604);
  assert.equal(status.cachedPageFonts, 0);
  assert.equal(status.quranReadingReady, false);
  let bytes = 0;
  for (const path of urls) bytes += (await stat(fileURLToPath(new URL(`../public${path}`, import.meta.url)))).size;
  assert.equal(urls.length, 834);
  assert.ok(bytes < 19_000_000, `Text pack unexpectedly large: ${bytes}`);
  const component = await readFile(new URL('../app/offline-support.tsx', import.meta.url), 'utf8');
  assert.ok(component.includes(`const QURAN_CACHE = '${quranName}'`), 'Client download cache must match the worker cache version');
});

test('the full reading pack requires all604 valid font files and totals about59 MB', async () => {
  const app = harness();
  const cache = await app.storage.open(quranName);
  const text = ['/quran-pages-v1/manifest.json', '/quran-reference-v1.json', ...Array.from({ length: 604 }, (_, i) => `/quran-pages-v1/${i + 1}.json`), ...Array.from({ length: 114 }, (_, i) => [`/quran/${i + 1}.json`, `/quran-en/${i + 1}.json`]).flat()];
  let bytes = 0;
  for (const path of text) { await cache.put(path, new Response('{}')); bytes += (await stat(new URL(`../public${path}`, import.meta.url))).size; }
  for (let page = 1; page <= 604; page += 1) {
    const path = `/quran-fonts/v1/p${page}.woff2`;
    const font = await readFile(new URL(`../public${path}`, import.meta.url));
    assert.equal(font.toString('ascii', 0, 4), 'wOF2', path);
    assert.equal(font.readUInt32BE(8), font.byteLength, `${path} is truncated`);
    bytes += font.byteLength;
    if (page === 604) {
      const incomplete = (await app.message('HIFZ_OFFLINE_STATUS')).status;
      assert.equal(incomplete.cachedPageFonts, 603);
      assert.equal(incomplete.quranReadingReady, false);
    }
    await cache.put(path, new Response(font));
  }
  const complete = (await app.message('HIFZ_OFFLINE_STATUS')).status;
  assert.equal(complete.quranReadingReady, true);
  assert.equal(complete.cachedPageFonts, 604);
  // quran-ttx rebuild shrunk the page fonts ~13%; pack is ~59 MB today.
  assert.ok(bytes > 55_000_000 && bytes < 62_000_000, `Reading pack size: ${bytes}`);
});

async function clientHarness() {
  const app = harness();
  const fetched = [];
  const source = await readFile(new URL('../app/offline-support.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } });
  const clientModule = { exports: {} };
  const worker = { scriptURL: `${ORIGIN}/service-worker.js`, postMessage: (message, ports) => { void app.message(message.type, message).then((reply) => ports[0].postMessage(reply)); } };
  const registration = { active: worker, async update() {} };
  class LocalMessageChannel {
    constructor() {
      this.port1 = { onmessage: null, close() {} };
      this.port2 = { postMessage: (data) => this.port1.onmessage?.({ data }) };
    }
  }
  vm.runInNewContext(outputText, {
    exports: clientModule.exports, module: clientModule,
    require: (name) => { assert.equal(name, 'react'); return { useEffect() {} }; },
    process: { env: { NODE_ENV: 'production' } },
    window: { isSecureContext: true, caches: app.storage, setTimeout, clearTimeout, dispatchEvent() {} },
    navigator: { onLine: false, serviceWorker: { async getRegistration() { return registration; } } },
    MessageChannel: LocalMessageChannel, CustomEvent, DOMException, URL, DataView, console,
    fetch: async (path, { signal } = {}) => {
      signal?.throwIfAborted();
      fetched.push(path);
      const body = await readFile(new URL(`../public${path}`, import.meta.url));
      signal?.throwIfAborted();
      return new Response(body, { headers: { 'Content-Type': path.endsWith('.json') ? 'application/json' : 'font/woff2' } });
    },
  }, { filename: 'offline-support.cjs' });
  return { api: clientModule.exports, app, fetched };
}

test('the client defaults to text-only, validates cached fonts, and explicitly upgrades to the full reading pack', async () => {
  const { api, app, fetched } = await clientHarness();
  const text = await api.downloadQuranText();
  assert.equal(text.quranTextReady, true);
  assert.equal(text.quranReadingReady, false);
  assert.equal(fetched.length, 835);
  assert.ok(fetched.every((path) => path.endsWith('.json')));
  await (await app.storage.open(quranName)).put('/quran-fonts/v1/p1.woff2', new Response('truncated'));
  const full = await api.downloadQuranText({ includeFonts: true });
  assert.equal(full.quranReadingReady, true);
  assert.equal(fetched.length, 1439);
  assert.equal(full.cachedPageFonts, 604);
  await app.storage.open('hifz-offline-recitation-model-v1');
  const removed = await api.removeOfflineQuranDownload();
  assert.equal(removed.quranReadingReady, false);
  assert.equal(removed.cachedPages, 0);
  assert.ok((await app.storage.keys()).includes('hifz-offline-recitation-model-v1'));
});

test('cancelling the client download retains partial files and a retry resumes successfully', async () => {
  const { api, app, fetched } = await clientHarness();
  const controller = new AbortController();
  await assert.rejects(api.downloadQuranText({ signal: controller.signal, onProgress: ({ completed }) => { if (completed >= 4) controller.abort(); } }), { name: 'AbortError' });
  const kept = (await (await app.storage.open(quranName)).keys()).length;
  assert.ok(kept >= 4 && kept < 835, `Unexpected saved-file count after cancellation: ${kept}`);
  const earlier = fetched.length;
  const result = await api.downloadQuranText();
  assert.equal(result.quranTextReady, true);
  assert.equal(fetched.length - earlier, 835 - kept);
});
