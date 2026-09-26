'use client';

import { useEffect, useState } from 'react';
import { BookOpen, Check, Clock3, Download, Mic2, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { chapters } from './data';
import { getProgressStats, getReviewHistory, getSessionPracticeMode, getSessionStats, getWordPage, parseWordKey, type RecitationSession, type ReviewHistoryItem } from './recitation-sessions';
import { useRecitationSessions } from './use-recitation-sessions';
import { SubpageHeader } from './ui';
import { changeReview, downloadRecitationExport, selectReviews, undoReview, type ReviewAction, type ReviewFilter, type ReviewSort, type ReviewUndo } from './review-management';

const wordTextCache = new Map<string, string>();

export function sessionDuration(seconds: number) {
  const value = Math.max(0, Math.floor(seconds));
  return value >= 3600 ? `${Math.floor(value / 3600)}h ${Math.floor(value % 3600 / 60)}m` : `${Math.floor(value / 60)}m ${value % 60}s`;
}

function wordLocation(key: string | null) {
  const word = key ? parseWordKey(key) : null;
  return word ? `${chapters[word.chapterId - 1]?.transliteration || word.chapterId} ${word.verseId} · word ${word.position}` : 'End of the Quran';
}

/** Text is loaded from the same verified Quran pages as the reader. */
function useReviewWords(keys: string[]) {
  const signature = keys.join(',');
  const [words, setWords] = useState<Record<string, string>>({});
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    const wanted = signature ? signature.split(',') : [];
    const pages = [...new Set(wanted.filter((key) => !wordTextCache.has(key)).map(getWordPage).filter((page): page is number => typeof page === 'number' && page >= 1))];
    void Promise.allSettled(pages.map(async (page) => {
      const response = await fetch(`/quran-pages-v1/${page}.json`, { signal: abort.signal });
      if (!response.ok) throw new Error('Quran text unavailable');
      const data: unknown = await response.json();
      if (!data || typeof data !== 'object' || !('pageNumber' in data) || data.pageNumber !== page || !('words' in data) || !Array.isArray(data.words)) throw new Error('Invalid Quran page');
      for (const word of data.words) if (word && typeof word === 'object' && word.charType === 'word' && typeof word.text === 'string' && parseWordKey(`${word.chapterId}:${word.verseId}:${word.position}`)) wordTextCache.set(`${word.chapterId}:${word.verseId}:${word.position}`, word.text);
    })).then((results) => {
      if (!active) return;
      setWords(Object.fromEntries(wanted.flatMap((key) => wordTextCache.has(key) ? [[key, wordTextCache.get(key)!]] : [])));
      setError(results.some((result) => result.status === 'rejected'));
    });
    return () => { active = false; abort.abort(); };
  }, [signature, attempt]);
  return { words, error, retry: () => setAttempt((value) => value + 1) };
}

function reviewReason(item: ReviewHistoryItem) {
  return item.issueKind === 'different' ? 'A different word was heard' : item.issueKind === 'extra' ? 'An extra word was heard' : item.reason === 'skipped' ? 'A word may have been missed' : 'The word was not clear';
}

function ExportButtons({ sessions, label = 'Save a copy' }: { sessions: RecitationSession[]; label?: string }) {
  const [error, setError] = useState('');
  function download(format: 'json' | 'csv') {
    try { downloadRecitationExport(sessions, format); setError(''); }
    catch { setError('The download could not start. Please try again.'); }
  }
  return <section className="session-export"><h3><Download size={18} />{label}</h3><p>Download your saved sessions and word reviews to keep or share.</p><div><button type="button" className="session-secondary" disabled={!sessions.length} onClick={() => download('csv')}>Spreadsheet · CSV</button><button type="button" className="session-secondary" disabled={!sessions.length} onClick={() => download('json')}>Full copy · JSON</button></div>{error ? <p role="alert">{error}</p> : null}</section>;
}

function ReviewList({ items, now, onPractice, onChange }: { items: ReviewHistoryItem[]; now: Date; onPractice: (key: string) => void; onChange: (key: string, action: ReviewAction) => void }) {
  const [limit, setLimit] = useState(24);
  const visible = items.slice(0, limit);
  const { words, error, retry } = useReviewWords(visible.map((item) => item.key));
  return <>
    {error ? <div className="session-notice" role="alert">Some Quran text could not be loaded. Your review list is saved.<button type="button" onClick={retry}>Retry text</button></div> : null}
    <ul className="saved-review-list">{visible.map((item) => <li key={item.key}>
      <div className="saved-review-heading"><span><b>{wordLocation(item.key)}</b><small>{reviewReason(item)}</small><small>Flagged in {item.occurrences} {item.occurrences === 1 ? 'session' : 'sessions'} · {new Date(item.updatedAt).toLocaleDateString()}</small></span><span className="saved-review-arabic" dir="rtl" lang="ar">{words[item.key] || '…'}</span></div>
      {item.heardText ? <p className="review-heard">Heard: <span dir="auto">{item.heardText}</span></p> : null}
      {item.state !== 'open' ? <p className="review-state">{item.state === 'dismissed' ? 'Not a mistake · dismissed by you' : 'Reviewed'}</p> : item.reviewAfter ? <p className="review-state">Review {Date.parse(item.reviewAfter) > +now ? `on ${new Date(item.reviewAfter).toLocaleDateString()}` : 'today'}</p> : null}
      <div className="saved-review-actions"><button className="session-primary" type="button" onClick={() => onPractice(item.key)}><Mic2 size={17} /> Practice here</button>{item.state === 'open' ? <button className="session-secondary" type="button" onClick={() => onChange(item.key, 'reviewed')}><Check size={17} /> Mark reviewed</button> : <button className="session-secondary" type="button" onClick={() => onChange(item.key, 'reopen')}><RotateCcw size={17} /> Review again</button>}</div>
      {item.state === 'open' ? <details className="review-more"><summary>Review day & other choices</summary><div><button type="button" onClick={() => onChange(item.key, 'today')}>Review today</button><button type="button" onClick={() => onChange(item.key, 'tomorrow')}>Tomorrow</button><button type="button" onClick={() => onChange(item.key, 'week')}>In a week</button><button type="button" onClick={() => onChange(item.key, 'dismiss')}>Not a mistake</button></div></details> : null}
    </li>)}</ul>
    {items.length > limit ? <button type="button" className="session-secondary session-wide" onClick={() => setLimit((value) => value + 24)}>Show more · {items.length - limit} remaining</button> : null}
  </>;
}

export function ReviewPage({ onBack, onPractice }: { onBack: () => void; onPractice: (key: string) => void }) {
  const { sessions, ready, storageError, saveSession, unsavedSessionIds, retryUnsavedSessions } = useRecitationSessions();
  const [notice, setNotice] = useState('');
  const [undo, setUndo] = useState<ReviewUndo[]>([]);
  const [pendingSaves, setPendingSaves] = useState<RecitationSession[]>([]);
  const [filter, setFilter] = useState<ReviewFilter>('today');
  const [sort, setSort] = useState<ReviewSort>('recent');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60000); return () => window.clearInterval(timer); }, []);
  const history = getReviewHistory(sessions, now);
  const queue = selectReviews(history, filter, sort, now);
  const due = selectReviews(history, 'today', 'recent', now).length;
  function change(key: string, action: ReviewAction) {
    const at = new Date();
    const updates: ReviewUndo[] = [];
    const failed: RecitationSession[] = [];
    const latest = history.find((item) => item.key === key);
    for (const session of sessions) {
      if (action === 'reopen' && session.id !== latest?.sessionId) continue;
      const update = changeReview(session, key, action, at);
      if (!update) continue;
      updates.push(update.undo);
      if (!saveSession(update.session)) failed.push(update.session);
    }
    setNow(at); setUndo(updates);
    setPendingSaves((previous) => [...previous.filter((session) => !updates.some((update) => update.sessionId === session.id)), ...failed]);
    const messages: Record<ReviewAction, string> = { reviewed: 'Marked reviewed.', dismiss: 'Dismissed. This does not count as a word you recited.', tomorrow: 'Saved for tomorrow.', week: 'Saved for next week.', today: 'Ready to review today.', reopen: 'Added back to today’s review.' };
    setNotice(failed.length ? 'Some changes could not be saved. Check the storage message and retry.' : messages[action]);
  }
  function undoChange() {
    const at = new Date();
    const failed: RecitationSession[] = [];
    let skipped = false;
    for (const item of undo) {
      const session = sessions.find((value) => value.id === item.sessionId);
      const restored = session ? undoReview(session, item, at) : null;
      if (!restored) { skipped = true; continue; }
      if (!saveSession(restored)) failed.push(restored);
    }
    setNow(at); setUndo([]);
    setPendingSaves((previous) => [...previous.filter((session) => !undo.some((item) => item.sessionId === session.id)), ...failed]);
    setNotice(failed.length ? 'Your earlier choice still needs saving. Resolve the storage message and try saving again.' : skipped ? 'Saved choices restored where possible. Newer recitations and changes were kept.' : 'Your previous review choice is restored.');
  }
  function retrySaving() {
    const failed = pendingSaves.filter((session) => !saveSession(session));
    const savedAll = retryUnsavedSessions();
    setPendingSaves(failed);
    setNotice(failed.length || !savedAll ? 'Some choices still could not be saved. Your available words and progress are kept.' : 'Your review choices and pending sessions are saved.');
  }
  return <main className="subpage saved-session-page"><SubpageHeader title="Words to Review" onBack={onBack} /><div className="subpage-scroll saved-session-content">
    <div className="session-intro"><BookOpen size={30} /><h2>{due ? `${due} ${due === 1 ? 'word' : 'words'} to review today` : 'Your review list'}</h2><p>Practice tricky words in their verses. Voice suggestions can be wrong. Choose “Not a mistake” to remove a false alert, or save a word for another day.</p></div>
    {storageError || pendingSaves.length ? <div className="session-notice" role="alert">{storageError || 'Some review choices still need to be saved.'}{pendingSaves.length || unsavedSessionIds.length ? <button type="button" onClick={retrySaving}>Try saving changes</button> : null}</div> : null}
    {notice ? <div className="session-notice" role="status">{notice}{undo.length ? <button type="button" onClick={undoChange}>Undo</button> : null}</div> : null}
    <div className="review-controls"><label>Show<select value={filter} onChange={(event) => setFilter(event.target.value as ReviewFilter)}><option value="today">Due today</option><option value="open">All waiting words</option><option value="reviewed">Reviewed</option><option value="dismissed">Not a mistake</option><option value="all">All history</option></select></label><label>Order<select value={sort} onChange={(event) => setSort(event.target.value as ReviewSort)}><option value="recent">Newest first</option><option value="repeated">Most repeated first</option></select></label></div>
    {!ready ? <p role="status">Loading your review list…</p> : queue.length ? <ReviewList key={`${filter}:${sort}`} items={queue} now={now} onPractice={onPractice} onChange={change} /> : <div className="session-empty"><Check size={34} /><h3>{history.length ? 'No words in this view' : 'No words waiting for review'}</h3><p>{history.length ? 'Choose another view to see waiting words and review history.' : 'Missed or unclear words from your recitations will appear here. Sample tests do not add words to this list.'}</p></div>}
    {sessions.length ? <ExportButtons sessions={sessions} label="Save your recitation history" /> : null}
  </div></main>;
}

export function SessionDetailPage({ sessionId, onBack, onResume, onPractice, onReview }: { sessionId: string; onBack: () => void; onResume: (id: string) => void; onPractice: (key: string) => void; onReview: () => void }) {
  const { sessions, ready, storageError, removeSession, restoreSession, unsavedSessionIds, retryUnsavedSessions } = useRecitationSessions();
  const [removed, setRemoved] = useState<RecitationSession | null>(null);
  const [message, setMessage] = useState('');
  const session = sessions.find((item) => item.id === sessionId);
  if (!session) return <main className="subpage saved-session-page"><SubpageHeader title="Session" onBack={onBack} /><div className="subpage-scroll saved-session-content"><div className="session-empty"><BookOpen size={36} /><h2>{!ready ? 'Loading session…' : removed ? 'Session removed' : 'Session not found'}</h2><p>{removed ? 'Its activity and progress have been removed too.' : ready ? 'This session may have been removed in another tab.' : 'Loading your saved recitation.'}</p>{removed ? <button className="session-primary" type="button" onClick={() => { if (restoreSession(removed)) { setRemoved(null); setMessage('Session restored.'); } }}>Undo removal</button> : null}<button className="session-secondary" type="button" onClick={onBack}>Go back</button></div>{storageError ? <p className="session-notice" role="alert">{storageError}</p> : null}</div></main>;
  const stats = getSessionStats(session);
  const pending = getProgressStats(sessions, []).reviewQueue.filter((item) => item.sessionId === session.id);
  const sample = session.kind === 'sample';
  const mode = getSessionPracticeMode(session);
  const hintedWords = new Set(session.segments.flatMap((segment) => segment.hintedWordKeys || [])).size;
  const status = unsavedSessionIds.includes(session.id) ? 'Progress still needs saving' : session.status === 'completed' ? 'Finished' : session.status === 'interrupted' ? 'Interrupted · progress saved' : session.status === 'paused' ? 'Paused · progress saved' : 'In progress';
  const start = wordLocation(session.startWordKey);
  const end = wordLocation(session.confirmedWordKeys.at(-1) || session.startWordKey);
  return <main className="subpage saved-session-page"><SubpageHeader title={sample ? 'Sample Test' : 'Recitation Session'} onBack={onBack} /><div className="subpage-scroll saved-session-content">
    <div className="session-intro"><span className="session-status-pill">{status}</span><h2>{start}</h2><p>{sample ? 'Engine test with the supplied recording. Excluded from your progress, goals, streaks and review list.' : mode === 'mixed' ? 'Includes practice with hidden words and reading with visible words. Only hidden practice without hints counts toward memory practice.' : mode === 'hidden' ? 'Practice with hidden verses. Words shown as hints do not count toward memory practice. Word matching does not certify memorization or pronunciation.' : 'Recitation with visible words, followed by the on-device voice engine.'}</p>{!sample && hintedWords ? <p>{hintedWords} {hintedWords === 1 ? 'word was' : 'words were'} shown as hints.</p> : null}</div>
    {storageError ? <div className="session-notice" role="alert">{storageError}{unsavedSessionIds.length ? <button type="button" onClick={() => setMessage(retryUnsavedSessions() ? 'Pending sessions saved on this device.' : 'Some sessions still need saving. Keep this page open and try again.')}>Save pending sessions</button> : null}</div> : null}
    {message ? <p className="session-notice" role="status">{message}</p> : null}
    {removed ? <div className="session-notice" role="alert">Restoring this session still needs to be saved.<button type="button" onClick={() => { if (restoreSession(removed)) { setRemoved(null); setMessage('Session restored.'); } }}>Retry restoring</button></div> : null}
    <dl className="saved-session-metrics"><div><dt><Mic2 size={19} />Confirmed words</dt><dd>{stats.confirmedWords}</dd></div><div><dt><BookOpen size={19} />Verses completed</dt><dd>{stats.completedVerseKeys.length}</dd></div><div><dt><Clock3 size={19} />Listening time</dt><dd>{sessionDuration(session.durationSeconds)}</dd></div><div><dt><RotateCcw size={19} />Words to review</dt><dd>{sample ? '—' : pending.length}</dd></div></dl>
    <section className="session-record"><h3>Saved place</h3><dl><div><dt>Last confirmed word</dt><dd>{session.confirmedWordKeys.length ? end : 'No words confirmed yet'}</dd></div><div><dt>Continue from</dt><dd>{wordLocation(session.resumeWordKey)}</dd></div><div><dt>Started</dt><dd>{new Date(session.startedAt).toLocaleString()}</dd></div><div><dt>Last saved</dt><dd>{new Date(session.updatedAt).toLocaleString()}</dd></div></dl></section>
    <div className="session-action-stack">{!sample && session.resumeWordKey ? <button type="button" className="session-primary" onClick={() => onResume(session.id)}><Mic2 size={20} /> {session.status === 'completed' ? 'Continue in new session' : 'Resume from saved word'}</button> : null}<button type="button" className="session-secondary" onClick={() => onPractice(session.startWordKey)}><BookOpen size={20} /> Open starting passage</button>{!sample && pending.length ? <button className="session-secondary" type="button" onClick={onReview}>Review flagged words · {pending.length}</button> : null}</div>
    <ExportButtons sessions={[session]} label="Save this session" />
    <p className="session-privacy"><ShieldCheck size={19} />Saved on this device. No microphone recording is stored. Downloaded voice files are kept separately.</p>
    <button className="session-remove" type="button" onClick={() => { if (removeSession(session.id)) { setRemoved(session); setMessage(''); } else setMessage('The session could not be removed from storage. Please retry.'); }}><Trash2 size={18} /> Remove this session</button>
  </div></main>;
}
