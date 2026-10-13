import { VERSE_WORD_COUNTS, PAGE_END_ORDINALS } from './quran-word-index.js';

/** Structural mirror of apps/web/app/app-model.ts ManualSession. Only these
 * fields participate in progress derivation. */
export interface ManualSession {
  id: string;
  duration: number; // minutes
  startVerse: string;
  endVerse: string;
  startedAt: string;
  memory: boolean;
}

/** Structural mirror of apps/web/app/home-pages.tsx SavedGoal. Extra web-only
 * fields (name etc.) are ignored here. */
export interface SavedGoal {
  id: string;
  action: 'memorize' | 'review' | 'recite';
  pages: number;
  frequency: number;
  unit?: 'pages' | 'verses';
  interval?: 'day' | 'week';
  range?: 'quran' | 'baqarah' | 'amma' | 'pages';
  firstPage?: number;
  lastPage?: number;
  startAt?: string;
  strict?: boolean;
  recitation?: boolean;
  offPlatform?: boolean;
}

export type RecitationReviewWord = {
  key: string; reason: 'skipped' | 'uncertain' | 'tashkeel'; flaggedAt?: string; resolvedAt?: string;
  dismissedAt?: string; reviewAfter?: string; reviewUpdatedAt?: string;
  issueKind?: 'skipped' | 'different' | 'extra'; heardText?: string;
};
export type ReviewHistoryItem = {
  key: string; reason: RecitationReviewWord['reason']; sessionId: string; updatedAt: string;
  state: 'open' | 'reviewed' | 'dismissed'; occurrences: number; reviewAfter?: string;
  issueKind?: RecitationReviewWord['issueKind']; heardText?: string;
};
export type RecitationSegment = {
  id: string; startedAt: string; endedAt: string | null; durationSeconds: number; confirmedWordKeys: string[];
  /** Absent on older v1 records, which retain their session-level mode. */
  memorization?: boolean; hintedWordKeys?: string[];
};
export type RecitationSession = {
  version: 1;
  id: string;
  kind: 'recitation' | 'sample';
  status: 'active' | 'paused' | 'completed' | 'interrupted';
  startedAt: string;
  updatedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  memorization: boolean;
  startWordKey: string;
  resumeWordKey: string | null;
  confirmedWordKeys: string[];
  reviewWords: RecitationReviewWord[];
  segments: RecitationSegment[];
  continuedFromId?: string;
};

export type ProgressDay = { date: string; durationSeconds: number; confirmedWords: number; completedVerses: number; sessions: number };
export type ProgressStats = {
  confirmedWords: number;
  recognizedWords: number;
  todayRecognizedWords: number;
  completedVerseKeys: string[];
  coveredVerseKeys: string[];
  completedPages: number[];
  memorizedVerseKeys: string[];
  completionPercent: number;
  memorizationPercent: number;
  durationSeconds: number;
  todayDurationSeconds: number;
  todayConfirmedWords: number;
  currentStreak: number;
  longestStreak: number;
  activeDays: string[];
  days: ProgressDay[];
  sessionCount: number;
  reviewQueue: Array<{ key: string; reason: 'skipped' | 'uncertain' | 'tashkeel'; sessionId: string; updatedAt: string }>;
};
export type GoalProgress = { value: number; target: number; percent: number; complete: boolean; periodStart: string; periodEnd: string; upcoming: boolean; unit: 'pages' | 'verses'; totalValue: number };

const verseStarts: number[][] = [];
const verseKeys: string[] = [];
const verseRanges: Array<{ key: string; first: number; last: number }> = [];
let wordTotal = 0;
for (let chapter = 0; chapter < VERSE_WORD_COUNTS.length; chapter++) {
  verseStarts[chapter] = [];
  for (let verse = 0; verse < VERSE_WORD_COUNTS[chapter].length; verse++) {
    const key = `${chapter + 1}:${verse + 1}`;
    verseStarts[chapter][verse] = wordTotal + 1;
    verseKeys.push(key);
    verseRanges.push({ key, first: wordTotal + 1, last: wordTotal + VERSE_WORD_COUNTS[chapter][verse] });
    wordTotal += VERSE_WORD_COUNTS[chapter][verse];
  }
}
export const QURAN_WORD_COUNT = wordTotal;
export const QURAN_VERSE_COUNT = verseKeys.length;

export function parseWordKey(key: string): { chapterId: number; verseId: number; position: number } | null {
  if (typeof key !== 'string' || !/^[1-9]\d*:[1-9]\d*:[1-9]\d*$/.test(key)) return null;
  const [chapterId, verseId, position] = key.split(':').map(Number);
  const count = VERSE_WORD_COUNTS[chapterId - 1]?.[verseId - 1];
  return count && position <= count ? { chapterId, verseId, position } : null;
}

function wordOrdinal(key: string): number | null {
  const word = parseWordKey(key);
  return word ? verseStarts[word.chapterId - 1][word.verseId - 1] + word.position - 1 : null;
}

function wordKeyAtOrdinal(ordinal: number): string | null {
  if (ordinal < 1 || ordinal > QURAN_WORD_COUNT) return null;
  let low = 0;
  let high = verseRanges.length - 1;
  while (low < high) { const middle = (low + high) >>> 1; if (verseRanges[middle].last < ordinal) low = middle + 1; else high = middle; }
  return `${verseRanges[low].key}:${ordinal - verseRanges[low].first + 1}`;
}

export function getNextWordKey(key: string): string | null {
  const word = parseWordKey(key);
  if (!word) return null;
  if (word.position < VERSE_WORD_COUNTS[word.chapterId - 1][word.verseId - 1]) return `${word.chapterId}:${word.verseId}:${word.position + 1}`;
  if (word.verseId < VERSE_WORD_COUNTS[word.chapterId - 1].length) return `${word.chapterId}:${word.verseId + 1}:1`;
  return word.chapterId < 114 ? `${word.chapterId + 1}:1:1` : null;
}

export function getWordPage(key: string): number | null {
  const ordinal = wordOrdinal(key);
  if (!ordinal) return null;
  let low = 0;
  let high = PAGE_END_ORDINALS.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (PAGE_END_ORDINALS[middle] < ordinal) low = middle + 1;
    else high = middle;
  }
  return low + 1;
}

export function compareWordKeys(a: string, b: string): number { return (wordOrdinal(a) ?? Infinity) - (wordOrdinal(b) ?? Infinity); }
export function getVerseWordKeys(key: string): string[] {
  const first = parseWordKey(`${key}:1`);
  return first ? Array.from({ length: VERSE_WORD_COUNTS[first.chapterId - 1][first.verseId - 1] }, (_, index) => `${key}:${index + 1}`) : [];
}
function uniqueWords(words: readonly string[]): string[] { return [...new Set(words.filter((key) => parseWordKey(key)))].sort(compareWordKeys); }
function coverage(words: Iterable<string>) {
  const valid = new Set(uniqueWords([...words]));
  const counts = new Map<string, number>();
  const pageCounts = new Map<number, number>();
  for (const key of valid) {
    const verse = key.slice(0, key.lastIndexOf(':'));
    counts.set(verse, (counts.get(verse) || 0) + 1);
    const page = getWordPage(key)!;
    pageCounts.set(page, (pageCounts.get(page) || 0) + 1);
  }
  const completedVerseKeys = [...counts].filter(([key, count]) => count === getVerseWordKeys(key).length).map(([key]) => key);
  const completedPages = [...pageCounts].filter(([page, count]) => count === PAGE_END_ORDINALS[page - 1] - (PAGE_END_ORDINALS[page - 2] || 0)).map(([page]) => page).sort((a, b) => a - b);
  return { confirmedWords: valid.size, completedVerseKeys, coveredVerseKeys: [...counts.keys()], completedPages };
}

export function getSessionStats(session: RecitationSession) {
  const { confirmedWords, completedVerseKeys, coveredVerseKeys } = coverage(session.confirmedWordKeys);
  return { confirmedWords, completedVerseKeys, coveredVerseKeys, reviewWords: new Set(session.reviewWords.filter((word) => !word.resolvedAt && !word.dismissedAt && parseWordKey(word.key)).map((word) => word.key)).size };
}

export function getSessionPracticeMode(session: RecitationSession): 'hidden' | 'visible' | 'mixed' {
  const modes = new Set(session.segments.map((segment) => segment.memorization ?? session.memorization));
  return modes.size > 1 ? 'mixed' : (modes.size ? modes.has(true) : session.memorization) ? 'hidden' : 'visible';
}

export function localDayKey(value: Date | string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function dayOrdinal(value: Date | string): number {
  const date = typeof value === 'string' ? new Date(value) : value;
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}
function localDateFromDay(key: string): Date { return new Date(`${key}T00:00:00`); }
function validDate(value: unknown): value is string { return typeof value === 'string' && value.length <= 64 && Number.isFinite(Date.parse(value)); }
function validId(value: unknown): value is string { return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(value); }
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function validWordList(value: unknown): value is string[] { return Array.isArray(value) && value.length <= QURAN_WORD_COUNT * 2 && value.every((key) => typeof key === 'string' && parseWordKey(key)); }

/** Reject malformed records rather than allowing damaged or invented keys into progress. */
export function validateRecitationSession(value: unknown): RecitationSession | null {
  if (!object(value) || value.version !== 1 || !validId(value.id) || !['recitation', 'sample'].includes(String(value.kind)) || !['active', 'paused', 'completed', 'interrupted'].includes(String(value.status))) return null;
  if (!validDate(value.startedAt) || !validDate(value.updatedAt) || Date.parse(value.updatedAt) < Date.parse(value.startedAt) || !(value.endedAt === null || validDate(value.endedAt))) return null;
  if (value.endedAt && Date.parse(value.endedAt as string) < Date.parse(value.startedAt)) return null;
  if (typeof value.memorization !== 'boolean' || typeof value.startWordKey !== 'string' || !parseWordKey(value.startWordKey) || !(value.resumeWordKey === null || typeof value.resumeWordKey === 'string' && parseWordKey(value.resumeWordKey))) return null;
  if (!Number.isFinite(value.durationSeconds) || Number(value.durationSeconds) < 0 || !validWordList(value.confirmedWordKeys) || !Array.isArray(value.reviewWords) || value.reviewWords.length > QURAN_WORD_COUNT || !Array.isArray(value.segments) || value.segments.length > 10000) return null;
  if (value.continuedFromId !== undefined && !validId(value.continuedFromId)) return null;
  const segments: RecitationSegment[] = [];
  const segmentIds = new Set<string>();
  for (const segment of value.segments) {
    if (!object(segment) || !validId(segment.id) || segmentIds.has(segment.id) || !validDate(segment.startedAt) || !(segment.endedAt === null || validDate(segment.endedAt)) || !validWordList(segment.confirmedWordKeys) || !Number.isFinite(segment.durationSeconds) || Number(segment.durationSeconds) < 0) return null;
    if (segment.memorization !== undefined && typeof segment.memorization !== 'boolean' || segment.hintedWordKeys !== undefined && !validWordList(segment.hintedWordKeys)) return null;
    const end = Date.parse((segment.endedAt as string | null) || value.updatedAt);
    const start = Date.parse(segment.startedAt);
    if (start < Date.parse(value.startedAt) || end < start || Number(segment.durationSeconds) > (end - start) / 1000 + 2) return null;
    segmentIds.add(segment.id);
    segments.push({ id: segment.id, startedAt: segment.startedAt, endedAt: segment.endedAt as string | null, durationSeconds: Number(segment.durationSeconds), confirmedWordKeys: uniqueWords(segment.confirmedWordKeys),
      ...(typeof segment.memorization === 'boolean' ? { memorization: segment.memorization } : {}),
      ...(Array.isArray(segment.hintedWordKeys) ? { hintedWordKeys: uniqueWords(segment.hintedWordKeys as string[]) } : {}) });
  }
  const reviewWords = new Map<string, RecitationReviewWord>();
  for (const word of value.reviewWords) {
    if (!object(word) || typeof word.key !== 'string' || !parseWordKey(word.key) || !['skipped', 'uncertain', 'tashkeel'].includes(String(word.reason)) || word.resolvedAt !== undefined && !validDate(word.resolvedAt) || word.flaggedAt !== undefined && !validDate(word.flaggedAt)) return null;
    if (['dismissedAt', 'reviewAfter', 'reviewUpdatedAt'].some((field) => word[field] !== undefined && !validDate(word[field]))) return null;
    if (word.issueKind !== undefined && !['skipped', 'different', 'extra'].includes(String(word.issueKind))) return null;
    if (word.heardText !== undefined && (typeof word.heardText !== 'string' || word.heardText.length > 500)) return null;
    const review: RecitationReviewWord = { key: word.key, reason: word.reason as RecitationReviewWord['reason'] };
    for (const field of ['flaggedAt', 'resolvedAt', 'dismissedAt', 'reviewAfter', 'reviewUpdatedAt'] as const) if (word[field]) review[field] = word[field] as string;
    if (word.issueKind) review.issueKind = word.issueKind as RecitationReviewWord['issueKind'];
    if (word.heardText !== undefined) review.heardText = word.heardText as string;
    reviewWords.set(word.key, review);
  }
  return {
    version: 1, id: value.id, kind: value.kind as RecitationSession['kind'], status: value.status as RecitationSession['status'],
    startedAt: value.startedAt, updatedAt: value.updatedAt, endedAt: value.endedAt as string | null,
    durationSeconds: segments.reduce((sum, segment) => sum + segment.durationSeconds, 0), memorization: value.memorization,
    startWordKey: value.startWordKey, resumeWordKey: value.resumeWordKey as string | null,
    confirmedWordKeys: uniqueWords([...value.confirmedWordKeys, ...segments.flatMap((segment) => segment.confirmedWordKeys)]), reviewWords: [...reviewWords.values()], segments,
    ...(value.continuedFromId ? { continuedFromId: value.continuedFromId as string } : {}),
  };
}

export function recoverInterruptedSession(session: RecitationSession): RecitationSession {
  if (session.status !== 'active') return session;
  return { ...session, status: 'interrupted', endedAt: session.updatedAt, segments: session.segments.map((segment) => segment.endedAt ? segment : { ...segment, endedAt: session.updatedAt }) };
}

function manualWords(session: ManualSession): string[] {
  if (!session || !validDate(session.startedAt) || !Number.isFinite(session.duration) || session.duration <= 0 || session.duration > 24 * 60 || typeof session.memory !== 'boolean') return [];
  const first = verseRanges.findIndex((verse) => verse.key === session.startVerse);
  const last = verseRanges.findIndex((verse) => verse.key === session.endVerse);
  if (first < 0 || last < first) return [];
  return verseKeys.slice(first, last + 1).flatMap(getVerseWordKeys);
}

type Activity = { id: string; at: string; until: string; durationSeconds: number; words: string[]; memoryWords: string[]; memorization: boolean; source: 'recitation' | 'manual' };
function activities(sessions: RecitationSession[], manualSessions: ManualSession[], now: Date): Activity[] {
  const result: Activity[] = [];
  const seen = new Set<string>();
  for (const session of sessions) {
    if (session.kind !== 'recitation' || !validDate(session.startedAt) || Date.parse(session.startedAt) > +now) continue;
    for (const segment of session.segments) {
      const id = `${session.id}:${segment.id}`;
      if (seen.has(id) || !validDate(segment.startedAt) || Date.parse(segment.startedAt) > +now) continue;
      seen.add(id);
      const until = segment.endedAt || session.updatedAt;
      const duration = Math.max(0, Math.min(segment.durationSeconds, (+now - Date.parse(segment.startedAt)) / 1000));
      const words = uniqueWords(segment.confirmedWordKeys);
      const memorization = segment.memorization ?? session.memorization;
      const hints = new Set(segment.hintedWordKeys || []);
      result.push({ id: session.id, at: segment.startedAt, until, durationSeconds: duration, words, memoryWords: memorization ? words.filter((key) => !hints.has(key)) : [], memorization, source: 'recitation' });
    }
  }
  for (const session of manualSessions) {
    if (!session || seen.has(`manual:${session.id}`) || !validDate(session.startedAt) || Date.parse(session.startedAt) > +now) continue;
    const words = manualWords(session);
    if (!words.length) continue;
    seen.add(`manual:${session.id}`);
    result.push({ id: `manual:${session.id}`, at: session.startedAt, until: session.startedAt, durationSeconds: session.duration * 60, words, memoryWords: session.memory ? words : [], memorization: session.memory, source: 'manual' });
  }
  return result;
}

/** Reviews remain separate from recitation evidence. Dismissal never confirms a word. */
export function getReviewHistory(sessions: RecitationSession[], now = new Date()): ReviewHistoryItem[] {
  const confirmations = new Map<string, number>();
  for (const item of activities(sessions, [], now)) for (const key of item.words) confirmations.set(key, Math.max(confirmations.get(key) || 0, Date.parse(item.at)));
  const groups = new Map<string, { latest: ReviewHistoryItem; sessions: Set<string>; resolved: number; dismissed: number }>();
  for (const session of sessions) {
    if (session.kind !== 'recitation' || Date.parse(session.startedAt) > +now) continue;
    for (const word of session.reviewWords) {
      const at = word.flaggedAt || session.updatedAt;
      if (!parseWordKey(word.key) || !validDate(at) || Date.parse(at) > +now) continue;
      const item: ReviewHistoryItem = { key: word.key, reason: word.reason, sessionId: session.id, updatedAt: at, state: 'open', occurrences: 1,
        ...(word.reviewAfter ? { reviewAfter: word.reviewAfter } : {}), ...(word.issueKind ? { issueKind: word.issueKind } : {}), ...(word.heardText ? { heardText: word.heardText } : {}) };
      const group = groups.get(word.key) || { latest: item, sessions: new Set<string>(), resolved: 0, dismissed: 0 };
      group.sessions.add(session.id);
      if (Date.parse(at) > Date.parse(group.latest.updatedAt)) group.latest = item;
      if (word.resolvedAt && Date.parse(word.resolvedAt) <= +now) group.resolved = Math.max(group.resolved, Date.parse(word.resolvedAt));
      if (word.dismissedAt && Date.parse(word.dismissedAt) <= +now) group.dismissed = Math.max(group.dismissed, Date.parse(word.dismissedAt));
      groups.set(word.key, group);
    }
  }
  return [...groups.values()].map(({ latest, sessions: flaggedSessions, resolved, dismissed }) => {
    const flagAt = Date.parse(latest.updatedAt);
    const confirmed = confirmations.get(latest.key) || 0;
    const reviewAt = Math.max(resolved >= flagAt ? resolved : 0, confirmed > flagAt ? confirmed : 0);
    const state: ReviewHistoryItem['state'] = dismissed >= flagAt && dismissed >= reviewAt ? 'dismissed' : reviewAt ? 'reviewed' : 'open';
    return { ...latest, state, occurrences: flaggedSessions.size };
  }).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || compareWordKeys(a.key, b.key));
}

export function getProgressStats(sessions: RecitationSession[], manualSessions: ManualSession[] = [], now = new Date()): ProgressStats {
  const items = activities(sessions, manualSessions, now);
  const all = coverage(items.flatMap((item) => item.words));
  const memorized = coverage(items.flatMap((item) => item.memoryWords));
  const daysMap = new Map<string, { duration: number; words: Set<string>; sessions: Set<string> }>();
  for (const item of items) {
    if (!item.durationSeconds && !item.words.length) continue;
    const key = localDayKey(item.at);
    const day = daysMap.get(key) || { duration: 0, words: new Set<string>(), sessions: new Set<string>() };
    day.duration += item.durationSeconds;
    item.words.forEach((word) => day.words.add(word));
    day.sessions.add(item.id);
    daysMap.set(key, day);
  }
  const days = [...daysMap].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => ({ date, durationSeconds: day.duration, confirmedWords: day.words.size, completedVerses: coverage(day.words).completedVerseKeys.length, sessions: day.sessions.size }));
  const activeDays = days.map((day) => day.date);
  const ordinals = activeDays.map((day) => dayOrdinal(localDateFromDay(day)));
  const todayOrdinal = dayOrdinal(now);
  let longestStreak = 0;
  let run = 0;
  for (let index = 0; index < ordinals.length; index++) { run = index > 0 && ordinals[index] === ordinals[index - 1] + 1 ? run + 1 : 1; longestStreak = Math.max(longestStreak, run); }
  const currentStreak = ordinals.length && ordinals[ordinals.length - 1] >= todayOrdinal - 1 ? run : 0;
  const reviewQueue = getReviewHistory(sessions, now).filter((word) => word.state === 'open');
  const today = days.find((day) => day.date === localDayKey(now));
  return { ...all, recognizedWords: new Set(items.filter((item) => item.source === 'recitation').flatMap((item) => item.words)).size, todayRecognizedWords: new Set(items.filter((item) => item.source === 'recitation' && localDayKey(item.at) === localDayKey(now)).flatMap((item) => item.words)).size,
    memorizedVerseKeys: memorized.completedVerseKeys, completionPercent: all.completedVerseKeys.length / QURAN_VERSE_COUNT * 100, memorizationPercent: memorized.completedVerseKeys.length / QURAN_VERSE_COUNT * 100,
    durationSeconds: items.reduce((sum, item) => sum + item.durationSeconds, 0), todayDurationSeconds: today?.durationSeconds || 0, todayConfirmedWords: today?.confirmedWords || 0,
    currentStreak, longestStreak, activeDays, days, sessionCount: new Set(items.filter((item) => item.durationSeconds || item.words.length).map((item) => item.id)).size, reviewQueue };
}

/** Calendar filtering uses individual microphone activations, never session creation time. */
export function getProgressStatsForPeriod(sessions: RecitationSession[], manualSessions: ManualSession[], from: Date, to = new Date()): ProgressStats {
  const selected = sessions.map((session) => {
    const segments = session.segments.filter((segment) => Date.parse(segment.startedAt) >= +from && Date.parse(segment.startedAt) <= +to);
    return { ...session, segments, confirmedWordKeys: uniqueWords(segments.flatMap((segment) => segment.confirmedWordKeys)), reviewWords: session.reviewWords.filter((word) => Date.parse(word.flaggedAt || session.updatedAt) >= +from && Date.parse(word.flaggedAt || session.updatedAt) <= +to) };
  }).filter((session) => session.segments.length > 0);
  return getProgressStats(selected, manualSessions.filter((session) => Date.parse(session.startedAt) >= +from && Date.parse(session.startedAt) <= +to), to);
}

export function getGoalProgress(goal: SavedGoal, sessions: RecitationSession[], manualSessions: ManualSession[] = [], now = new Date()): GoalProgress {
  const unit = goal.unit || 'pages';
  const target = Number.isFinite(goal.pages) && goal.pages > 0 ? goal.pages : 1;
  const anchor = goal.startAt && validDate(goal.startAt) ? new Date(goal.startAt) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const periodDays = Math.max(1, Math.min(365, Math.floor(goal.frequency || 1))) * (goal.interval === 'week' ? 7 : 1);
  const periodIndex = Math.max(0, Math.floor((dayOrdinal(now) - dayOrdinal(anchor)) / periodDays));
  const periodStart = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + periodIndex * periodDays);
  const periodEnd = new Date(periodStart.getFullYear(), periodStart.getMonth(), periodStart.getDate() + periodDays);
  const upcoming = +anchor > +now;
  const firstPage = goal.range === 'amma' ? 582 : goal.range === 'baqarah' ? 2 : goal.range === 'pages' ? Math.max(1, Math.min(604, goal.firstPage || 1)) : 1;
  const lastPage = goal.range === 'amma' ? 604 : goal.range === 'baqarah' ? 49 : goal.range === 'pages' ? Math.max(firstPage, Math.min(604, goal.lastPage || 604)) : 604;
  const inRange = (key: string) => {
    const word = parseWordKey(key);
    const page = getWordPage(key);
    return !!word && !!page && page >= firstPage && page <= lastPage && (goal.range !== 'baqarah' || word.chapterId === 2) && (goal.range !== 'amma' || word.chapterId >= 78);
  };
  let allItems = upcoming ? [] : activities(sessions, manualSessions, now).filter((item) => Date.parse(item.at) >= +anchor && (goal.action === 'recite' || item.memorization) && (item.source === 'manual' ? goal.offPlatform !== false : goal.recitation !== false))
    .map((item) => goal.action === 'recite' ? item : { ...item, words: item.memoryWords });
  if (goal.strict) {
    let next = wordKeyAtOrdinal((PAGE_END_ORDINALS[firstPage - 2] || 0) + 1);
    while (next && !inRange(next)) next = getNextWordKey(next);
    allItems = allItems.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((item) => {
      const accepted: string[] = [];
      for (const key of item.words) if (key === next && inRange(key)) { accepted.push(key); next = getNextWordKey(key); }
      return { ...item, words: accepted };
    });
  }
  const counted = (items: Activity[]) => {
    const result = coverage(items.flatMap((item) => item.words.filter(inRange)));
    return unit === 'verses' ? result.completedVerseKeys.length : result.completedPages.length;
  };
  const value = counted(allItems.filter((item) => Date.parse(item.at) >= +periodStart && Date.parse(item.at) < +periodEnd));
  return { value, target, percent: Math.min(100, value / target * 100), complete: value >= target, periodStart: localDayKey(periodStart), periodEnd: localDayKey(periodEnd), upcoming, unit, totalValue: counted(allItems) };
}

export const RECITATION_STORAGE_PREFIX = 'hifz-recitation-session-v1:';
export const RECITATION_ACTIVE_LEASE_MS = 30000;
export type SessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
export type SessionStoreSnapshot = { sessions: RecitationSession[]; ready: boolean; storageError: string | null; unsavedSessionIds: string[] };
type StoredRecord = { session: RecitationSession; owner: string };
type SessionTombstone = { version: 1; id: string; deleted: true; deletedAt: string };

/** Unsaved local work is evidence too. Reconcile it before comparing with disk. */
function mergeUnsavedSession(incoming: RecitationSession, pending: RecitationSession): RecitationSession {
  const newer = Date.parse(incoming.updatedAt) >= Date.parse(pending.updatedAt) ? incoming : pending;
  const segments = new Map(pending.segments.map((segment) => [segment.id, segment]));
  for (const segment of incoming.segments) {
    const previous = segments.get(segment.id);
    if (!previous) { segments.set(segment.id, segment); continue; }
    const base = newer === incoming ? segment : previous;
    const endedAt = segment.endedAt && previous.endedAt ? new Date(Math.max(Date.parse(segment.endedAt), Date.parse(previous.endedAt))).toISOString() : base.endedAt;
    segments.set(segment.id, { ...base, endedAt, durationSeconds: Math.max(segment.durationSeconds, previous.durationSeconds),
      confirmedWordKeys: uniqueWords([...segment.confirmedWordKeys, ...previous.confirmedWordKeys]),
      // A stale checkpoint cannot remove a hint or turn visible practice into memory practice.
      memorization: (segment.memorization ?? incoming.memorization) && (previous.memorization ?? pending.memorization),
      hintedWordKeys: uniqueWords([...(segment.hintedWordKeys || []), ...(previous.hintedWordKeys || [])]) });
  }
  const review = new Map(pending.reviewWords.map((word) => [word.key, word]));
  for (const word of incoming.reviewWords) {
    const previous = review.get(word.key);
    if (!previous) { review.set(word.key, word); continue; }
    // Old mounted journals may have no flag timestamp. Their later checkpoint
    // time is not a new recognition event: keep the known identity of this flag.
    const knownFlagAt = word.flaggedAt || previous.flaggedAt || new Date(Math.min(Date.parse(incoming.updatedAt), Date.parse(pending.updatedAt))).toISOString();
    const incomingWord = word.flaggedAt ? word : { ...word, flaggedAt: knownFlagAt };
    const pendingWord = previous.flaggedAt ? previous : { ...previous, flaggedAt: knownFlagAt };
    const flagAt = Date.parse(incomingWord.flaggedAt || knownFlagAt);
    const previousFlagAt = Date.parse(pendingWord.flaggedAt || knownFlagAt);
    if (flagAt !== previousFlagAt) { review.set(word.key, flagAt > previousFlagAt ? incomingWord : pendingWord); continue; }
    const choiceAt = Date.parse(incomingWord.reviewUpdatedAt || '1970-01-01');
    const previousChoiceAt = Date.parse(pendingWord.reviewUpdatedAt || '1970-01-01');
    const chosen = choiceAt > previousChoiceAt ? incomingWord : choiceAt < previousChoiceAt ? pendingWord : newer === incoming ? incomingWord : pendingWord;
    const resolution = Math.max(Date.parse(incomingWord.resolvedAt || '1970-01-01'), Date.parse(pendingWord.resolvedAt || '1970-01-01'));
    review.set(word.key, resolution > Math.max(choiceAt, previousChoiceAt) ? { ...chosen, resolvedAt: new Date(resolution).toISOString() } : chosen);
  }
  const mergedSegments = [...segments.values()].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  return { ...newer, confirmedWordKeys: uniqueWords([...incoming.confirmedWordKeys, ...pending.confirmedWordKeys]),
    segments: mergedSegments, durationSeconds: mergedSegments.reduce((sum, segment) => sum + segment.durationSeconds, 0), reviewWords: [...review.values()] };
}

/** One record per session: saving a session cannot overwrite another tab's history. */
export class RecitationSessionStore {
  private memory = new Map<string, RecitationSession>();
  private dirty = new Set<string>();
  private deleted = new Set<string>();
  private listeners = new Set<() => void>();
  private snapshot: SessionStoreSnapshot = { sessions: [], ready: false, storageError: null, unsavedSessionIds: [] };
  private storage: SessionStorage | null;
  private owner: string;
  private now: () => number;
  private revisions = new Map<string, string>();
  constructor(storage: SessionStorage | null, owner = 'local', now = () => Date.now()) { this.storage = storage; this.owner = owner; this.now = now; }
  configure(storage: SessionStorage | null, owner: string) { if (!this.snapshot.ready) { this.storage = storage; this.owner = owner; } }
  getSnapshot = () => this.snapshot;
  getSession = (id: string) => { const session = this.memory.get(id); return session ? structuredClone(session) : null; };
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(error: string | null = null) {
    const unsavedSessionIds = [...this.dirty];
    const pendingError = unsavedSessionIds.length ? `${unsavedSessionIds.length} session${unsavedSessionIds.length === 1 ? ' remains' : 's remain'} in memory and still need${unsavedSessionIds.length === 1 ? 's' : ''} saving. Keep this page open and retry saving.` : null;
    this.snapshot = { sessions: [...this.memory.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), ready: true, storageError: error || pendingError, unsavedSessionIds };
    this.listeners.forEach((listener) => listener());
  }
  private decode(raw: string | null): StoredRecord | null {
    if (!raw) return null;
    try { const parsed: unknown = JSON.parse(raw); const session = validateRecitationSession(object(parsed) && 'session' in parsed ? parsed.session : parsed); return session ? { session, owner: object(parsed) && typeof parsed.owner === 'string' ? parsed.owner : '' } : null; } catch { return null; }
  }
  private tombstone(raw: string | null): SessionTombstone | null {
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return object(parsed) && parsed.version === 1 && parsed.deleted === true && validId(parsed.id) && validDate(parsed.deletedAt)
        ? { version: 1, id: parsed.id, deleted: true, deletedAt: parsed.deletedAt } : null;
    } catch { return null; }
  }
  private liveForeign(record: StoredRecord) { return record.owner !== this.owner && record.session.status === 'active' && this.now() - Date.parse(record.session.updatedAt) < RECITATION_ACTIVE_LEASE_MS; }
  refreshLeases = () => {
    let changed = false;
    for (const [id, session] of this.memory) {
      const record = this.decode(this.revisions.get(id) || null);
      if (session.status === 'active' && record && record.owner !== this.owner && !this.liveForeign(record)) { this.memory.set(id, recoverInterruptedSession(session)); changed = true; }
    }
    if (changed) this.publish(this.snapshot.storageError);
  };
  initialize = () => {
    if (this.snapshot.ready) return;
    let damaged = 0;
    try {
      if (!this.storage) throw new Error('Storage unavailable');
      for (let index = 0; index < this.storage.length; index++) {
        const key = this.storage.key(index);
        if (!key?.startsWith(RECITATION_STORAGE_PREFIX)) continue;
        const raw = this.storage.getItem(key);
        const tombstone = this.tombstone(raw);
        if (tombstone && key === `${RECITATION_STORAGE_PREFIX}${tombstone.id}`) { this.deleted.add(tombstone.id); continue; }
        const record = this.decode(raw);
        if (!record || key !== `${RECITATION_STORAGE_PREFIX}${record.session.id}`) { damaged++; continue; }
        const recovered = record.owner === this.owner || !record.owner || !this.liveForeign(record) ? recoverInterruptedSession(record.session) : record.session;
        this.memory.set(recovered.id, recovered);
        if (raw) this.revisions.set(recovered.id, raw);
      }
      this.publish(damaged ? `${damaged} damaged saved session${damaged === 1 ? ' was' : 's were'} skipped. Other sessions are available.` : null);
    } catch { this.publish('Device storage is unavailable. Sessions remain in memory until you close this page.'); }
  };
  saveSession = (input: RecitationSession): boolean => this.persistSession(input, false);
  restoreSession = (input: RecitationSession): boolean => this.persistSession(input, true);
  retryUnsavedSessions = (): boolean => {
    for (const id of [...this.dirty]) { const session = this.memory.get(id); if (session) this.persistSession(session, false); }
    return this.dirty.size === 0;
  };
  private persistSession(input: RecitationSession, restoring: boolean): boolean {
    this.initialize();
    let session = validateRecitationSession(input);
    if (!session) { this.publish('This session could not be saved because some of its data is invalid.'); return false; }
    const pending = this.dirty.has(session.id) ? this.memory.get(session.id) : null;
    if (pending) {
      session = validateRecitationSession(mergeUnsavedSession(session, pending));
      if (!session) { this.publish('The pending session could not be combined safely. Your unsaved work remains in memory.'); return false; }
    }
    if (!restoring && this.deleted.has(session.id)) {
      this.publish('This session was removed. Start a new session, or use Undo immediately after removing it.');
      return false;
    }
    let error: string | null = null;
    try {
      if (!this.storage) throw new Error('Storage unavailable');
      const currentRaw = this.storage.getItem(`${RECITATION_STORAGE_PREFIX}${session.id}`);
      if (!restoring && (this.deleted.has(session.id) || this.tombstone(currentRaw)?.id === session.id)) {
        this.memory.delete(session.id);
        this.dirty.delete(session.id);
        this.deleted.add(session.id);
        this.publish('This session was removed. Start a new session, or use Undo immediately after removing it.');
        return false;
      }
      const current = this.decode(currentRaw);
      // A Reader journal may stay mounted while review choices change. Keep a
      // newer explicit choice when its older flag is checkpointed again.
      const currentReviews = new Map(current?.session.reviewWords.map((word) => [word.key, word]));
      if (current) session.reviewWords = session.reviewWords.map((word) => {
        const previous = currentReviews.get(word.key);
        if (!previous?.reviewUpdatedAt || Date.parse(previous.reviewUpdatedAt) <= Date.parse(word.reviewUpdatedAt || '1970-01-01') || word.flaggedAt && Date.parse(word.flaggedAt) > Date.parse(previous.flaggedAt || current.session.updatedAt)) return word;
        return { ...previous, ...(word.resolvedAt && Date.parse(word.resolvedAt) > Date.parse(previous.reviewUpdatedAt) ? { resolvedAt: word.resolvedAt } : {}) };
      });
      const incomingWords = new Set(session.confirmedWordKeys);
      const incomingSegments = new Map(session.segments.map((segment) => [segment.id, segment]));
      const losesEvidence = current && (Date.parse(session.updatedAt) < Date.parse(current.session.updatedAt) || current.session.confirmedWordKeys.some((key) => !incomingWords.has(key)) || current.session.segments.some((segment) => {
        const incoming = incomingSegments.get(segment.id);
        return !incoming || incoming.durationSeconds < segment.durationSeconds || segment.confirmedWordKeys.some((key) => !incoming.confirmedWordKeys.includes(key))
          || (segment.hintedWordKeys || []).some((key) => !(incoming.hintedWordKeys || []).includes(key))
          || (segment.memorization ?? current.session.memorization) === false && (incoming.memorization ?? session!.memorization) === true;
      }));
      // A hidden Reader in this very tab can retain an older journal. Ownership
      // alone does not make that journal current; confirmed evidence is monotonic.
      if (losesEvidence) { this.publish('A newer version of this session is already saved. Reopen it to continue without losing progress.'); return false; }
      if (current && current.owner !== this.owner && (this.liveForeign(current) || currentRaw !== this.revisions.get(session.id))) {
        this.publish('This session changed or is recording in another tab. Stop it there and reopen it here. If that tab closed, retry after 30 seconds.');
        return false;
      }
      const raw = JSON.stringify({ session, owner: this.owner });
      this.storage.setItem(`${RECITATION_STORAGE_PREFIX}${session.id}`, raw);
      this.revisions.set(session.id, raw);
      this.dirty.delete(session.id);
    } catch { this.dirty.add(session.id); error = 'Device storage is full or unavailable. This session remains in memory; free some space and try saving again.'; }
    this.deleted.delete(session.id);
    this.memory.set(session.id, session);
    this.publish(error);
    return !error;
  }
  removeSession = (id: string): boolean => {
    this.initialize();
    if (!validId(id)) return false;
    let error: string | null = null;
    try {
      if (!this.storage) throw new Error('Storage unavailable');
      const record = this.decode(this.storage.getItem(`${RECITATION_STORAGE_PREFIX}${id}`));
      if (record && this.liveForeign(record)) { this.publish('This session is recording in another tab. Stop it there before removing it, or retry after 30 seconds if that tab closed.'); return false; }
      // Replacing this single record is atomic: the session payload is erased,
      // while a content-free marker prevents stale Readers from recreating it.
      const tombstone: SessionTombstone = { version: 1, id, deleted: true, deletedAt: new Date(this.now()).toISOString() };
      this.storage.setItem(`${RECITATION_STORAGE_PREFIX}${id}`, JSON.stringify(tombstone));
      this.revisions.delete(id);
    } catch { error = 'The session could not be removed from device storage. Try again when storage is available.'; }
    if (!error) { this.memory.delete(id); this.dirty.delete(id); this.deleted.add(id); }
    this.publish(error);
    return !error;
  };
  /** Storage events contain the changed key; reread only that record and retain unsaved local work. */
  synchronize = (key: string | null) => {
    if (!this.snapshot.ready || key && !key.startsWith(RECITATION_STORAGE_PREFIX)) return;
    try {
      if (!this.storage) return;
      let warning = this.dirty.size ? this.snapshot.storageError : null;
      const ids = key ? [key.slice(RECITATION_STORAGE_PREFIX.length)] : [...this.memory.keys(), ...Array.from({ length: this.storage.length }, (_, index) => this.storage!.key(index)).filter((entry): entry is string => !!entry?.startsWith(RECITATION_STORAGE_PREFIX)).map((entry) => entry.slice(RECITATION_STORAGE_PREFIX.length))];
      for (const id of new Set(ids)) {
        const raw = this.storage.getItem(`${RECITATION_STORAGE_PREFIX}${id}`);
        const tombstone = this.tombstone(raw);
        if (tombstone?.id === id) { this.memory.delete(id); this.revisions.delete(id); this.dirty.delete(id); this.deleted.add(id); continue; }
        if (this.dirty.has(id)) continue;
        const record = this.decode(raw);
        if (raw && (!record || record.session.id !== id)) { warning = 'A damaged session update was skipped. Your other sessions are available.'; continue; }
        if (record) { this.memory.set(id, record.owner !== this.owner && !this.liveForeign(record) ? recoverInterruptedSession(record.session) : record.session); this.revisions.set(id, raw!); this.deleted.delete(id); }
        else { if (this.memory.has(id) || this.revisions.has(id)) this.deleted.add(id); this.memory.delete(id); this.revisions.delete(id); }
      }
      this.publish(warning);
    } catch { this.publish('Session changes from other tabs could not be read. Your current session remains available.'); }
  };
}
