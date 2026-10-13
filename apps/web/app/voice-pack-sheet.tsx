'use client';

import { Download, Mic, ShieldCheck } from 'lucide-react';
import { Sheet } from './ui';
import type { VoiceStatus } from './use-offline-recitation';
import { OfflineReadingDownload } from './offline-reading-download';

export function VoicePackSheet({ status, progress, error, cacheWarning, transcript, diagnostics, diagnosticsEnabled, savedPack, packUpdate, onLoad, onStart, onSample, onStop, onCancel, onRemove, onClose }: {
  status: VoiceStatus;
  progress: { loaded: number; total: number };
  error: string | null;
  cacheWarning: string | null;
  savedPack?: { version: string } | null;
  packUpdate?: boolean;
  transcript: string;
  diagnostics?: { available: boolean; seconds: number; events: number; download: () => void };
  diagnosticsEnabled?: boolean;
  onLoad: () => void;
  onStart: () => void;
  onSample: () => void;
  onStop: () => void;
  onCancel: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const busy = status === 'downloading' || status === 'verifying' || status === 'loading';
  const ready = status === 'ready';
  const percent = progress.total > 0 ? Math.min(100, Math.floor(progress.loaded / progress.total * 100)) : 0;
  return <Sheet onClose={onClose} className="voice-pack-sheet">
    <div className="voice-pack-icon"><Mic size={30} /></div>
    <h1>Recite on your device</h1>
    <p>Follow the Quran word by word as you recite. Download the voice pack once. It stays saved on this device and only downloads again when the engine is updated.</p>
    <div className="voice-pack-details"><span><Download size={18} /> About 480 MB + engine</span><span><ShieldCheck size={18} /> Audio stays on this device</span></div>
    <p className="voice-pack-note">With “Find my starting place” on, begin a new session with a clear phrase from anywhere in the Quran. Common phrases may need a few more words. The app finds your place once, then follows the next words without jumping elsewhere. Turn this off in Recitation settings to start from the verse you select, or the top of the page.</p>
    <p className="voice-pack-note">Paused sessions with saved words, chosen practice ranges, and review retries keep their place. Soft highlights may change while a phrase is being heard; words are confirmed and saved only after the phrase settles. If a word needs repeating, tracking waits there. Word following does not grade Tashkeel, Tajweed, or pronunciation.</p>
    {error ? <p className="voice-pack-error" role="alert">{error}</p> : null}
    {cacheWarning ? <p className="voice-pack-error" role="status">{cacheWarning}</p> : null}
    {busy ? <div className="voice-pack-progress" role="status"><b>{status === 'downloading' ? packUpdate ? `Updating voice pack · ${percent}%` : `Downloading voice pack · ${percent}%` : status === 'verifying' ? `Checking saved voice pack · ${percent}%` : 'Preparing the voice engine…'}</b>{status === 'downloading' ? <><progress aria-label="Voice pack download" max={Math.max(1, progress.total)} value={progress.loaded} /><small>{(progress.loaded / 1e6).toFixed(0)} / {(progress.total / 1e6).toFixed(0)} MB · Keep this page open</small></> : status === 'verifying' ? <><progress aria-label="Voice pack check" max={Math.max(1, progress.total)} value={progress.loaded} /><small>Loading from this device — nothing is downloaded</small></> : <small>The first load may take longer on a phone.</small>}</div> : null}
    {ready ? <p className="voice-pack-ready" role="status">Voice engine ready on this device</p> : null}
    {savedPack && (status === 'unloaded' || status === 'error') ? <p className="voice-pack-saved" role="status"><ShieldCheck size={16} /> Saved on this device · {savedPack.version}</p> : null}
    {transcript ? <details className="voice-pack-transcript"><summary>Last recognized phrase</summary><p dir="rtl" lang="ar">{transcript}</p></details> : null}
    <button className="primary-action" type="button" disabled={status === 'stopping'} onClick={busy ? onCancel : status === 'listening' || status === 'starting' ? onStop : ready ? onStart : onLoad}>{busy ? 'Cancel' : status === 'listening' || status === 'starting' ? 'Stop recitation' : ready ? 'Start reciting' : status === 'stopping' ? 'Finishing…' : status === 'error' ? 'Retry voice pack' : savedPack ? 'Load voice engine' : 'Download / load voice pack'}</button>
    {diagnostics?.available ? <button className="voice-pack-secondary" type="button" onClick={diagnostics.download}>Save diagnostic files (JSON + WAV)<small>{Math.round(diagnostics.seconds)}s of audio · {diagnostics.events} events · kept in memory only until you leave</small></button> : null}
    {diagnosticsEnabled && !diagnostics?.available ? <p className="voice-pack-note">Diagnostic recording is on. After you stop, you can save this session&rsquo;s audio and recognition log.</p> : null}
    {ready ? <button className="voice-pack-secondary" type="button" onClick={onSample}>Try a sample · Al-Fatihah</button> : null}
    {ready || status === 'error' || status === 'unloaded' ? <button className="voice-pack-secondary" type="button" onClick={onRemove}>Remove downloaded voice pack</button> : null}
    <OfflineReadingDownload />
    <a className="voice-pack-credit" href="/offline-recitation/NOTICE.md" target="_blank" rel="noreferrer">Voice engine credits and licenses</a>
  </Sheet>;
}
