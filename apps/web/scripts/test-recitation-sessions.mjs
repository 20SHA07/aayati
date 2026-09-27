import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import {
  QURAN_WORD_COUNT, QURAN_VERSE_COUNT, parseWordKey, getNextWordKey, getWordPage,
  getVerseWordKeys, getSessionStats, getProgressStats, getProgressStatsForPeriod,
  getGoalProgress, validateRecitationSession, recoverInterruptedSession,
  RecitationSessionStore, RECITATION_STORAGE_PREFIX, localDayKey,
} from '../app/recitation-sessions.ts';

const day = (value, hour = 12) => new Date(2026, 8, value, hour);
const iso = (value, hour = 12) => day(value, hour).toISOString();
const firstVerse = getVerseWordKeys('1:1');
function session(id = 'one', words = firstVerse, date = 10, extra = {}) {
  const startedAt = iso(date);
  const endedAt = new Date(+day(date) + 60000).toISOString();
  return { version: 1, id, kind: 'recitation', status: 'paused', startedAt, updatedAt: endedAt, endedAt, durationSeconds: 60, memorization: true, startWordKey: words[0] || '1:1:1', resumeWordKey: getNextWordKey(words.at(-1) || '1:1:1'), confirmedWordKeys: words,
    reviewWords: [], segments: [{ id: `${id}-segment`, startedAt, endedAt, durationSeconds: 60, confirmedWordKeys: words }], ...extra };
}
const manual = (id = 'manual', date = 10, extra = {}) => ({ id, duration: 2, startVerse: '1:1', endVerse: '1:2', startedAt: iso(date), memory: true, ...extra });
const goal = (extra = {}) => ({ id: 'goal', name: 'Daily', action: 'recite', unit: 'verses', pages: 2, frequency: 1, startAt: iso(9, 0), ...extra });
class MemoryStorage {
  data = new Map(); fail = false;
  get length() { if (this.fail) throw new Error('blocked'); return this.data.size; }
  key(index) { return [...this.data.keys()][index] ?? null; }
  getItem(key) { if (this.fail) throw new Error('blocked'); return this.data.get(key) ?? null; }
  setItem(key, value) { if (this.fail) throw new Error('quota'); this.data.set(key, value); }
  removeItem(key) { if (this.fail) throw new Error('blocked'); this.data.delete(key); }
}

test('generated canonical index validates every page word, ignores markers and crosses all verse/chapter boundaries', () => {
  let count = 0;
  let previous = null;
  for (let page = 1; page <= 604; page++) {
    const data = JSON.parse(readFileSync(new URL(`../public/quran-pages-v1/${page}.json`, import.meta.url), 'utf8'));
    for (const word of data.words.filter((word) => word.charType === 'word')) {
      const key = `${word.chapterId}:${word.verseId}:${word.position}`;
      assert.equal(getWordPage(key), page);
      if (previous) assert.equal(getNextWordKey(previous), key);
      previous = key;
      count++;
    }
  }
  assert.equal(count, QURAN_WORD_COUNT);
  assert.equal(QURAN_VERSE_COUNT, 6236);
  assert.equal(getNextWordKey(previous), null);
  for (const invalid of ['0:1:1', '1:0:1', '1:1:0', '01:1:1', '1:1:5', '114:7:1', '115:1:1', '1:1:1:2', 'text']) assert.equal(parseWordKey(invalid), null);
});

test('partial words and repeat snapshots do not complete a verse or inflate counts', () => {
  const partial = session('partial', [...firstVerse.slice(0, 3), firstVerse[0]]);
  assert.deepEqual(getSessionStats(partial), { confirmedWords: 3, completedVerseKeys: [], coveredVerseKeys: ['1:1'], reviewWords: 0 });
  const stats = getProgressStats([session(), session('repeat')], [], day(10, 20));
  assert.equal(stats.confirmedWords, 4);
  assert.deepEqual(stats.completedVerseKeys, ['1:1']);
  assert.equal(stats.durationSeconds, 120);
});

test('page-end fragments and separately saved portions require every canonical verse word', () => {
  // This 604-page edition ends pages on verse boundaries. Confirming its final
  // word alone must still never be treated as completing the verse or the page.
  const longVerse = getVerseWordKeys('2:282');
  assert.ok(longVerse.length > 100);
  assert.equal(getSessionStats(session('partial', longVerse.slice(-5))).completedVerseKeys.length, 0);
  assert.deepEqual(getSessionStats(session('whole', longVerse)).completedVerseKeys, ['2:282']);
  const acrossSessions = getProgressStats([session('first-half', longVerse.slice(0, 50)), session('rest', longVerse.slice(50))], [], day(10, 20));
  assert.deepEqual(acrossSessions.completedVerseKeys, ['2:282']);
  const page1 = Array.from({ length: 7 }, (_, index) => getVerseWordKeys(`1:${index + 1}`)).flat();
  assert.deepEqual(getProgressStats([session('page', page1)], [], day(10, 20)).completedPages, [1]);
  assert.deepEqual(getProgressStats([session('page', page1.slice(1))], [], day(10, 20)).completedPages, []);
});

test('samples, future dates and duplicate segment ids never enter real statistics or streaks', () => {
  const actual = session();
  const stats = getProgressStats([actual, actual, session('sample', firstVerse, 10, { kind: 'sample' }), session('future', firstVerse, 11)], [manual('future-manual', 11)], day(10, 20));
  assert.equal(stats.sessionCount, 1);
  assert.equal(stats.confirmedWords, 4);
  assert.equal(stats.durationSeconds, 60);
  assert.equal(stats.currentStreak, 1);
  assert.deepEqual(stats.activeDays, [localDayKey(day(10))]);
});

test('resuming tomorrow counts only that activation duration and words on tomorrow', () => {
  const yesterday = session('one', firstVerse, 9);
  const today = session('two', getVerseWordKeys('1:2'), 10);
  const resumed = { ...yesterday, updatedAt: today.updatedAt, endedAt: today.endedAt, durationSeconds: 120, confirmedWordKeys: [...firstVerse, ...today.confirmedWordKeys], segments: [...yesterday.segments, ...today.segments] };
  const stats = getProgressStats([resumed], [], day(10, 20));
  assert.equal(stats.durationSeconds, 120);
  assert.equal(stats.todayDurationSeconds, 60);
  assert.equal(stats.todayConfirmedWords, 4);
  assert.equal(stats.currentStreak, 2);
  assert.equal(stats.sessionCount, 1);
  const todayOnly = getProgressStatsForPeriod([resumed], [], day(10, 0), day(10, 20));
  assert.deepEqual(todayOnly.completedVerseKeys, ['1:2']);
  assert.equal(todayOnly.durationSeconds, 60);
});

test('streaks use local calendar days and keep yesterday until today has ended', () => {
  const sessions = [session('a', firstVerse, 5), session('b', firstVerse, 6), session('c', firstVerse, 8), session('d', firstVerse, 9)];
  assert.equal(getProgressStats(sessions, [], day(10, 20)).currentStreak, 2);
  assert.equal(getProgressStats(sessions, [], day(11, 0)).currentStreak, 0);
  assert.equal(getProgressStats(sessions, [], day(10)).longestStreak, 2);
});

test('valid manually entered verse ranges participate without changing legacy records', () => {
  const legacy = manual();
  const before = structuredClone(legacy);
  const stats = getProgressStats([session()], [legacy, legacy, manual('reversed', 10, { startVerse: '1:7', endVerse: '1:1' }), manual('invalid', 10, { startVerse: '200:1' })], day(10, 20));
  assert.deepEqual(stats.completedVerseKeys, ['1:1', '1:2']);
  assert.equal(stats.durationSeconds, 180);
  assert.equal(stats.sessionCount, 2);
  assert.deepEqual(legacy, before);
});

test('review queue resolves only explicit resolution or a genuinely later real activation', () => {
  const flag = { key: '1:1:1', reason: 'skipped', flaggedAt: iso(9) };
  const flagged = session('flagged', [], 9, { reviewWords: [flag] });
  const old = session('older', firstVerse, 8, { updatedAt: iso(10), endedAt: iso(10) });
  assert.equal(getProgressStats([old, flagged], [], day(10, 20)).reviewQueue.length, 1);
  assert.equal(getProgressStats([flagged, session('same-time', firstVerse, 9)], [], day(10, 20)).reviewQueue.length, 1);
  assert.equal(getProgressStats([flagged, session('sample', firstVerse, 10, { kind: 'sample' })], [], day(10, 20)).reviewQueue.length, 1);
  assert.equal(getProgressStats([flagged, session('later', firstVerse, 10)], [], day(10, 20)).reviewQueue.length, 0);
  assert.equal(getProgressStats([{ ...flagged, reviewWords: [{ ...flag, resolvedAt: iso(10) }] }], [], day(10, 20)).reviewQueue.length, 0);
  const reflagged = session('new-flag', [], 10, { reviewWords: [{ ...flag, flaggedAt: iso(10) }] });
  assert.equal(getProgressStats([{ ...flagged, reviewWords: [{ ...flag, resolvedAt: iso(9, 13) }] }, reflagged], [], day(10, 20)).reviewQueue.length, 1);
});

test('goals respect period, source, memorization action, range and future start', () => {
  const real = session('real', firstVerse, 10, { memorization: false });
  assert.equal(getGoalProgress(goal(), [real], [manual()], day(10, 20)).value, 2);
  assert.equal(getGoalProgress(goal({ recitation: false, offPlatform: false }), [real], [manual()], day(10, 20)).value, 0);
  assert.equal(getGoalProgress(goal({ action: 'memorize', offPlatform: false }), [real], [], day(10, 20)).value, 0);
  assert.equal(getGoalProgress(goal({ action: 'review' }), [real], [manual()], day(10, 20)).value, 2);
  assert.equal(getGoalProgress(goal({ range: 'baqarah' }), [real], [manual()], day(10, 20)).value, 0);
  assert.equal(getGoalProgress(goal({ startAt: iso(11) }), [real], [manual()], day(10, 20)).upcoming, true);
  assert.equal(getGoalProgress(goal(), [session('yesterday', firstVerse, 9)], [], day(10, 20)).value, 0);
  assert.equal(getGoalProgress(goal({ interval: 'week' }), [session('yesterday', firstVerse, 9)], [], day(10, 20)).value, 1);
  assert.equal(getGoalProgress(goal({ startAt: iso(10, 13) }), [real], [manual()], day(10, 20)).value, 0);
  assert.equal(getGoalProgress(goal(), [session('sample', firstVerse, 10, { kind: 'sample' })], [], day(10, 20)).value, 0);
});

test('strict goals require earlier words before later passages and do not retroactively credit out-of-order recitation', () => {
  const laterFirst = session('later', getVerseWordKeys('1:2'), 9);
  const earlierSecond = session('earlier', firstVerse, 10);
  const result = getGoalProgress(goal({ strict: true, interval: 'week' }), [laterFirst, earlierSecond], [], day(10, 20));
  assert.equal(result.value, 1);
  assert.equal(result.totalValue, 1);
  const laterAgain = session('again', getVerseWordKeys('1:2'), 10, { startedAt: iso(10, 14), updatedAt: iso(10, 15), segments: [{ id: 'again-segment', startedAt: iso(10, 14), endedAt: iso(10, 15), durationSeconds: 60, confirmedWordKeys: getVerseWordKeys('1:2') }] });
  assert.equal(getGoalProgress(goal({ strict: true, interval: 'week' }), [laterFirst, earlierSecond, laterAgain], [], day(10, 20)).value, 2);
});

test('validation rejects corrupt values, derives duration and recovers interrupted sessions without downtime', () => {
  const active = session('active', [...firstVerse, ...firstVerse], 9, { status: 'active', endedAt: null, durationSeconds: 900 });
  active.segments[0].endedAt = null;
  const normalized = validateRecitationSession(active);
  assert.ok(normalized);
  assert.equal(normalized.durationSeconds, 60);
  assert.equal(normalized.confirmedWordKeys.length, 4);
  const recovered = recoverInterruptedSession(normalized);
  assert.equal(recovered.status, 'interrupted');
  assert.equal(recovered.durationSeconds, 60);
  assert.equal(recovered.segments[0].endedAt, active.updatedAt);
  for (const corrupt of [null, {}, { ...active, version: 2 }, { ...active, id: '../bad' }, { ...active, resumeWordKey: '1:1:999' }, { ...active, startedAt: 'yesterday' }, { ...active, durationSeconds: Infinity }, { ...active, confirmedWordKeys: ['1:1:999'] }, { ...active, segments: [{ ...active.segments[0], durationSeconds: 99999 }] }, { ...active, segments: [active.segments[0], active.segments[0]] }]) assert.equal(validateRecitationSession(corrupt), null);
  assert.ok(validateRecitationSession(session('draft', [], 10, { segments: [], durationSeconds: 0 })));
});

test('one-record storage tolerates corruption and never changes manual session data', () => {
  const storage = new MemoryStorage();
  storage.setItem('hifz-manual-sessions-v1', '["legacy"]');
  storage.setItem(`${RECITATION_STORAGE_PREFIX}broken`, '{broken');
  const store = new RecitationSessionStore(storage, 'tab-one');
  store.initialize();
  assert.match(store.getSnapshot().storageError, /damaged/);
  assert.equal(store.saveSession(session()), true);
  assert.equal(storage.getItem('hifz-manual-sessions-v1'), '["legacy"]');
  assert.equal(store.getSnapshot().sessions.length, 1);
  storage.setItem(`${RECITATION_STORAGE_PREFIX}one`, '{damaged-change');
  store.synchronize(`${RECITATION_STORAGE_PREFIX}one`);
  assert.equal(store.getSnapshot().sessions.length, 1);
  assert.match(store.getSnapshot().storageError, /damaged/);
  assert.equal(store.removeSession('one'), true);
  assert.equal(storage.getItem('hifz-manual-sessions-v1'), '["legacy"]');
});

test('quota failures keep recoverable memory state and successful retry persists it', () => {
  const storage = new MemoryStorage();
  const store = new RecitationSessionStore(storage, 'tab');
  store.initialize();
  storage.fail = true;
  assert.equal(store.saveSession(session()), false);
  assert.equal(store.getSnapshot().sessions.length, 1);
  assert.match(store.getSnapshot().storageError, /memory/);
  assert.equal(store.removeSession('one'), false);
  assert.equal(store.getSnapshot().sessions.length, 1);
  storage.fail = false;
  assert.equal(store.saveSession(store.getSnapshot().sessions[0]), true);
  assert.equal(store.getSnapshot().storageError, null);
  assert.ok(storage.getItem(`${RECITATION_STORAGE_PREFIX}one`));
});

test('successful unrelated saves and removals retain pending warnings until retry-all saves every record', () => {
  const storage = new MemoryStorage();
  const store = new RecitationSessionStore(storage, 'tab');
  store.saveSession(session('one', []));
  storage.fail = true;
  assert.equal(store.saveSession(session('one', firstVerse)), false);
  storage.fail = false;
  assert.equal(store.saveSession(session('two')), true);
  assert.match(store.getSnapshot().storageError, /memory/);
  assert.deepEqual(store.getSnapshot().unsavedSessionIds, ['one']);
  assert.equal(store.removeSession('two'), true);
  assert.match(store.getSnapshot().storageError, /memory/);
  const copy = store.getSession('one'); copy.confirmedWordKeys.length = 0;
  assert.equal(store.getSession('one').confirmedWordKeys.length, firstVerse.length);
  assert.equal(store.retryUnsavedSessions(), true);
  assert.deepEqual(store.getSnapshot().unsavedSessionIds, []);
  assert.equal(store.getSnapshot().storageError, null);
  const reloaded = new RecitationSessionStore(storage, 'new'); reloaded.initialize();
  assert.deepEqual(reloaded.getSession('one').confirmedWordKeys, firstVerse);
});

test('an old checkpoint cannot overwrite newer unsaved evidence or erase per-segment hints', () => {
  const storage = new MemoryStorage();
  const store = new RecitationSessionStore(storage, 'tab');
  const original = session('one', firstVerse.slice(0, 1));
  store.saveSession(original);
  const pending = { ...session('one', firstVerse), updatedAt: iso(10, 14), segments: [{ ...original.segments[0], confirmedWordKeys: firstVerse, memorization: false, hintedWordKeys: ['1:1:2'] }] };
  storage.fail = true;
  assert.equal(store.saveSession(pending), false);
  storage.fail = false;
  assert.equal(store.saveSession(original), true);
  const accepted = store.getSession('one');
  assert.deepEqual(accepted.confirmedWordKeys, firstVerse);
  assert.equal(accepted.updatedAt, pending.updatedAt);
  assert.equal(accepted.segments[0].memorization, false);
  assert.deepEqual(accepted.segments[0].hintedWordKeys, ['1:1:2']);
  assert.equal(store.saveSession({ ...accepted, segments: [{ ...accepted.segments[0], hintedWordKeys: [] }] }), false);
  assert.equal(store.saveSession({ ...accepted, segments: [{ ...accepted.segments[0], memorization: true }] }), false);
});

test('legacy v1 mode stays compatible and new segments validate mode and hints', () => {
  const legacy = validateRecitationSession(session());
  assert.equal(legacy.segments[0].memorization, undefined);
  assert.deepEqual(getProgressStats([legacy], [], day(10, 20)).memorizedVerseKeys, ['1:1']);
  for (const patch of [{ memorization: 'yes' }, { hintedWordKeys: ['bad'] }, { hintedWordKeys: null }]) {
    assert.equal(validateRecitationSession({ ...legacy, segments: [{ ...legacy.segments[0], ...patch }] }), null);
  }
  const hinted = validateRecitationSession({ ...legacy, segments: [{ ...legacy.segments[0], memorization: true, hintedWordKeys: ['1:1:2', '1:1:2'] }] });
  assert.deepEqual(hinted.segments[0].hintedWordKeys, ['1:1:2']);
  assert.equal(getGoalProgress(goal({ action: 'memorize' }), [hinted], [], day(10, 20)).value, 0);
  assert.equal(getGoalProgress(goal({ action: 'review' }), [hinted], [], day(10, 20)).value, 0);
  assert.equal(getGoalProgress(goal({ action: 'recite' }), [hinted], [], day(10, 20)).value, 1);
  const visible = { ...legacy, segments: [{ ...legacy.segments[0], memorization: false }] };
  assert.deepEqual(getProgressStats([visible], [], day(10, 20)).memorizedVerseKeys, []);
});

test('cross-tab synchronization merges independent records and rejects competing active writers', () => {
  const storage = new MemoryStorage();
  const a = new RecitationSessionStore(storage, 'a', () => +day(10) + 60000);
  const b = new RecitationSessionStore(storage, 'b', () => +day(10) + 60000);
  a.initialize(); b.initialize();
  a.saveSession(session('first', firstVerse, 10, { status: 'active', endedAt: null }));
  b.saveSession(session('second'));
  a.synchronize(`${RECITATION_STORAGE_PREFIX}second`);
  b.synchronize(`${RECITATION_STORAGE_PREFIX}first`);
  assert.equal(a.getSnapshot().sessions.length, 2);
  assert.equal(b.getSnapshot().sessions.length, 2);
  assert.equal(b.saveSession({ ...b.getSnapshot().sessions.find((item) => item.id === 'first'), status: 'paused' }), false);
  assert.match(b.getSnapshot().storageError, /another tab/);
  assert.equal(b.removeSession('first'), false);
  a.saveSession(session('first'));
  b.synchronize(`${RECITATION_STORAGE_PREFIX}first`);
  assert.equal(b.saveSession({ ...b.getSnapshot().sessions.find((item) => item.id === 'first'), status: 'active' }), true);
  const reloaded = new RecitationSessionStore(storage, 'b');
  reloaded.initialize();
  assert.equal(reloaded.getSnapshot().sessions.find((item) => item.id === 'first').status, 'interrupted');
  a.removeSession('second');
  b.synchronize(`${RECITATION_STORAGE_PREFIX}second`);
  assert.equal(b.getSnapshot().sessions.length, 1);
});

test('separate documents with copied sessionStorage do not share a recording writer identity', () => {
  const storage = new MemoryStorage();
  const hookSource = stripTypeScriptTypes(readFileSync(new URL('../app/use-recitation-sessions.ts', import.meta.url), 'utf8'))
    .replace("import { useEffect, useSyncExternalStore } from 'react';", 'const { useEffect, useSyncExternalStore } = testReact;')
    .replace(/^import .*from '\.\/recitation-sessions';\r?$/m, '')
    .replace('export function useRecitationSessions()', 'function useRecitationSessions()') + '\nglobalThis.readHook = useRecitationSessions;';
  function documentHook(id) {
    const context = { RecitationSessionStore, crypto: { randomUUID: () => id },
      testReact: { useEffect: (effect) => effect(), useSyncExternalStore: (_subscribe, get) => get() },
      window: { localStorage: storage, sessionStorage: { getItem: () => 'copied-owner-token', setItem() {} }, setInterval: () => 1, clearInterval() {}, addEventListener() {}, removeEventListener() {} } };
    vm.runInNewContext(hookSource, context);
    context.readHook();
    return context.readHook();
  }
  const first = documentHook('a');
  const at = new Date().toISOString();
  const active = { ...session('live', []), startedAt: at, updatedAt: at, endedAt: null, status: 'active', segments: [], durationSeconds: 0 };
  assert.equal(first.saveSession(active), true);
  const second = documentHook('b');
  assert.equal(second.getSession('live').status, 'active');
  assert.equal(second.saveSession({ ...active, status: 'paused' }), false);
  assert.equal(second.removeSession('live'), false);
});

test('a crashed foreign tab lease expires without adding downtime and the session can then resume', () => {
  const storage = new MemoryStorage();
  let clock = +day(10) + 60000;
  const a = new RecitationSessionStore(storage, 'a', () => clock);
  a.saveSession(session('active', firstVerse, 10, { status: 'active', endedAt: null }));
  const b = new RecitationSessionStore(storage, 'b', () => clock);
  b.initialize();
  assert.equal(b.getSnapshot().sessions[0].status, 'active');
  assert.equal(b.saveSession({ ...b.getSnapshot().sessions[0], status: 'paused' }), false);
  clock += 31000;
  b.refreshLeases();
  assert.equal(b.getSnapshot().sessions[0].status, 'interrupted');
  assert.equal(b.getSnapshot().sessions[0].durationSeconds, 60);
  assert.equal(b.saveSession({ ...b.getSnapshot().sessions[0], status: 'paused' }), true);
  const c = new RecitationSessionStore(storage, 'c', () => clock);
  c.initialize();
  assert.equal(c.getSnapshot().sessions[0].status, 'paused');
});

test('unsaved local changes survive unrelated storage events and manual review resolution can be undone', () => {
  const storage = new MemoryStorage();
  const store = new RecitationSessionStore(storage, 'a');
  store.initialize();
  const flagged = session('flagged', [], 10, { reviewWords: [{ key: '1:1:1', reason: 'uncertain', flaggedAt: iso(10) }] });
  store.saveSession(flagged);
  const resolved = { ...flagged, reviewWords: [{ ...flagged.reviewWords[0], resolvedAt: iso(10, 13) }] };
  assert.equal(store.saveSession(resolved), true);
  assert.equal(store.saveSession(flagged), true);
  assert.equal(store.getSnapshot().sessions[0].reviewWords[0].resolvedAt, undefined);
  storage.fail = true;
  store.saveSession(session('unsaved'));
  storage.fail = false;
  store.synchronize(null);
  assert.equal(store.getSnapshot().sessions.length, 2);
  assert.match(store.getSnapshot().storageError, /memory/);
});

test('an older hidden Reader in the same tab cannot overwrite resumed confirmations or segment duration', () => {
  const storage = new MemoryStorage();
  const store = new RecitationSessionStore(storage, 'same-tab');
  const original = session('shared');
  assert.equal(store.saveSession(original), true);
  const resumed = session('resumed', getVerseWordKeys('1:2'), 11);
  const latest = { ...original, updatedAt: resumed.updatedAt, endedAt: resumed.endedAt, confirmedWordKeys: [...original.confirmedWordKeys, ...resumed.confirmedWordKeys], segments: [...original.segments, ...resumed.segments], durationSeconds: 120 };
  assert.equal(store.saveSession(latest), true);
  assert.equal(store.saveSession(original), false);
  assert.match(store.getSnapshot().storageError, /newer version/);
  assert.equal(store.getSnapshot().sessions[0].confirmedWordKeys.length, 8);
  assert.equal(store.getSnapshot().sessions[0].durationSeconds, 120);
  assert.equal(store.saveSession({ ...latest, segments: latest.segments.map((segment) => ({ ...segment, durationSeconds: 1 })) }), false);
  assert.equal(store.saveSession({ ...latest, segments: latest.segments.map((segment) => ({ ...segment, confirmedWordKeys: [] })) }), false);
  // Explicit review resolution and undo are metadata edits, not lost evidence.
  const review = { key: '1:3:1', reason: 'uncertain', flaggedAt: latest.updatedAt };
  assert.equal(store.saveSession({ ...latest, reviewWords: [{ ...review, resolvedAt: latest.updatedAt }] }), true);
  assert.equal(store.saveSession({ ...latest, reviewWords: [review] }), true);
  assert.equal(store.getSnapshot().sessions[0].reviewWords[0].resolvedAt, undefined);
});

test('deletion tombstones erase payloads and reject stale checkpoints even without a storage event', () => {
  const storage = new MemoryStorage();
  const a = new RecitationSessionStore(storage, 'a');
  const original = session('deleted');
  a.saveSession(original);
  const b = new RecitationSessionStore(storage, 'b');
  b.initialize();
  assert.equal(a.removeSession(original.id), true);
  const raw = storage.getItem(`${RECITATION_STORAGE_PREFIX}${original.id}`);
  const tombstone = JSON.parse(raw);
  assert.deepEqual(Object.keys(tombstone).sort(), ['deleted', 'deletedAt', 'id', 'version']);
  assert.equal(tombstone.deleted, true);
  assert.equal(raw.includes('confirmedWordKeys'), false);
  // b intentionally misses the deletion event and tries its old Reader journal.
  assert.equal(b.saveSession({ ...original, updatedAt: iso(11) }), false);
  assert.equal(b.getSnapshot().sessions.length, 0);
  assert.match(b.getSnapshot().storageError, /removed/);
  const reloaded = new RecitationSessionStore(storage, 'new-tab');
  reloaded.initialize();
  assert.equal(reloaded.getSnapshot().sessions.length, 0);
  assert.equal(reloaded.getSnapshot().storageError, null);
  assert.equal(reloaded.saveSession(original), false);
  // Undo is a distinct action; ordinary saves cannot silently undo deletion.
  assert.equal(a.restoreSession(original), true);
  b.synchronize(`${RECITATION_STORAGE_PREFIX}${original.id}`);
  assert.equal(b.getSnapshot().sessions.length, 1);
  assert.equal(b.saveSession(original), true);
  assert.equal(b.getSnapshot().sessions[0].confirmedWordKeys.length, 4);
});

test('a failed tombstone write keeps the existing payload and in-memory record', () => {
  const storage = new MemoryStorage();
  const store = new RecitationSessionStore(storage, 'a');
  const original = session('keep');
  store.saveSession(original);
  const saved = storage.getItem(`${RECITATION_STORAGE_PREFIX}${original.id}`);
  storage.fail = true;
  assert.equal(store.removeSession(original.id), false);
  assert.equal(store.getSnapshot().sessions.length, 1);
  storage.fail = false;
  assert.equal(storage.getItem(`${RECITATION_STORAGE_PREFIX}${original.id}`), saved);
  assert.equal(store.removeSession(original.id), true);
  assert.equal(store.getSnapshot().sessions.length, 0);
});
