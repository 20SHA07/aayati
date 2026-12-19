/* Bump this version when the Quran data format or shell caching rules change. */
const VERSION = 'v1';
const CACHE_PREFIX = 'hifz-offline-';
const SHELL_CACHE = `${CACHE_PREFIX}shell-${VERSION}`;
const ASSET_CACHE = `${CACHE_PREFIX}assets-${VERSION}`;
const QURAN_CACHE = `${CACHE_PREFIX}quran-${VERSION}`;
const CURRENT_CACHES = new Set([SHELL_CACHE, ASSET_CACHE, QURAN_CACHE]);
const ORIGIN = self.location.origin;
const SHELL_URL = `${ORIGIN}/`;
const MAX_ASSETS = 180;
const RECOGNITION_BOOTSTRAP = ['/offline-recitation/recognizer-worker.js', '/offline-recitation/NOTICE.md', '/offline-recitation/sample.wav', '/audio/recitation-capture.js', '/audio/pcm-resampler.js'];
let disabled = false;
let preparing = null;
let preparationError = null;
const resourceFailures = new Map();

function resourceKind(value) {
  let url;
  try { url = new URL(typeof value === 'string' ? value : value.url, ORIGIN); } catch { return null; }
  if (url.origin !== ORIGIN) return null;
  if (RECOGNITION_BOOTSTRAP.includes(url.pathname) && !url.search) return 'asset';
  if (url.pathname.startsWith('/offline-recitation/')) return null;
  if (/\/(?:@vite|@id|@fs|@react-refresh|__vite|node_modules)(?:\/|$)/.test(url.pathname)) return null;
  if (url.searchParams.has('_rsc') || url.searchParams.has('t') || url.searchParams.has('import')) return null;
  const page = url.pathname.match(/^\/quran-pages-[\w-]+\/(\d+)\.json$/);
  if (page) return !url.search && +page[1] >= 1 && +page[1] <= 604 ? 'quran' : null;
  const chapter = url.pathname.match(/^\/quran(?:-en)?\/(\d+)\.json$/);
  if (chapter) return !url.search && +chapter[1] >= 1 && +chapter[1] <= 114 ? 'quran' : null;
  const font = url.pathname.match(/^\/quran-fonts\/([\w-]+)\/p?(\d+|[\w-]+)\.(?:woff2?|ttf|otf)$/);
  if (font) {
    if (url.search) return null;
    if (font[1] === 'v1' && (+font[2] < 1 || +font[2] > 604)) return null;
    return 'quran';
  }
  if ((url.pathname === '/mushaf-manifest.json' || /^\/quran-pages-[\w-]+\/manifest\.json$/.test(url.pathname)) && !url.search) return 'quran';
  if (['/quran-search-index-v1.json', '/quran-reference-v1.json'].includes(url.pathname) && !url.search) return 'quran';
  if (/^\/(?:_next\/static|assets)\/.+\.(?:m?js|css|woff2?|ttf|otf|png|jpe?g|webp|svg|ico)$/.test(url.pathname)) return 'asset';
  if (/^\/art\/[^/]+\.(?:png|jpe?g|webp|svg)$/.test(url.pathname)) return 'asset';
  if (/^\/(?:bismillah\.svg|favicon\.ico|manifest\.webmanifest|(?:icon|apple-icon)(?:-\d+)?\.png)$/.test(url.pathname)) return 'asset';
  return null;
}

function usable(response) {
  return response.ok && response.status !== 206 && response.type !== 'opaque' && !response.redirected && !response.headers.get('content-type')?.includes('text/html');
}

function mutableAsset(url) { return resourceKind(url) === 'asset' && !/^\/(?:_next\/static|assets)\//.test(new URL(url, ORIGIN).pathname); }

function failedResource(request, reason, response) {
  const url = typeof request === 'string' ? request : request.url;
  resourceFailures.set(url, reason);
  if (resourceFailures.size > 32) resourceFailures.delete(resourceFailures.keys().next().value);
  console.warn('[Aayati offline] Could not cache resource', { url, reason, status: response?.status, contentType: response?.headers.get('content-type') });
  return false;
}

async function storeResource(request, response, kind) {
  if (!usable(response)) {
    const reason = !response.ok ? `server returned HTTP ${response.status}` : response.status === 206 ? 'only part of the file was returned' : response.type === 'opaque' ? 'the browser could not read this response' : response.redirected ? 'the file request was redirected' : 'the server returned a web page instead of this file';
    return failedResource(request, reason, response);
  }
  try {
    const cache = await caches.open(kind === 'quran' ? QURAN_CACHE : ASSET_CACHE);
    await cache.put(request, response.clone());
    if (kind !== 'quran') {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map((key) => cache.delete(key)));
    }
    resourceFailures.delete(typeof request === 'string' ? request : request.url);
    return true;
  } catch (error) {
    const reason = error?.name === 'QuotaExceededError' ? 'offline storage is full' : error instanceof Error ? `${error.name}: ${error.message}` : 'the browser rejected the cache write';
    return failedResource(request, reason, response);
  }
}

async function cachedResource(request, kind) {
  let cached;
  try { cached = await (await caches.open(kind === 'quran' ? QURAN_CACHE : ASSET_CACHE)).match(request); }
  catch { return fetch(request); }
  if (kind === 'asset' && mutableAsset(request.url)) {
    try { const response = await fetch(request); if (response.status >= 500 && cached) return cached; await storeResource(request, response, kind); return response; }
    catch (error) { if (cached) return cached; throw error; }
  }
  if (cached) return cached;
  const response = await fetch(request);
  await storeResource(request, response, kind);
  return response;
}

function isProductionHTML(html) {
  return /<html[\s>]/i.test(html) && !/\/@vite\/client|\/@react-refresh|\/node_modules\/\.vite\//.test(html);
}

function dependencyURLs(text, base, isCSS = false) {
  const found = new Set();
  const pattern = isCSS
    ? /url\(\s*["']?([^\s"')]+)["']?\s*\)/g
    : /["'`]((?:\.{1,2}\/|\/?_next\/static\/|\/?assets\/)[^\s"'`<>]+\.(?:m?js|css|woff2?)(?:\?[^\s"'`<>]*)?)["'`]/g;
  for (const match of text.matchAll(pattern)) {
    const path = /^(?:_next\/static|assets)\//.test(match[1]) ? `/${match[1]}` : match[1];
    try { const url = new URL(path, base); if (resourceKind(url.href) === 'asset') found.add(url.href); } catch { /* Ignore non-URL CSS values. */ }
  }
  return [...found];
}

async function prepareShell(initialResources) {
  const response = await fetch(SHELL_URL, { cache: 'reload', credentials: 'same-origin' });
  if (!response.ok || response.redirected || response.type === 'opaque') throw new Error('The app could not be saved for offline use.');
  const html = await response.clone().text();
  if (!isProductionHTML(html)) throw new Error('Offline app loading is available in the production build, not the development preview.');
  const resources = new Set([`${ORIGIN}/manifest.webmanifest`, `${ORIGIN}/mushaf-manifest.json`, `${ORIGIN}/quran-reference-v1.json`, ...RECOGNITION_BOOTSTRAP.map((path) => `${ORIGIN}${path}`)]);
  for (const match of html.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)) {
    try { const url = new URL(match[1].replaceAll('&amp;', '&'), SHELL_URL); if (resourceKind(url.href)) resources.add(url.href); } catch { /* Ignore malformed attributes. */ }
  }
  const saved = new Set();
  let hasScript = false;
  async function warm(queue, mandatory) {
    for (let index = 0; index < queue.length; index += 1) {
      if (saved.size + queue.length - index > 384) { if (mandatory) throw new Error('The offline shell contains more files than expected.'); break; }
      const url = queue[index];
      if (saved.has(url)) continue;
      saved.add(url);
      try {
        const kind = resourceKind(url);
        const cache = await caches.open(kind === 'quran' ? QURAN_CACHE : ASSET_CACHE);
        let resource = mutableAsset(url) ? undefined : await cache.match(url);
        if (!resource) {
          resource = await fetch(url, { credentials: 'same-origin' });
          if (!await storeResource(url, resource, kind)) throw new Error(resourceFailures.get(url) || 'the file could not be saved');
        }
        const path = new URL(url).pathname;
        if (kind === 'asset' && /\.(?:m?js|css)$/.test(path)) {
          if (mandatory && /\.m?js$/.test(path)) hasScript = true;
          const dependencies = dependencyURLs(await resource.clone().text(), url, path.endsWith('.css'));
          for (const dependency of dependencies) if (!resources.has(dependency)) { resources.add(dependency); queue.push(dependency); }
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'the browser could not save this file';
        if (mandatory) throw new Error(`Could not save ${new URL(url).pathname.split('/').pop()} for offline use: ${reason}.`);
        console.warn('[Aayati offline] Skipped an optional observed resource', { url, reason });
      }
    }
  }
  // Only the current document, its dependencies and audio bootstrap can prevent readiness.
  // Resource timing can also contain browser-generated404s (for example a missing favicon),
  // stale chunks, or failed requests; those are useful to save only when they are available.
  await warm([...resources], true);
  if (!hasScript) throw new Error('The production app scripts were not found.');
  if (disabled) throw new Error('Offline app caching is disabled in the development preview.');
  // Commit the document after its scripts/styles are cached, keeping a working shell if preparation fails.
  try { await (await caches.open(SHELL_CACHE)).put(SHELL_URL, response); }
  catch (error) { const reason = error instanceof Error ? error.message : 'browser storage is unavailable'; console.warn('[Aayati offline] Could not save app page', reason); throw new Error(`Could not save the app page for offline use: ${reason}.`); }
  const observed = [];
  for (const value of initialResources.slice(0, 200)) {
    if (typeof value === 'string' && resourceKind(value)) {
      const url = new URL(value, ORIGIN).href;
      if (!resources.has(url)) { resources.add(url); observed.push(url); }
    }
  }
  await warm(observed, false);
  return offlineStatus();
}

async function offlineStatus(mushaf) {
  const shell = await caches.open(SHELL_CACHE);
  const quran = await caches.open(QURAN_CACHE);
  const paths = new Set((await quran.keys()).map((key) => new URL(key.url).pathname));
  const script = mushaf && typeof mushaf.pagesPath === 'string' ? mushaf : { pagesPath: 'quran-pages-v1', fontsPath: 'quran-fonts/v1', pages: 604, kind: 'glyph' };
  const pages = Array.from({ length: script.pages || 604 }, (_, index) => `/${script.pagesPath}/${index + 1}.json`);
  const chapters = Array.from({ length: 114 }, (_, index) => [`/quran/${index + 1}.json`, `/quran-en/${index + 1}.json`]).flat();
  const fonts = script.kind === 'text'
    ? (script.fontFile ? [`/${script.fontsPath}/${script.fontFile}`] : [])
    : Array.from({ length: script.pages || 604 }, (_, index) => `/${script.fontsPath}/p${index + 1}.woff2`);
  const required = [...pages, ...chapters, '/quran-reference-v1.json'];
  if (script.pagesPath === 'quran-pages-v1') required.push(`/${script.pagesPath}/manifest.json`);
  const quranTextReady = required.every((path) => paths.has(path));
  const shellReady = !!await shell.match(SHELL_URL);
  return {
    version: VERSION,
    shellReady,
    shellPreparing: !shellReady && !!preparing,
    cachedPages: pages.filter((path) => paths.has(path)).length,
    cachedPageFonts: fonts.filter((path) => paths.has(path)).length,
    quranTextReady,
    quranReadingReady: quranTextReady && fonts.every((path) => paths.has(path)),
    ...(preparationError ? { error: preparationError } : {}),
  };
}

function unavailableDocument() {
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Aayati · Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#141215;color:#f1f0f2;font:18px/1.6 system-ui}main{max-width:32rem;padding:32px}h1{font-size:30px}p{color:#aca8b0}a{display:inline-block;color:#50d58a;padding:12px 0}</style><main><h1>You’re offline</h1><p>A saved copy of Aayati is not available in this browser yet. Reconnect and open the app once to prepare it for offline use.</p><a href="/">Try again</a></main></html>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function navigate(request) {
  const saved = async () => { try { return await (await caches.open(SHELL_CACHE)).match(SHELL_URL); } catch { return undefined; } };
  try {
    const response = await fetch(request);
    if (response.status < 500) return response;
    return await saved() || response;
  } catch { return await saved() || unavailableDocument(); }
}

self.addEventListener('install', (event) => {
  // New versions wait until existing clients close; never replace their bundle mid-session.
  event.waitUntil(caches.open(SHELL_CACHE));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const owned = /^(?:hifz-offline-shell-|hifz-offline-assets-|hifz-offline-quran-)/;
    const names = await caches.keys();
    await Promise.all(names.filter((name) => owned.test(name) && !CURRENT_CACHES.has(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (disabled || request.method !== 'GET' || request.headers.has('range') || request.headers.get('RSC') === '1') return;
  const url = new URL(request.url);
  if (url.origin !== ORIGIN) return;
  if (request.mode === 'navigate' && url.pathname === '/' && !url.searchParams.has('_rsc')) { event.respondWith(navigate(request)); return; }
  const kind = resourceKind(request);
  if (kind) event.respondWith(cachedResource(request, kind).catch(() => new Response('This file is not saved for offline use yet.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })));
});

self.addEventListener('message', (event) => {
  if (!event.source || typeof event.source.url !== 'string') return;
  try { if (new URL(event.source.url).origin !== ORIGIN) return; } catch { return; }
  const message = event.data;
  if (!message || typeof message.type !== 'string') return;
  const port = event.ports?.[0];
  event.waitUntil((async () => {
    try {
      if (message.type === 'HIFZ_OFFLINE_DISABLE') {
        disabled = true;
        const names = await caches.keys();
        await Promise.all(names.filter((name) => /^(?:hifz-offline-shell-|hifz-offline-assets-|hifz-offline-quran-)/.test(name)).map((name) => caches.delete(name)));
        await self.registration.unregister();
        port?.postMessage({ ok: true });
      } else if (message.type === 'HIFZ_OFFLINE_STATUS') {
        port?.postMessage({ ok: true, status: await offlineStatus(message.mushaf) });
      } else if (message.type === 'HIFZ_OFFLINE_PREPARE' && !disabled) {
        if (!preparing) { preparationError = null; preparing = prepareShell(Array.isArray(message.resources) ? message.resources : []).finally(() => { preparing = null; }); }
        port?.postMessage({ ok: true, status: await preparing });
      }
    } catch (error) {
      const explanation = error instanceof Error ? error.message : 'Offline preparation failed.';
      if (message.type === 'HIFZ_OFFLINE_PREPARE') preparationError = explanation;
      port?.postMessage({ ok: false, error: explanation });
    }
  })());
});
