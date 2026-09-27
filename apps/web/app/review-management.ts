import { getProgressStats, getReviewHistory, localDayKey, validateRecitationSession, type RecitationReviewWord, type RecitationSession, type ReviewHistoryItem } from './recitation-sessions';

export type ReviewFilter = 'today' | 'open' | 'all' | 'reviewed' | 'dismissed';
export type ReviewSort = 'recent' | 'repeated';
export type ReviewAction = 'reviewed' | 'dismiss' | 'tomorrow' | 'week' | 'today' | 'reopen';
export type ReviewUndo = { sessionId: string; before: RecitationReviewWord; after: RecitationReviewWord };

export function selectReviews(items: ReviewHistoryItem[], filter: ReviewFilter, sort: ReviewSort, now = new Date()) {
  return items.filter((item) => filter === 'all' || (filter === 'today' ? item.state === 'open' && (!item.reviewAfter || Date.parse(item.reviewAfter) <= +now) : item.state === filter))
    .sort((a, b) => (sort === 'repeated' ? b.occurrences - a.occurrences : 0) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.key.localeCompare(b.key));
}

export function changeReview(session: RecitationSession, key: string, action: ReviewAction, now = new Date()): { session: RecitationSession; undo: ReviewUndo } | null {
  const before = session.reviewWords.find((word) => word.key === key);
  if (!before || session.kind !== 'recitation' || !Number.isFinite(+now)) return null;
  const at = now.toISOString();
  const after: RecitationReviewWord = { ...before, flaggedAt: before.flaggedAt || session.updatedAt, reviewUpdatedAt: at };
  if (action === 'dismiss' || action === 'reviewed' || action === 'reopen') {
    delete after.resolvedAt; delete after.dismissedAt; delete after.reviewAfter;
    if (action === 'dismiss') after.dismissedAt = at;
    else if (action === 'reviewed') after.resolvedAt = at;
    else after.flaggedAt = at;
  } else if (action === 'today') delete after.reviewAfter;
  else {
    const due = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (action === 'week' ? 7 : 1));
    after.reviewAfter = due.toISOString();
  }
  return { session: { ...session, updatedAt: at, reviewWords: session.reviewWords.map((word) => word.key === key ? after : { ...word, flaggedAt: word.flaggedAt || session.updatedAt }) }, undo: { sessionId: session.id, before: { ...before, flaggedAt: before.flaggedAt || session.updatedAt }, after } };
}

/** Undo only the review choice it created, preserving any newer flag or match. */
export function undoReview(session: RecitationSession, undo: ReviewUndo, now = new Date()): RecitationSession | null {
  const current = session.reviewWords.find((word) => word.key === undo.after.key);
  const same = current && [...new Set([...Object.keys(current), ...Object.keys(undo.after)])].every((field) => current[field as keyof RecitationReviewWord] === undo.after[field as keyof RecitationReviewWord]);
  if (session.id !== undo.sessionId || !same) return null;
  return { ...session, updatedAt: now.toISOString(), reviewWords: session.reviewWords.map((word) => word.key === undo.before.key ? { ...undo.before, reviewUpdatedAt: now.toISOString() } : word) };
}

function csvCell(value: string | number | boolean) {
  const text = String(value);
  // A downloaded spreadsheet must treat recognizer text as text, never a formula.
  const safe = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** Export validated, portable local data only; microphone recordings are not stored. */
export function createRecitationExport(sessions: RecitationSession[], format: 'json' | 'csv', now = new Date()) {
  const valid = sessions.map(validateRecitationSession).filter((session): session is RecitationSession => !!session);
  const stem = `quran-recitations-${localDayKey(now)}`;
  if (format === 'json') return { filename: `${stem}.json`, mime: 'application/json;charset=utf-8', content: JSON.stringify({ version: 1, exportedAt: now.toISOString(), sessions: valid, progress: getProgressStats(valid, [], now), reviews: getReviewHistory(valid, now) }, null, 2) };
  const columns = ['session_id', 'kind', 'started_at', 'status', 'listening_seconds', 'confirmed_words', 'word_key', 'suggestion', 'heard_text', 'review_state', 'review_after'];
  const rows: Array<Array<string | number | boolean>> = [columns];
  for (const session of valid) {
    const states = new Map(getReviewHistory([session], now).map((word) => [word.key, word.state]));
    const base = [session.id, session.kind, session.startedAt, session.status, session.durationSeconds, session.confirmedWordKeys.length];
    if (!session.reviewWords.length) rows.push([...base, '', '', '', '', '']);
    for (const word of session.reviewWords) rows.push([...base, word.key, word.issueKind || word.reason, word.heardText || '', session.kind === 'sample' ? 'sample' : states.get(word.key) || 'open', word.reviewAfter || '']);
  }
  return { filename: `${stem}.csv`, mime: 'text/csv;charset=utf-8', content: '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n' };
}

export function downloadRecitationExport(sessions: RecitationSession[], format: 'json' | 'csv') {
  const file = createRecitationExport(sessions, format);
  const url = URL.createObjectURL(new Blob([file.content], { type: file.mime }));
  const link = document.createElement('a');
  link.href = url; link.download = file.filename;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
