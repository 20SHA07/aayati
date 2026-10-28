'use client';

import { useEffect, useState } from 'react';
import { Check, Download, Mic, PlayCircle, ShieldCheck } from 'lucide-react';
import { Sheet } from './ui';
import type { VoiceStatus } from './use-offline-recitation';
import { OfflineReadingDownload } from './offline-reading-download';

export function VoicePackSheet({ desktopMode = false, desktopAvailable = false, onDesktop, onBrowser, status, progress, error, cacheWarning, transcript, diagnostics, diagnosticsEnabled, savedPack, packUpdate, onLoad, onStart, onSample, onStop, onCancel, onRemove, onClose }: {
  desktopMode?: boolean;
  desktopAvailable?: boolean;
  onDesktop?: () => void;
  onBrowser?: () => void;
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
  const [packBytes, setPackBytes] = useState<number | null>(null);
  useEffect(() => {
    const request = new AbortController();
    void fetch('/offline-recitation/model-manifest.json', { signal: request.signal }).then(async response => {
      if (!response.ok) return;
      const manifest = await response.json() as { files?: Array<{ size: number }> } | null;
      if (!Array.isArray(manifest?.files) || !manifest.files.length
        || !manifest.files.every((file: { size?: unknown }) => Number.isSafeInteger(file?.size) && Number(file.size) > 0)) return;
      const bytes = manifest.files.reduce((sum: number, file: { size: number }) => sum + file.size, 0);
      if (!request.signal.aborted) setPackBytes(bytes);
    }).catch(() => { /* Setup still works when metadata is unavailable offline. */ });
    return () => request.abort();
  }, []);
  const busy = status === 'downloading' || status === 'verifying' || status === 'loading';
  const ready = status === 'ready';
  const listening = status === 'listening' || status === 'starting';
  const percent = progress.total > 0 ? Math.min(100, Math.floor(progress.loaded / progress.total * 100)) : 0;
  const phase = desktopMode ? 'Connecting to the desktop engine…' : status === 'downloading' ? packUpdate ? `Updating voice pack · ${percent}%` : `Downloading voice pack · ${percent}%`
    : status === 'verifying' ? `Checking saved voice pack · ${percent}%` : 'Preparing your recitation…';
  return <Sheet onClose={onClose} className="voice-pack-sheet">
    <div className="voice-pack-heading"><div className="voice-pack-icon"><Mic size={27} aria-hidden="true" /></div><div><span className="voice-pack-eyebrow">VOICE PRACTICE</span><h1>{listening ? 'Your recitation' : ready ? 'Ready when you are' : 'Recite at your pace'}</h1></div></div>
    <p className="voice-pack-intro">Recite aloud and follow your place in the Quran. Your audio stays on this device.</p>
    <ol className="voice-pack-steps" aria-label="Recitation steps"><li className={ready || listening ? 'complete' : 'current'} aria-current={!ready && !listening ? 'step' : undefined}><span>{ready || listening ? <Check size={13} aria-hidden="true" /> : '1'}</span>Prepare</li><li className={ready || listening ? 'current' : ''} aria-current={ready || listening ? 'step' : undefined}><span>2</span>Recite</li><li><span>3</span>Review</li></ol>
    <div className={`voice-pack-state ${ready || listening ? 'is-ready' : ''}`} role="status">
      {ready ? <Check size={21} aria-hidden="true" /> : savedPack ? <ShieldCheck size={21} aria-hidden="true" /> : <Download size={21} aria-hidden="true" />}
      <div><b>{busy ? phase : ready ? 'Voice engine ready on this device' : listening ? 'Listening on this device' : status === 'stopping' ? 'Finishing your last phrase…' : desktopMode ? 'Desktop voice engine' : savedPack ? 'Saved on this device' : 'Prepare once. Recite anytime.'}</b>
        <small>{desktopMode && !ready && !listening ? 'Start the desktop engine on this computer, then connect here.' : busy ? status === 'verifying' ? 'Loading from this device — nothing is downloaded' : status === 'downloading' ? `${(progress.loaded / 1e6).toFixed(0)} / ${(progress.total / 1e6).toFixed(0)} MB · Keep this page open` : 'This can take a moment, especially on a phone.' : ready ? 'Start with a clear phrase, or try the sample below.' : listening ? 'Pause naturally between phrases. Settled words are saved.' : savedPack ? 'Load your saved pack to get started.' : `${packBytes ? `About ${Math.ceil(packBytes / 1e6)} MB · ` : ''}One-time download for on-device recognition. Wi-Fi recommended.`}</small>
      </div>
    </div>
    {busy && status !== 'loading' ? <progress className="voice-pack-meter" aria-label={status === 'verifying' ? 'Voice pack check' : 'Voice pack download'} max={Math.max(1, progress.total)} value={progress.loaded} /> : null}
    {error ? <p className="voice-pack-error" role="alert">{error}</p> : null}
    {cacheWarning ? <p className="voice-pack-error" role="status">{cacheWarning}</p> : null}
    <div className="voice-pack-actions">
      <button className="primary-action" type="button" disabled={status === 'stopping'} onClick={busy ? onCancel : listening ? onStop : ready ? onStart : onLoad}>{busy ? 'Cancel' : listening ? 'Stop recitation' : ready ? 'Start reciting' : status === 'stopping' ? 'Finishing…' : desktopMode ? 'Connect desktop engine' : status === 'error' ? 'Try setup again' : savedPack ? 'Prepare recitation' : 'Download voice pack'}</button>
      {!listening && status !== 'stopping' ? <button className="voice-pack-sample" type="button" disabled={!ready} onClick={onSample}><PlayCircle size={21} aria-hidden="true" /><span><b>Try a sample · Al-Fatihah</b><small>{ready ? 'No microphone needed' : 'Available after preparation'}</small></span></button> : null}
    </div>
    {desktopAvailable && !busy && !listening && status !== 'stopping' ? <button className="voice-pack-secondary" type="button" onClick={desktopMode ? onBrowser : onDesktop}>{desktopMode ? 'Use browser engine' : 'Use desktop engine'}<small>{desktopMode ? 'Your downloaded browser pack is still available.' : 'Requires the local desktop engine running on this computer.'}</small></button> : null}
    {diagnostics?.available ? <button className="voice-pack-secondary" type="button" onClick={diagnostics.download}>Save diagnostic files (JSON + WAV)<small>{Math.round(diagnostics.seconds)}s of audio · {diagnostics.events} events · kept in memory only until you leave</small></button> : null}
    {diagnosticsEnabled && !diagnostics?.available ? <p className="voice-pack-note">Diagnostic recording is on. After you stop, you can save this session&rsquo;s audio and recognition log.</p> : null}
    {transcript ? <details className="voice-pack-transcript"><summary>Last recognized phrase</summary><p dir="rtl" lang="ar">{transcript}</p></details> : null}
    <details className="voice-pack-help"><summary>How word following works</summary><ul><li>With “Find my starting place” on, begin with a clear phrase. Repeated phrases may need more words.</li><li>Paused sessions, practice ranges and review retries keep their selected place.</li><li>Soft highlights can change. Only settled words count toward saved progress.</li></ul><p>Word following does not grade Tashkeel, Tajweed, or pronunciation. Review marks can also mean the engine did not hear you clearly.</p></details>
    <details className="voice-pack-storage"><summary>Storage and downloads{!desktopMode && packBytes ? <span>Voice pack · {Math.ceil(packBytes / 1e6)} MB</span> : null}</summary>
      {!desktopMode && (savedPack || ready || status === 'error') ? <button className="voice-pack-secondary" type="button" disabled={busy || listening || status === 'stopping'} onClick={onRemove}>Remove downloaded voice pack</button> : null}
      <OfflineReadingDownload />
      <a className="voice-pack-credit" href="/offline-recitation/NOTICE.md" target="_blank" rel="noreferrer">Voice engine credits and licenses</a>
    </details>
    <div className="voice-pack-privacy"><ShieldCheck size={14} aria-hidden="true" /> {desktopMode ? 'Local computer engine · no external audio upload' : 'On-device recognition · no audio upload'}</div>
  </Sheet>;
}
