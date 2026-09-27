import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { getProgressStats, getReviewHistory, validateRecitationSession, RecitationSessionStore } from '../app/recitation-sessions.ts';

const source = stripTypeScriptTypes(readFileSync(new URL('../app/review-management.ts', import.meta.url), 'utf8'))
  .replaceAll("'@hifz/recitation-core'", JSON.stringify(new URL('../../../packages/recitation-core/src/index.ts', import.meta.url).href));
const { changeReview, undoReview, selectReviews, createRecitationExport } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const date = (day, hour = 12) => new Date(2026, 8, day, hour);
const iso = (day, hour = 12) => date(day, hour).toISOString();
function session(id = 'one', day = 10, extra = {}) {
  return { version: 1, id, kind: 'recitation', status: 'paused', startedAt: iso(day), updatedAt: iso(day, 13), endedAt: iso(day, 13), durationSeconds: 0, memorization: true, startWordKey: '1:1:1', resumeWordKey: '1:1:1', confirmedWordKeys: [],
    segments: [], reviewWords: [{ key: '1:1:1', reason: 'uncertain', flaggedAt: iso(day, 13) }], ...extra };
}
class MemoryStorage {
  data = new Map();
  fail = false;
  get length() { return this.data.size; }
  key(index) { return [...this.data.keys()][index] ?? null; }
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) { if (this.fail) throw new Error('quota'); this.data.set(key, value); }
  removeItem(key) { this.data.delete(key); }
}

test('dismissing a false alert removes it from waiting words without earning reading progress, and undo restores it', () => {
  const before = session();
  const change = changeReview(before, '1:1:1', 'dismiss', date(11));
  assert.ok(validateRecitationSession(change.session));
  assert.equal(getReviewHistory([change.session], date(11, 20))[0].state, 'dismissed');
  const progress = getProgressStats([change.session], [], date(11, 20));
  assert.equal(progress.reviewQueue.length, 0);
  assert.equal(progress.recognizedWords, 0);
  assert.equal(progress.confirmedWords, 0);
  assert.equal(progress.completedVerseKeys.length, 0);
  assert.equal(progress.currentStreak, 0);
  assert.equal(change.session.reviewWords[0].resolvedAt, undefined);
  const restored = undoReview(change.session, change.undo, date(11, 13));
  assert.equal(getProgressStats([restored], [], date(11, 20)).reviewQueue.length, 1);
  assert.equal(before.reviewWords[0].dismissedAt, undefined);
});

test('repeat order counts distinct real sessions and retains reviewed and dismissed history', () => {
  const a = session('a', 9);
  const b = session('b', 10);
  const sample = session('sample', 11, { kind: 'sample' });
  const recent = session('recent', 11, { reviewWords: [{ key: '1:1:2', reason: 'skipped', flaggedAt: iso(11, 13) }] });
  const history = getReviewHistory([a, a, b, sample, recent], date(12));
  assert.equal(history.length, 2);
  assert.equal(selectReviews(history, 'open', 'recent', date(12))[0].key, '1:1:2');
  assert.equal(selectReviews(history, 'open', 'repeated', date(12))[0].key, '1:1:1');
  assert.equal(history.find((item) => item.key === '1:1:1').occurrences, 2);
  const reviewed = changeReview(recent, '1:1:2', 'reviewed', date(12)).session;
  const dismissed = changeReview(b, '1:1:1', 'dismiss', date(12)).session;
  const changed = getReviewHistory([a, dismissed, reviewed], date(12, 20));
  assert.equal(selectReviews(changed, 'reviewed', 'recent').length, 1);
  assert.equal(selectReviews(changed, 'dismissed', 'recent').length, 1);
  assert.equal(selectReviews(changed, 'all', 'recent').length, 2);
  assert.equal(selectReviews(changed, 'open', 'recent').length, 0);
});

test('review dates use local calendar days and a waiting word returns on its due day', () => {
  const postponed = changeReview(session(), '1:1:1', 'tomorrow', date(11, 23)).session;
  const history = getReviewHistory([postponed], date(11, 23));
  assert.equal(selectReviews(history, 'today', 'recent', date(11, 23)).length, 0);
  assert.equal(selectReviews(history, 'open', 'recent', date(11, 23)).length, 1);
  assert.equal(selectReviews(history, 'today', 'recent', date(12, 0)).length, 1);
  assert.equal(postponed.reviewWords[0].reviewAfter, iso(12, 0));
  const week = changeReview(postponed, '1:1:1', 'week', date(12)).session;
  assert.equal(week.reviewWords[0].reviewAfter, iso(19, 0));
  const today = changeReview(week, '1:1:1', 'today', date(12)).session;
  assert.equal(today.reviewWords[0].reviewAfter, undefined);
  assert.equal(selectReviews(getReviewHistory([today], date(12, 20)), 'today', 'recent', date(12, 20)).length, 1);
});

test('a new flag after dismissal returns and an actual later match is reviewed', () => {
  const dismissed = changeReview(session(), '1:1:1', 'dismiss', date(11)).session;
  assert.equal(getReviewHistory([dismissed, session('new', 12)], date(13))[0].state, 'open');
  const matched = session('matched', 12, { reviewWords: [], confirmedWordKeys: ['1:1:1'], segments: [{ id: 'match', startedAt: iso(12), endedAt: iso(12, 13), durationSeconds: 10, confirmedWordKeys: ['1:1:1'] }] });
  assert.equal(getReviewHistory([dismissed, matched], date(13))[0].state, 'reviewed');
  const reopened = changeReview(dismissed, '1:1:1', 'reopen', date(14)).session;
  assert.equal(getReviewHistory([reopened, matched], date(14, 20))[0].state, 'open');
  assert.equal(reopened.confirmedWordKeys.length, 0);
});

test('editing a legacy review preserves old flag times, including untouched words', () => {
  const legacy = session('legacy', 10, { reviewWords: [{ key: '1:1:1', reason: 'skipped' }, { key: '1:1:2', reason: 'uncertain' }] });
  const changed = changeReview(legacy, '1:1:1', 'reviewed', date(12)).session;
  assert.equal(changed.reviewWords[0].flaggedAt, legacy.updatedAt);
  assert.equal(changed.reviewWords[1].flaggedAt, legacy.updatedAt);
  assert.equal(getReviewHistory([changed], date(12, 20)).find((word) => word.key === '1:1:2').updatedAt, legacy.updatedAt);
  assert.ok(validateRecitationSession(legacy));
});

test('Undo keeps newer matches, new flags and later review choices intact', () => {
  const change = changeReview(session(), '1:1:1', 'dismiss', date(11));
  const matched = { ...change.session, reviewWords: [{ ...change.session.reviewWords[0], resolvedAt: iso(12) }] };
  assert.equal(undoReview(matched, change.undo, date(13)), null);
  const laterChoice = changeReview(change.session, '1:1:1', 'reopen', date(12));
  assert.equal(undoReview(laterChoice.session, change.undo, date(13)), null);
  assert.equal(undoReview({ ...change.session, id: 'different' }, change.undo, date(13)), null);
});

test('storage keeps a newer dismissal when a mounted reader saves an older review snapshot', () => {
  const storage = new MemoryStorage();
  const store = new RecitationSessionStore(storage, 'tab', () => +date(13));
  const initial = session();
  assert.equal(store.saveSession(initial), true);
  const change = changeReview(initial, '1:1:1', 'dismiss', date(11));
  assert.equal(store.saveSession(change.session), true);
  assert.equal(store.saveSession({ ...initial, updatedAt: iso(12) }), true);
  assert.equal(store.getSnapshot().sessions[0].reviewWords[0].dismissedAt, iso(11));
  const reopened = changeReview(store.getSnapshot().sessions[0], '1:1:1', 'reopen', date(13)).session;
  assert.equal(store.saveSession(reopened), true);
  assert.equal(store.getSnapshot().sessions[0].reviewWords[0].dismissedAt, undefined);
});

test('retrying a stale journal preserves newer unsaved dismissals, due dates and Undo choices', () => {
  for (const action of ['dismiss', 'tomorrow', 'reviewed']) {
    const storage = new MemoryStorage();
    const store = new RecitationSessionStore(storage, 'tab');
    const original = session(); store.saveSession(original);
    const oldJournal = { ...original, updatedAt: iso(11) };
    storage.fail = true;
    assert.equal(store.saveSession(oldJournal), false);
    const change = changeReview(store.getSession(original.id), '1:1:1', action, date(12));
    assert.equal(store.saveSession(change.session), false);
    storage.fail = false;
    assert.equal(store.saveSession(oldJournal), true);
    assert.deepEqual(store.getSession(original.id).reviewWords, change.session.reviewWords);
    assert.equal(store.getSession(original.id).updatedAt, iso(12));
    const newer = store.getSession(original.id);
    storage.fail = true;
    const undo = undoReview(newer, change.undo, date(13));
    assert.equal(store.saveSession(undo), false);
    storage.fail = false;
    assert.equal(store.saveSession(newer), true);
    assert.deepEqual(store.getSession(original.id).reviewWords, undo.reviewWords);
  }
});

test('a legacy reader checkpoint without a flag timestamp cannot undo a newer review choice', () => {
  const store = new RecitationSessionStore(new MemoryStorage());
  const initial = session('legacy', 10, { reviewWords: [{ key: '1:1:1', reason: 'skipped' }] });
  assert.equal(store.saveSession(initial), true);
  const changed = changeReview(initial, '1:1:1', 'dismiss', date(11)).session;
  assert.equal(store.saveSession(changed), true);
  assert.equal(store.saveSession({ ...initial, updatedAt: iso(12) }), true);
  assert.equal(store.getSnapshot().sessions[0].reviewWords[0].dismissedAt, iso(11));
});

test('a later legacy checkpoint cannot masquerade as a new flag and erase an unsaved review choice', () => {
  for (const action of ['dismiss', 'reviewed', 'tomorrow']) {
    const storage = new MemoryStorage();
    const store = new RecitationSessionStore(storage, 'tab');
    const initial = session('legacy', 10, { reviewWords: [{ key: '1:1:1', reason: 'skipped' }] });
    assert.equal(store.saveSession(initial), true);
    const choice = changeReview(initial, '1:1:1', action, date(11)).session;
    storage.fail = true;
    assert.equal(store.saveSession(choice), false);
    storage.fail = false;
    assert.equal(store.saveSession({ ...initial, updatedAt: iso(12) }), true);
    assert.deepEqual(store.getSession('legacy').reviewWords, choice.reviewWords);
    const reloaded = new RecitationSessionStore(storage); reloaded.initialize();
    assert.deepEqual(reloaded.getSession('legacy').reviewWords, choice.reviewWords);
  }
});

test('review additions survive reload; malformed optional data cannot enter saved progress', () => {
  const valid = session('metadata', 10, { reviewWords: [{ key: '1:1:1', reason: 'uncertain', flaggedAt: iso(10), issueKind: 'different', heardText: 'نُور', dismissedAt: iso(11), reviewAfter: iso(12), reviewUpdatedAt: iso(11) }] });
  assert.deepEqual(validateRecitationSession(valid).reviewWords, valid.reviewWords);
  for (const extra of [{ issueKind: 'invented' }, { heardText: 'x'.repeat(501) }, { dismissedAt: 'broken' }, { reviewAfter: {} }, { reviewUpdatedAt: Infinity }]) assert.equal(validateRecitationSession({ ...valid, reviewWords: [{ ...valid.reviewWords[0], ...extra }] }), null);
  const storage = new MemoryStorage();
  assert.equal(new RecitationSessionStore(storage).saveSession(valid), true);
  const reload = new RecitationSessionStore(storage); reload.initialize();
  assert.deepEqual(reload.getSnapshot().sessions[0].reviewWords, valid.reviewWords);
});

test('downloads contain portable session data and spreadsheet text cannot execute a formula', () => {
  const real = session('real', 10, { reviewWords: [{ key: '1:1:1', reason: 'uncertain', issueKind: 'extra', heardText: '=SUM(1,2)\n"extra"', flaggedAt: iso(10) }] });
  const json = createRecitationExport([real, session('sample', 10, { kind: 'sample' })], 'json', date(12));
  const saved = JSON.parse(json.content);
  assert.equal(saved.version, 1);
  assert.equal(saved.sessions.length, 2);
  assert.equal(saved.reviews.length, 1);
  assert.equal(saved.progress.confirmedWords, 0);
  assert.match(json.filename, /^quran-recitations-2026-09-12\.json$/);
  const csv = createRecitationExport([real], 'csv', date(12));
  assert.ok(csv.content.includes('"\'=SUM(1,2)\n""extra"""'));
  assert.ok(csv.content.includes('"extra"'));
  assert.equal(JSON.parse(createRecitationExport([{ ...real, id: '<invalid>' }], 'json', date(12)).content).sessions.length, 0);
});
