'use client';

import { useEffect } from 'react';
import type { MushafScript } from './mushaf-scripts';

const QURAN_CACHE = 'hifz-offline-quran-v1';
export const OFFLINE_STATUS_EVENT = 'hifz-offline-status';
export const QURAN_TEXT_DOWNLOAD_BYTES = 16_000_000;
export const QURAN_READING_DOWNLOAD_BYTES = 64_000_000;
const production = process.env.NODE_ENV === 'production';

export type OfflineSupportStatus = {
  available: boolean;
  enabled: boolean;
  shellReady: boolean;
  shellPreparing: boolean;
  quranTextReady: boolean;
  quranReadingReady: boolean;
  cachedPages: number;
  cachedPageFonts: number;
  version?: string;
  error?: string;
};
export type QuranTextDownloadProgress = { completed: number; total: number };
type WorkerStatus = Omit<OfflineSupportStatus, 'available' | 'enabled'>;
type WorkerReply = { ok: boolean; status?: WorkerStatus; error?: string };
let registrationPromise: Promise<ServiceWorkerRegistration> | null = null;
let downloadPromise: Promise<OfflineSupportStatus> | null = null;
let latestStatus: OfflineSupportStatus | null = null;

function available() { return typeof window !== 'undefined' && window.isSecureContext && 'serviceWorker' in navigator && 'caches' in window; }
function initialStatus(error?: string): OfflineSupportStatus { return { available: available(), enabled: production && available(), shellReady: false, shellPreparing: false, quranTextReady: false, quranReadingReady: false, cachedPages: 0, cachedPageFonts: 0, ...(error ? { error } : {}) }; }
function publish(status: OfflineSupportStatus) { latestStatus = status; if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<OfflineSupportStatus>(OFFLINE_STATUS_EVENT, { detail: status })); return status; }

function messageWorker(worker: ServiceWorker, type: string, extra: Record<string, unknown> = {}): Promise<WorkerReply> {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => { channel.port1.close(); reject(new Error('Offline preparation timed out. Reconnect and try again.')); }, 60_000);
    channel.port1.onmessage = (event: MessageEvent<WorkerReply>) => { window.clearTimeout(timeout); channel.port1.close(); if (event.data.ok) resolve(event.data); else reject(new Error(event.data.error || 'Offline preparation failed.')); };
    worker.postMessage({ type, ...extra }, [channel.port2]);
  });
}

function waitForActive(registration: ServiceWorkerRegistration): Promise<ServiceWorker> {
  if (registration.active) return Promise.resolve(registration.active);
  const worker = registration.installing || registration.waiting;
  if (!worker) return Promise.reject(new Error('Offline support could not start.'));
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => { worker.removeEventListener('statechange', changed); reject(new Error('Offline support did not become ready.')); }, 20_000);
    function changed() {
      if (worker!.state === 'activated' || worker!.state === 'redundant') {
        window.clearTimeout(timeout); worker!.removeEventListener('statechange', changed);
        if (worker!.state === 'activated') resolve(worker!); else reject(new Error('Offline support could not start.'));
      }
    }
    worker.addEventListener('statechange', changed); changed();
  });
}

async function registeredWorker() {
  if (!production) throw new Error('Offline app loading is available in the production build. The development preview still needs its server.');
  if (!available()) throw new Error('This browser needs HTTPS or localhost and service-worker support for offline use.');
  registrationPromise ??= (async () => {
    const existing = await navigator.serviceWorker.getRegistration('/');
    const current = existing?.active || existing?.waiting || existing?.installing;
    if (existing && current && new URL(current.scriptURL).pathname === '/service-worker.js') {
      if (navigator.onLine) void existing.update().catch(() => { /* Cached offline support remains usable if an update cannot be checked. */ });
      return existing;
    }
    return navigator.serviceWorker.register('/service-worker.js', { scope: '/', updateViaCache: 'none' });
  })().catch((error) => { registrationPromise = null; throw error; });
  return waitForActive(await registrationPromise);
}

/** Mount once inside the application. It adds no visible UI and never downloads a model or the full Quran. */
export default function OfflineSupport() {
  useEffect(() => {
    let disposed = false;
    async function prepare() {
      if (!production) {
        try { if (available()) {
          const registrations = await navigator.serviceWorker.getRegistrations();
          for (const registration of registrations) {
            const worker = registration.active || registration.waiting || registration.installing;
            if (worker && new URL(worker.scriptURL).pathname === '/service-worker.js') {
              worker.postMessage({ type: 'HIFZ_OFFLINE_DISABLE' });
              await registration.unregister();
            }
          }
        } } catch { /* Development never depends on offline support being available. */ }
        if (!disposed) publish(initialStatus('Development preview: keep the local server running. The recognition pack can still run locally once downloaded.'));
        return;
      }
      let savedStatus = initialStatus();
      try {
        const worker = await registeredWorker();
        if (disposed) return;
        const saved = await messageWorker(worker, 'HIFZ_OFFLINE_STATUS');
        if (saved.status) savedStatus = { ...savedStatus, ...saved.status };
        if (!navigator.onLine) { if (!disposed) publish(savedStatus); return; }
        const status = await prepareOfflineApp();
        if (!disposed) publish(status);
      } catch (error) {
        if (!disposed) publish({ ...savedStatus, error: error instanceof Error ? error.message : 'Offline support is unavailable.' });
      }
    }
    const start = () => { void prepare(); };
    if (document.readyState === 'complete') start(); else window.addEventListener('load', start, { once: true });
    window.addEventListener('online', start);
    return () => { disposed = true; window.removeEventListener('load', start); window.removeEventListener('online', start); };
  }, []);
  return null;
}

export async function getOfflineSupportStatus(mushaf?: MushafScript): Promise<OfflineSupportStatus> {
  if (!production || !available()) return initialStatus(!production ? 'Offline app loading requires the production build.' : 'Offline storage is unavailable in this browser.');
  try {
    const reply = await messageWorker(await registeredWorker(), 'HIFZ_OFFLINE_STATUS', mushaf ? { mushaf } : {});
    const status = { ...initialStatus(), ...reply.status };
    if (!status.shellReady && !status.shellPreparing && !status.error && latestStatus?.error) status.error = latestStatus.error;
    return status;
  } catch (error) { return initialStatus(error instanceof Error ? error.message : 'Offline support is unavailable.'); }
}

/** Also used by the reading-pack retry control; concurrent requests share the worker’s preparation job. */
export async function prepareOfflineApp(): Promise<OfflineSupportStatus> {
  try {
    const worker = await registeredWorker();
    const resources = [...performance.getEntriesByType('resource').map((entry) => entry.name), ...Array.from(document.querySelectorAll<HTMLScriptElement | HTMLLinkElement>('script[src], link[href]')).map((element) => element instanceof HTMLScriptElement ? element.src : element.href)];
    const reply = await messageWorker(worker, 'HIFZ_OFFLINE_PREPARE', { resources });
    if (!reply.status) throw new Error('The app could not be prepared for offline use.');
    return publish({ ...initialStatus(), ...reply.status });
  } catch (error) {
    publish({ ...await getOfflineSupportStatus(), error: error instanceof Error ? error.message : 'The app could not be prepared for offline use.' });
    throw error;
  }
}

async function validQuranFile(path: string, response: Response): Promise<boolean> {
  if (!response.ok || response.redirected) return false;
  if (path.endsWith('.woff2')) {
    const bytes = await response.clone().arrayBuffer();
    if (bytes.byteLength < 48) return false;
    const view = new DataView(bytes);
    return view.getUint32(0) === 0x774f4632 && view.getUint32(8) === bytes.byteLength;
  }
  if (!response.headers.get('content-type')?.includes('json')) return false;
  try {
    const value: unknown = await response.clone().json();
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const data = value as Record<string, unknown>;
    if (path === '/quran-reference-v1.json') return data.version === 1 && Array.isArray(data.words) && data.words.length === 77429 && data.words.every((word) => typeof word === 'string' && word.length > 0);
    if (path === '/mushaf-manifest.json') return data.version === 1 && Array.isArray(data.scripts);
    if (path.endsWith('/manifest.json')) return data.pages === 604 && data.chapters === 114;
    const number = Number(path.match(/\/(\d+)\.json$/)?.[1]);
    return path.startsWith('/quran-pages-') ? data.pageNumber === number && Array.isArray(data.words) && data.words.length > 0 : data.id === number && Array.isArray(data.verses) && data.verses.length > 0;
  } catch { return false; }
}

/** Text only by default. includeFonts explicitly adds the script's page fonts. */
export async function downloadQuranText({ onProgress, signal, includeFonts = false, script }: { onProgress?: (progress: QuranTextDownloadProgress) => void; signal?: AbortSignal; includeFonts?: boolean; script?: MushafScript } = {}): Promise<OfflineSupportStatus> {
  if (downloadPromise) throw new Error('A Quran text download is already running.');
  async function download() {
    await registeredWorker();
    const mushaf = script ?? { pagesPath: 'quran-pages-v1', fontsPath: 'quran-fonts/v1', pages: 604, kind: 'glyph' as const, fontFile: null };
    const urls = [
      '/mushaf-manifest.json', '/quran-reference-v1.json',
      ...(mushaf.pagesPath === 'quran-pages-v1' ? [`/${mushaf.pagesPath}/manifest.json`] : []),
      ...Array.from({ length: mushaf.pages }, (_, index) => `/${mushaf.pagesPath}/${index + 1}.json`),
      ...Array.from({ length: 114 }, (_, index) => [`/quran/${index + 1}.json`, `/quran-en/${index + 1}.json`]).flat(),
      ...(includeFonts ? (mushaf.kind === 'text' && mushaf.fontFile ? [`/${mushaf.fontsPath}/${mushaf.fontFile}`] : Array.from({ length: mushaf.pages }, (_, index) => `/${mushaf.fontsPath}/p${index + 1}.woff2`)) : []),
    ];
    const cache = await window.caches.open(QURAN_CACHE);
    let next = 0;
    let completed = 0;
    let failure: unknown;
    onProgress?.({ completed, total: urls.length });
    async function downloadNext() {
      while (next < urls.length && !failure) {
        signal?.throwIfAborted();
        const path = urls[next++];
        try {
          const saved = await cache.match(path);
          if (!saved || !await validQuranFile(path, saved)) {
            if (saved) await cache.delete(path);
            const response = await fetch(path, { signal, credentials: 'same-origin' });
            if (!await validQuranFile(path, response)) { await cache.delete(path); throw new Error('A Quran file could not be saved. Reconnect and try again.'); }
            signal?.throwIfAborted();
            await cache.put(path, response);
          }
          completed += 1;
          onProgress?.({ completed, total: urls.length });
        } catch (error) { failure = error; throw error; }
      }
    }
    const results = await Promise.allSettled(Array.from({ length: 4 }, downloadNext));
    const rejected = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (rejected) throw rejected.reason;
    let status = await getOfflineSupportStatus(mushaf as MushafScript);
    if (includeFonts ? !status.quranReadingReady : !status.quranTextReady) throw new Error(status.error || 'The Quran download did not finish. Try again to resume it.');
    if (includeFonts && !status.shellReady && navigator.onLine) {
      signal?.throwIfAborted();
      try { status = await prepareOfflineApp(); } catch { status = await getOfflineSupportStatus(); }
      signal?.throwIfAborted();
    }
    return publish(status);
  }
  downloadPromise = download();
  try { return await downloadPromise; } finally { downloadPromise = null; }
}

/** Explicitly removes only Quran text/calligraphy; the voice pack and app shell are untouched. */
export async function removeOfflineQuranDownload(): Promise<OfflineSupportStatus> {
  if (downloadPromise) throw new Error('Stop the Quran download before removing its files.');
  if (!production || !available()) return initialStatus();
  await window.caches.delete(QURAN_CACHE);
  return publish(await getOfflineSupportStatus());
}
