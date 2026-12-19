'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Download } from 'lucide-react';
import { downloadQuranText, getOfflineSupportStatus, OFFLINE_STATUS_EVENT, prepareOfflineApp, removeOfflineQuranDownload } from './offline-support';
import type { OfflineSupportStatus, QuranTextDownloadProgress } from './offline-support';
import { fetchMushafManifest, resolveMushafScript, type MushafScript } from './mushaf-scripts';

function selectedMushafScriptId(): string | undefined {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem('hifz-preferences-v2') || 'null');
    return saved && typeof saved === 'object' && typeof (saved as { mushafScript?: unknown }).mushafScript === 'string' ? (saved as { mushafScript: string }).mushafScript : undefined;
  } catch { return undefined; }
}

/** Compact companion to VoicePackSheet. The development preview deliberately has no download claim. */
export function OfflineReadingDownload() {
  const [status, setStatus] = useState<OfflineSupportStatus | null>(null);
  const [script, setScript] = useState<MushafScript | null>(null);
  const [progress, setProgress] = useState<QuranTextDownloadProgress>({ completed: 0, total: 1438 });
  const [phase, setPhase] = useState<'idle' | 'downloading' | 'cancelling' | 'removing' | 'preparing'>('idle');
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    mounted.current = true;
    if (process.env.NODE_ENV !== 'production') return () => { mounted.current = false; };
    void fetchMushafManifest().then((manifest) => {
      const selected = resolveMushafScript(manifest, selectedMushafScriptId());
      if (mounted.current) setScript(selected);
      void getOfflineSupportStatus(selected).then((result) => { if (mounted.current) setStatus(result); });
    });
    function changed(event: Event) { setStatus((event as CustomEvent<OfflineSupportStatus>).detail); }
    window.addEventListener(OFFLINE_STATUS_EVENT, changed);
    return () => { mounted.current = false; controller.current?.abort(); window.removeEventListener(OFFLINE_STATUS_EVENT, changed); };
  }, []);

  if (process.env.NODE_ENV !== 'production') return null;
  const busy = phase !== 'idle';
  const saved = !!status?.quranReadingReady;
  const percent = Math.min(100, Math.round(progress.completed / Math.max(1, progress.total) * 100));

  async function download() {
    if (controller.current || busy) return;
    const job = new AbortController(); controller.current = job;
    const total = script ? 2 + (script.pagesPath === 'quran-pages-v1' ? 1 : 0) + script.pages + 228 + (script.kind === 'text' ? 1 : script.pages) : 1438;
    setPhase('downloading'); setMessage(''); setFailed(false); setAttempted(true); setProgress({ completed: 0, total });
    try {
      const result = await downloadQuranText({ includeFonts: true, script: script ?? undefined, signal: job.signal, onProgress: (next) => { if (mounted.current && !job.signal.aborted) setProgress((current) => next.completed === next.total || Math.floor(next.completed / next.total * 100) !== Math.floor(current.completed / current.total * 100) ? next : current); } });
      if (mounted.current) { setStatus(result); setMessage('All 604 Quran pages, calligraphy, and English translation are saved on this device.'); }
    } catch (error) {
      if (mounted.current) {
        setFailed(!job.signal.aborted);
        setMessage(job.signal.aborted ? 'Download cancelled. Retry to continue using the files already saved.' : error instanceof DOMException && error.name === 'QuotaExceededError' ? 'There isn’t enough free space to finish. Free up some space, then retry.' : 'The download was interrupted. Reconnect and retry; your saved files will be reused.');
        const result = await getOfflineSupportStatus(script ?? undefined); if (mounted.current) setStatus(result);
      }
    } finally { controller.current = null; if (mounted.current) setPhase('idle'); }
  }

  async function remove() {
    if (busy) return;
    setPhase('removing'); setMessage(''); setFailed(false); setAttempted(false);
    try { const result = await removeOfflineQuranDownload(); if (mounted.current) { setStatus(result); setMessage('Downloaded Quran files removed. Your voice pack and progress are kept.'); } }
    catch { if (mounted.current) { setFailed(true); setMessage('The files could not be removed. Try again.'); } }
    finally { if (mounted.current) setPhase('idle'); }
  }

  async function prepareApp() {
    if (busy) return;
    setPhase('preparing');
    try { const result = await prepareOfflineApp(); if (mounted.current) setStatus(result); }
    catch { const result = await getOfflineSupportStatus(); if (mounted.current) setStatus(result); }
    finally { if (mounted.current) setPhase('idle'); }
  }

  return <section aria-label="Offline Quran reading" style={{ marginTop: 24, paddingTop: 22, borderTop: '1px solid var(--line)' }}>
    <h2 style={{ display: 'flex', alignItems: 'center', gap: 10, margin: 0, color: 'var(--text)', fontSize: 18, fontWeight: 550 }}><BookOpen size={21} /> Read without a connection</h2>
    <p style={{ color: 'var(--muted)' }}>Save the Quran text, all 604 pages of calligraphy, and English translation for offline reading.</p>
    {saved ? <p className="voice-pack-ready" role="status" style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}><Check size={19} /> Quran reading pack saved</p> : null}
    {phase === 'downloading' || phase === 'cancelling' ? <div className="voice-pack-progress"><b role="status">{phase === 'cancelling' ? 'Stopping download…' : percent === 100 ? 'Finishing offline setup…' : `Downloading Quran · ${percent}%`}</b><progress aria-label="Quran reading pack download" max={progress.total} value={progress.completed} /><small>{progress.completed.toLocaleString()} / {progress.total.toLocaleString()} files · Keep this page open</small></div> : null}
    {message ? <p className={failed ? 'voice-pack-error' : 'voice-pack-note'} role={failed ? 'alert' : 'status'}>{message}</p> : null}
    {!status ? <p className="voice-pack-note" role="status">Checking saved Quran files…</p> : !status.available ? <p className="voice-pack-note">Offline downloads aren’t available in this browser.</p> : null}
    {!saved && !busy ? <button className="secondary-action" type="button" disabled={!status?.available} onClick={() => { void download(); }} style={{ width: '100%', minHeight: 48, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 9, padding: '12px 15px', borderRadius: 12, fontSize: 14 }}><Download size={18} /> {attempted ? 'Retry Quran download · 66 MB' : 'Download Quran for offline reading · 66 MB'}</button> : null}
    {phase === 'downloading' || phase === 'cancelling' ? <button type="button" className="voice-pack-secondary" disabled={phase === 'cancelling'} onClick={() => { setPhase('cancelling'); controller.current?.abort(); }}>Cancel download</button> : null}
    {status?.available && !status.shellReady ? status.shellPreparing || phase === 'preparing' ? <p className="voice-pack-note" role="status">Preparing Aayati to open without a connection…</p> : <><p className={status.error ? 'voice-pack-error' : 'voice-pack-note'} role={status.error ? 'alert' : 'status'}>{status.error || 'Finish preparing Aayati so you can reopen the app without a connection.'}</p><button type="button" className="voice-pack-secondary" disabled={busy} onClick={() => { void prepareApp(); }}>Prepare app for offline use</button></> : null}
    {(saved || (status?.cachedPages || 0) > 0 || (status?.cachedPageFonts || 0) > 0) && phase !== 'downloading' && phase !== 'cancelling' ? <button type="button" className="voice-pack-secondary" disabled={busy} onClick={() => { void remove(); }}>{phase === 'removing' ? 'Removing Quran files…' : 'Remove downloaded Quran files'}</button> : null}
  </section>;
}
