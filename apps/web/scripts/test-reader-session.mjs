// Exercises the real journal, aligner, canonical Quran index, and storage validator.
// Run: node --experimental-strip-types --test scripts/test-reader-session.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { QuranTranscriptAligner } from '../../../packages/recitation-core/src/recitation-alignment.ts';
import { validateRecitationSession, recoverInterruptedSession, getProgressStats, getSessionPracticeMode, getVerseWordKeys } from '../app/recitation-sessions.ts';
import { ReaderSessionJournal, getRecitationResumeWordKey } from '../../../packages/recitation-core/src/reader-session.ts';
const page = JSON.parse(readFileSync(new URL('../public/quran-pages-v1/1.json', import.meta.url), 'utf8'));
const words = page.words.filter((word) => word.charType === 'word');
const base = new Date(2026, 8, 10, 12, 0, 0);
const clock = (seconds, at = base) => ({ iso: new Date(+at + seconds * 1000).toISOString(), monotonicMs: seconds * 1000 });
const options = (extra = {}) => ({ sessionId: 'recitation-one', segmentId: 'segment-one', kind: 'recitation', wordKey: '1:1:1', memorization: true, resume: false, ...extra });
const snapshot = (matched, extra = {}) => ({ utteranceId: 'one', confirmedWordKeys: matched, tentativeWordKeys: [], matchedWordKeys: matched, activeWordKey: matched.at(-1) ?? null, partialWordKey: null, nextWordKey: '1:1:3', blockedWordKey: null, skippedWordKeys: [], ignoredTokenCount: 0, uncertain: false, ...extra });
function valid(session) { assert.ok(validateRecitationSession(session), 'journal output must pass the actual durable storage validator'); return session; }

test('resuming with visible words preserves old hidden practice without giving visible words memory credit', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  journal.recordFinal(snapshot(getVerseWordKeys('1:1'), { nextWordKey: '1:2:1' }), clock(4));
  journal.checkpoint('paused', clock(5));
  journal.begin(options({ segmentId: 'visible', resume: true, memorization: false, wordKey: '1:2:1' }), clock(6));
  journal.recordFinal(snapshot(getVerseWordKeys('1:2'), { nextWordKey: '1:3:1' }), clock(10));
  const saved = valid(journal.checkpoint('paused', clock(11)));
  assert.deepEqual(saved.segments.map((segment) => segment.memorization), [true, false]);
  assert.equal(getSessionPracticeMode(saved), 'mixed');
  const stats = getProgressStats([saved], [], new Date(clock(12).iso));
  assert.deepEqual(stats.completedVerseKeys, ['1:1', '1:2']);
  assert.deepEqual(stats.memorizedVerseKeys, ['1:1']);
});

test('hints before and during listening survive saving but cannot complete unaided memory coverage', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options({ hintedWordKeys: ['1:1:1'] }), clock(0));
  journal.recordHints(['1:1:2', '1:1:2', 'bad:key']);
  journal.recordFinal(snapshot(getVerseWordKeys('1:1'), { nextWordKey: '1:2:1' }), clock(4));
  const saved = valid(journal.checkpoint('paused', clock(5)));
  assert.deepEqual(saved.segments[0].hintedWordKeys, ['1:1:1', '1:1:2']);
  assert.equal(getProgressStats([saved], [], new Date(clock(6).iso)).confirmedWords, 4);
  assert.deepEqual(getProgressStats([saved], [], new Date(clock(6).iso)).memorizedVerseKeys, []);
  journal.recordHints(['1:1:3']);
  assert.deepEqual(journal.getSnapshot().segments[0].hintedWordKeys, ['1:1:1', '1:1:2'], 'hints revealed while paused belong to the next activation');
  journal.begin(options({ segmentId: 'without-hints', resume: true }), clock(7));
  journal.recordFinal(snapshot(getVerseWordKeys('1:1')), clock(10));
  assert.deepEqual(getProgressStats([valid(journal.checkpoint('paused', clock(11)))], [], new Date(clock(12).iso)).memorizedVerseKeys, ['1:1']);
});

test('continuous midnight splits retain hidden mode and visible hint evidence', () => {
  const at = new Date(2026, 8, 10, 23, 59, 58);
  const journal = new ReaderSessionJournal();
  journal.begin(options({ hintedWordKeys: ['1:1:1'] }), clock(0, at));
  const saved = valid(journal.recordFinal(snapshot(getVerseWordKeys('1:1')), clock(4, at)));
  assert.equal(saved.segments.length, 2);
  assert.deepEqual(saved.segments.map((segment) => segment.memorization), [true, true]);
  assert.deepEqual(saved.segments.map((segment) => segment.hintedWordKeys), [['1:1:1'], ['1:1:1']]);
  assert.deepEqual(getProgressStats([saved], [], new Date(clock(5, at).iso)).memorizedVerseKeys, []);
});

test('preparing and cancelling permission has no listening segment or progress', () => {
  const journal = new ReaderSessionJournal();
  const draft = valid(journal.prepare({ id: 'draft-one', kind: 'recitation', wordKey: '1:1:1', memorization: true }, clock(0)));
  assert.equal(draft.status, 'paused');
  assert.equal(draft.durationSeconds, 0);
  assert.deepEqual(draft.segments, []);
  assert.equal(journal.isListening, false);
  journal.restore(null);
  assert.equal(journal.getSnapshot(), null);
});

test('detecting the starting phrase preserves the live clock, identity, mode, and hints', () => {
  const journal = new ReaderSessionJournal();
  const initial = journal.begin(options({ hintedWordKeys: ['1:1:1', '112:1:1'] }), clock(0));
  const located = valid(journal.locateStart('112:1:1', clock(3)));
  assert.equal(located.id, initial.id);
  assert.equal(located.startedAt, initial.startedAt);
  assert.equal(located.status, 'active');
  assert.equal(located.startWordKey, '112:1:1');
  assert.equal(located.resumeWordKey, '112:1:1');
  assert.equal(located.durationSeconds, 3);
  assert.equal(journal.isListening, true);
  assert.deepEqual(located.segments[0], { ...initial.segments[0], durationSeconds: 3 });
  assert.deepEqual(located.confirmedWordKeys, []);
  const heard = getVerseWordKeys('112:1');
  journal.recordFinal(snapshot(heard, { nextWordKey: '112:2:1' }), clock(5));
  const saved = valid(journal.checkpoint('paused', clock(7)));
  assert.equal(saved.durationSeconds, 7, 'searching and following share one uninterrupted clock');
  assert.deepEqual(saved.confirmedWordKeys, heard);
  assert.equal(saved.resumeWordKey, '112:2:1');
  assert.equal(getProgressStats([saved], [], new Date(clock(8).iso)).memorizedVerseKeys.length, 0, 'a hint remains assisted after detection');
  const restored = new ReaderSessionJournal(); restored.restore(saved);
  assert.equal(restored.getSnapshot().startWordKey, '112:1:1');
  assert.equal(restored.getSnapshot().resumeWordKey, '112:2:1');
});

for (const status of ['paused', 'interrupted', 'completed']) test(`a final drained after ${status} may locate an empty session without adding stopped time`, () => {
  const journal = new ReaderSessionJournal(); journal.begin(options(), clock(0));
  const stopped = journal.checkpoint(status, clock(7));
  const located = valid(journal.locateStart('112:1:1', clock(12)));
  assert.equal(located.status, status);
  assert.equal(located.durationSeconds, 7);
  assert.equal(located.endedAt, stopped.endedAt);
  assert.equal(located.segments[0].endedAt, stopped.segments[0].endedAt);
  assert.equal(journal.isListening, false);
  const saved = valid(journal.recordFinal(snapshot(getVerseWordKeys('112:1'), { nextWordKey: '112:2:1' }), clock(15)));
  assert.equal(saved.durationSeconds, 7);
  assert.equal(saved.status, status);
  assert.equal(saved.startWordKey, '112:1:1');
  assert.equal(saved.resumeWordKey, '112:2:1');
});

test('starting-place detection cannot replace confirmed words, earlier review evidence, or an unstarted draft', () => {
  const cases = [
    (journal) => journal.restore(null),
    (journal) => journal.prepare({ id: 'draft', kind: 'recitation', wordKey: '1:1:1', memorization: false }, clock(0)),
    (journal) => journal.begin(options({ kind: 'sample' }), clock(0)),
    (journal) => { journal.begin(options(), clock(0)); journal.recordFinal(snapshot(['1:1:1']), clock(1)); },
    (journal) => { journal.begin(options(), clock(0)); journal.recordFinal(snapshot([], { blockedWordKey: '1:1:1' }), clock(1)); },
    (journal) => { const current = journal.begin(options(), clock(0)); current.segments[0].confirmedWordKeys = ['1:1:1']; journal.restore(current); },
  ];
  for (const setup of cases) {
    const journal = new ReaderSessionJournal(); setup(journal);
    const before = journal.getSnapshot();
    assert.equal(journal.locateStart('112:1:1', clock(2)), null);
    assert.deepEqual(journal.getSnapshot(), before);
  }
  const journal = new ReaderSessionJournal(); journal.begin(options(), clock(0));
  const before = journal.getSnapshot();
  assert.equal(journal.locateStart('115:1:1', clock(2)), null);
  assert.deepEqual(journal.getSnapshot(), before);
});

test('real cumulative partials remain replaceable and final evidence alone enters the saved session', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  const aligner = new QuranTranscriptAligner(words);
  const partial = aligner.update({ utteranceId: 'phrase', text: 'بسم الله الرحمن', isFinal: false });
  assert.equal(partial.tentativeWordKeys.length, 3);
  assert.deepEqual(journal.checkpoint('active', clock(2)).confirmedWordKeys, []);
  const final = aligner.update({ utteranceId: 'phrase', text: 'بسم الله', isFinal: true });
  const saved = valid(journal.recordFinal(final, clock(3)));
  assert.deepEqual(saved.confirmedWordKeys, ['1:1:1', '1:1:2']);
  assert.equal(saved.resumeWordKey, '1:1:3');
  assert.deepEqual(saved.segments[0].confirmedWordKeys, saved.confirmedWordKeys);
  assert.deepEqual(journal.recordFinal(final, clock(3)).confirmedWordKeys, saved.confirmedWordKeys);
});

test('detectMistakes off flags nothing new but earlier review words still resolve when heard', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  const issue = { kind: 'skipped', wordKey: '1:1:2', heardText: 'سمعت' };
  journal.recordFinal(snapshot(['1:1:1'], { issues: [issue], issue }), clock(2));
  assert.deepEqual(journal.getSnapshot().reviewWords.map((word) => word.key), ['1:1:2']);
  const later = { kind: 'skipped', wordKey: '1:1:4', heardText: 'اخرى' };
  const saved = valid(journal.recordFinal(snapshot(['1:1:2'], { confirmedWordKeys: ['1:1:1', '1:1:2'], activeWordKey: '1:1:2', issues: [later], issue: later }), clock(4), false));
  const resolved = saved.reviewWords.find((word) => word.key === '1:1:2');
  assert.ok(resolved.resolvedAt, 'a flagged word heard later still resolves');
  assert.ok(!saved.reviewWords.some((word) => word.key === '1:1:4'), 'no new review word while detection is off');
  assert.equal(saved.reviewWords.length, 1);
});

test('stop checkpoints synchronously and a later final cannot charge inference or paused time', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  const stopped = valid(journal.checkpoint('paused', clock(7)));
  assert.equal(stopped.durationSeconds, 7);
  assert.equal(journal.isListening, false);
  const final = valid(journal.recordFinal(snapshot(['1:1:1', '1:1:2']), clock(11)));
  assert.equal(final.durationSeconds, 7);
  assert.equal(final.segments[0].endedAt, clock(7).iso);
  assert.equal(final.resumeWordKey, '1:1:3');
  assert.equal(journal.checkpoint('paused', clock(3600)).durationSeconds, 7);
});

test('reload and explicit resume preserve the exact word, same identity and earlier confirmed evidence', () => {
  const first = new ReaderSessionJournal();
  first.begin(options(), clock(0));
  first.recordFinal(snapshot(['1:1:1', '1:1:2']), clock(4));
  const disk = JSON.parse(JSON.stringify(valid(first.checkpoint('active', clock(8)))));
  const recovered = recoverInterruptedSession(disk);
  const resumed = new ReaderSessionJournal();
  resumed.restore(recovered);
  assert.equal(resumed.isListening, false);
  assert.equal(resumed.getSnapshot().resumeWordKey, '1:1:3');
  assert.equal(resumed.getSnapshot().durationSeconds, 8);
  resumed.begin(options({ segmentId: 'segment-two', wordKey: recovered.resumeWordKey, resume: true }), clock(3600));
  const after = valid(resumed.recordFinal(snapshot(['1:1:3', '1:1:4'], { nextWordKey: '1:2:1' }), clock(3605)));
  assert.equal(after.id, disk.id);
  assert.equal(after.durationSeconds, 13);
  assert.equal(after.segments.length, 2);
  assert.deepEqual(after.confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:3', '1:1:4']);
  assert.deepEqual(after.segments[1].confirmedWordKeys, ['1:1:3', '1:1:4']);
  assert.equal(after.resumeWordKey, '1:2:1');
});

test('a blocked final saves only the prefix, holds its resume word and preserves the original review time', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  // Even if a caller accidentally includes words beyond the explicit blocker,
  // the durable journal must not accept them as current recitation evidence.
  const skipped = snapshot(['1:1:1', '1:1:3', '1:1:4'], { blockedWordKey: '1:1:2', nextWordKey: '1:1:2', skippedWordKeys: ['1:1:2'] });
  const first = valid(journal.recordFinal(skipped, clock(3)));
  assert.deepEqual(first.confirmedWordKeys, ['1:1:1']);
  assert.deepEqual(first.segments[0].confirmedWordKeys, ['1:1:1']);
  assert.equal(first.resumeWordKey, '1:1:2');
  assert.deepEqual(first.reviewWords, [{ key: '1:1:2', reason: 'skipped', flaggedAt: clock(3).iso }]);
  assert.equal(journal.recordFinal(skipped, clock(5)).reviewWords[0].flaggedAt, clock(3).iso);
  const corrected = valid(journal.recordFinal(snapshot(['1:1:2']), clock(6)));
  assert.equal(corrected.reviewWords[0].resolvedAt, clock(6).iso);
  assert.equal(corrected.reviewWords[0].flaggedAt, clock(3).iso);
  assert.equal(corrected.resumeWordKey, '1:1:3');
  const flaggedAgain = journal.recordFinal(skipped, clock(7));
  assert.equal(flaggedAgain.reviewWords[0].flaggedAt, clock(7).iso);
  assert.equal(flaggedAgain.reviewWords[0].resolvedAt, undefined);
  assert.equal(flaggedAgain.resumeWordKey, '1:1:2');
});

test('a first-word blocker survives no-match finals, pause, reload and explicit resume', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  const blocked = snapshot([], { nextWordKey: '1:1:1', blockedWordKey: '1:1:1', skippedWordKeys: ['1:1:1'], ignoredTokenCount: 3 });
  journal.recordFinal(blocked, clock(2));
  const held = valid(journal.recordFinal(blocked, clock(4)));
  assert.equal(held.resumeWordKey, '1:1:1');
  assert.deepEqual(held.confirmedWordKeys, []);
  assert.deepEqual(held.reviewWords, [{ key: '1:1:1', reason: 'skipped', flaggedAt: clock(2).iso }]);
  const disk = JSON.parse(JSON.stringify(valid(journal.checkpoint('paused', clock(5)))));
  const resumed = new ReaderSessionJournal();
  resumed.restore(recoverInterruptedSession(disk));
  const started = valid(resumed.begin(options({ segmentId: 'segment-two', wordKey: '1:1:4', resume: true }), clock(30)));
  assert.equal(started.resumeWordKey, '1:1:1', 'a supplied later position cannot bypass the outstanding gap');
  assert.equal(started.durationSeconds, 5);
  const corrected = valid(resumed.recordFinal(snapshot(['1:1:1'], { nextWordKey: '1:1:2' }), clock(32)));
  assert.equal(corrected.resumeWordKey, '1:1:2');
  assert.deepEqual(corrected.segments[1].confirmedWordKeys, ['1:1:1']);
  assert.deepEqual(corrected.reviewWords, [{ key: '1:1:1', reason: 'skipped', flaggedAt: clock(2).iso, resolvedAt: clock(32).iso }]);
});

test('real aligner skip, continued speech and correction keep the saved tracker at the gap', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  const aligner = new QuranTranscriptAligner(words);
  const missed = aligner.update({ utteranceId: 'missed', text: 'بسم الرحمن الرحيم', isFinal: true });
  const saved = valid(journal.recordFinal(missed, clock(2)));
  assert.equal(missed.blockedWordKey, '1:1:2');
  assert.deepEqual(saved.confirmedWordKeys, ['1:1:1']);
  assert.equal(saved.resumeWordKey, '1:1:2');
  const later = aligner.update({ utteranceId: 'later', text: 'الرحمن الرحيم', isFinal: true });
  const held = valid(journal.recordFinal(later, clock(4)));
  assert.deepEqual(held.confirmedWordKeys, ['1:1:1']);
  assert.equal(held.resumeWordKey, '1:1:2');
  assert.equal(held.reviewWords[0].flaggedAt, clock(2).iso);
  const pending = aligner.update({ utteranceId: 'correction', text: 'الله الرحمن الرحيم', isFinal: false });
  assert.ok(pending.tentativeWordKeys.includes('1:1:2'));
  assert.equal(journal.checkpoint('active', clock(5)).reviewWords[0].resolvedAt, undefined);
  const correction = aligner.update({ utteranceId: 'correction', text: 'الله الرحمن الرحيم', isFinal: true });
  const corrected = valid(journal.recordFinal(correction, clock(6)));
  assert.deepEqual(corrected.confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:3', '1:1:4']);
  assert.equal(corrected.resumeWordKey, '1:2:1');
  assert.deepEqual(corrected.reviewWords, [{ key: '1:1:2', reason: 'skipped', issueKind: 'skipped', heardText: 'الرحمن', flaggedAt: clock(2).iso, resolvedAt: clock(6).iso }]);
});

test('legacy forward evidence remains intact while continuation returns to the missed word', () => {
  const journal = new ReaderSessionJournal();
  const legacy = journal.begin(options(), clock(0));
  legacy.confirmedWordKeys = ['1:1:1', '1:1:3', '1:1:4'];
  legacy.segments[0].confirmedWordKeys = [...legacy.confirmedWordKeys];
  legacy.resumeWordKey = '1:2:1';
  legacy.reviewWords = [{ key: '1:1:2', reason: 'skipped', flaggedAt: clock(0).iso }];
  assert.equal(getRecitationResumeWordKey(valid(legacy)), '1:1:2');
  journal.restore(legacy);
  assert.equal(journal.getSnapshot().resumeWordKey, '1:1:2');
  assert.equal(legacy.resumeWordKey, '1:2:1', 'normalizing a continuation must not mutate the stored source');
  const corrected = valid(journal.recordFinal(snapshot(['1:1:2']), clock(1)));
  assert.deepEqual(corrected.confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:3', '1:1:4']);
  assert.equal(corrected.resumeWordKey, '1:1:3', 'old recognition beyond the gap must not advance the new tracker');
  assert.equal(corrected.reviewWords[0].resolvedAt, clock(1).iso);
});

test('a confirmed skipped-word blocker upgrades an uncertain review without losing its original flag time', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  journal.recordFinal(snapshot(['1:1:1', '1:1:2'], { issue: { kind: 'different', wordKey: '1:1:3', heardText: 'خطا' }, nextWordKey: '1:1:3' }), clock(2));
  const blocked = valid(journal.recordFinal(snapshot([], { blockedWordKey: '1:1:3', nextWordKey: '1:1:3', skippedWordKeys: ['1:1:3'] }), clock(4)));
  assert.deepEqual(blocked.reviewWords, [{ key: '1:1:3', reason: 'skipped', flaggedAt: clock(2).iso, issueKind: 'different', heardText: 'خطا' }]);
  assert.equal(blocked.resumeWordKey, '1:1:3');
});

test('unrelated speech or unexplained trailing tokens never invent a review item', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  assert.deepEqual(journal.recordFinal(snapshot([], { ignoredTokenCount: 3 }), clock(1)).reviewWords, []);
  // A phrase cut mid-word leaves a fragment; the reciter made no mistake.
  const clipped = journal.recordFinal(snapshot(['1:1:1', '1:1:2'], { ignoredTokenCount: 1 }), clock(3));
  assert.deepEqual(clipped.reviewWords, []);
  assert.equal(clipped.resumeWordKey, '1:1:3');
});

test('midnight splits continuous listening and attributes each subsequent final to its new local day', () => {
  const midnightStart = new Date(2026, 8, 10, 23, 59, 55);
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0, midnightStart));
  journal.recordFinal(snapshot(['1:1:1', '1:1:2']), clock(3, midnightStart));
  const saved = valid(journal.recordFinal(snapshot(['1:1:3', '1:1:4'], { nextWordKey: '1:2:1' }), clock(8, midnightStart)));
  assert.equal(saved.segments.length, 2);
  assert.equal(saved.segments[0].durationSeconds, 5);
  assert.equal(saved.segments[1].durationSeconds, 3);
  assert.deepEqual(saved.segments[0].confirmedWordKeys, ['1:1:1', '1:1:2']);
  assert.deepEqual(saved.segments[1].confirmedWordKeys, ['1:1:3', '1:1:4']);
  const stats = getProgressStats([saved], [], new Date(+midnightStart + 9000));
  assert.equal(stats.todayDurationSeconds, 3);
  assert.equal(stats.todayConfirmedWords, 2);
  assert.equal(stats.currentStreak, 2);
  assert.equal(valid(journal.checkpoint('paused', clock(9, midnightStart))).durationSeconds, 9);
});

test('midnight can be crossed in a stop checkpoint even when no final arrives', () => {
  const start = new Date(2026, 8, 10, 23, 59, 59);
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0, start));
  const saved = valid(journal.checkpoint('interrupted', clock(3, start)));
  assert.equal(saved.segments.length, 2);
  assert.deepEqual(saved.segments.map((segment) => segment.durationSeconds), [1, 2]);
  assert.equal(saved.segments[1].endedAt, clock(3, start).iso);
  assert.equal(journal.isListening, false);
});

test('sample confirmation is isolated from a later real recording and all actual progress', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options({ kind: 'sample' }), clock(0));
  journal.recordFinal(snapshot(['1:1:1', '1:1:2']), clock(4));
  const sample = valid(journal.checkpoint('completed', clock(5)));
  assert.equal(getProgressStats([sample], [], new Date(+base + 6000)).confirmedWords, 0);
  const real = valid(journal.begin(options({ sessionId: 'real-two', segmentId: 'real-segment', resume: true }), clock(10)));
  assert.equal(real.kind, 'recitation');
  assert.equal(real.id, 'real-two');
  assert.deepEqual(real.confirmedWordKeys, []);
  assert.equal(real.durationSeconds, 0);
});

test('reference-window exhaustion resumes at the canonical next page or finishes at the final Quran word', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  const pageEnd = words.at(-1);
  const key = `${pageEnd.chapterId}:${pageEnd.verseId}:${pageEnd.position}`;
  assert.equal(journal.recordFinal(snapshot([key], { nextWordKey: null }), clock(4)).resumeWordKey, '2:1:1');
  const lastPage = JSON.parse(readFileSync(new URL('../public/quran-pages-v1/604.json', import.meta.url), 'utf8'));
  const lastWord = lastPage.words.filter((word) => word.charType === 'word').at(-1);
  const finalKey = `${lastWord.chapterId}:${lastWord.verseId}:${lastWord.position}`;
  assert.equal(journal.recordFinal(snapshot([finalKey], { nextWordKey: null }), clock(5)).resumeWordKey, null);
});

test('caller mutations cannot alter a saved checkpoint or restored source record', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  const saved = journal.recordFinal(snapshot(['1:1:1']), clock(1));
  saved.confirmedWordKeys.push('1:1:2'); saved.segments[0].durationSeconds = 900;
  assert.deepEqual(journal.getSnapshot().confirmedWordKeys, ['1:1:1']);
  const clean = journal.getSnapshot();
  journal.restore(clean); clean.confirmedWordKeys.push('1:1:3');
  assert.deepEqual(journal.getSnapshot().confirmedWordKeys, ['1:1:1']);
});

test('different and extra transcript words save their exact issue and retry clears review without false progress', () => {
  for (const [text, kind] of [['بسم خطأ الرحمن الرحيم', 'different'], ['بسم خطأ الله الرحمن الرحيم', 'extra']]) {
    const journal = new ReaderSessionJournal();
    journal.begin(options(), clock(0));
    const aligner = new QuranTranscriptAligner(words);
    const final = aligner.update({ utteranceId: 'wrong', text, isFinal: true });
    const saved = valid(journal.recordFinal(final, clock(2)));
    assert.deepEqual(saved.confirmedWordKeys, ['1:1:1']);
    assert.equal(saved.resumeWordKey, '1:1:2');
    assert.deepEqual(saved.reviewWords, [{ key: '1:1:2', reason: 'uncertain', issueKind: kind, heardText: 'خطا', flaggedAt: clock(2).iso }]);
    const retry = aligner.update({ utteranceId: 'retry', text: 'الله', isFinal: true });
    const corrected = valid(journal.recordFinal(retry, clock(4)));
    assert.deepEqual(corrected.confirmedWordKeys, ['1:1:1', '1:1:2']);
    assert.equal(corrected.reviewWords[0].resolvedAt, clock(4).iso);
    assert.equal(corrected.resumeWordKey, '1:1:3');
  }
});

test('an issue boundary filters all later matches even when the legacy omission blocker is absent', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  const saved = valid(journal.recordFinal(snapshot(['1:1:1', '1:1:2', '1:1:3'], {
    issue: { kind: 'extra', wordKey: '1:1:2', heardText: 'خطا' },
    nextWordKey: '1:1:2', ignoredTokenCount: 3,
  }), clock(2)));
  assert.deepEqual(saved.confirmedWordKeys, ['1:1:1']);
  assert.deepEqual(saved.segments[0].confirmedWordKeys, ['1:1:1']);
  assert.equal(saved.resumeWordKey, '1:1:2');
  assert.equal(saved.reviewWords[0].reason, 'uncertain');
});

test('restoring an unresolved classified issue holds explicit resume at that word', () => {
  const journal = new ReaderSessionJournal();
  const source = journal.begin(options(), clock(0));
  source.resumeWordKey = '1:2:1';
  source.reviewWords = [{ key: '1:1:2', reason: 'uncertain', issueKind: 'different', heardText: 'خطا', flaggedAt: clock(1).iso }];
  journal.restore(valid(source));
  assert.equal(journal.getSnapshot().resumeWordKey, '1:1:2');
  assert.equal(journal.begin(options({ resume: true, wordKey: '1:2:1', segmentId: 'two' }), clock(3)).resumeWordKey, '1:1:2');
});

test('a dismissed recognition flag no longer forces an older resume position and a new flag reopens it', () => {
  const journal = new ReaderSessionJournal();
  const source = journal.begin(options(), clock(0));
  source.resumeWordKey = '1:2:1';
  source.reviewWords = [{ key: '1:1:2', reason: 'skipped', flaggedAt: clock(1).iso, dismissedAt: clock(2).iso, reviewAfter: clock(86400).iso }];
  assert.equal(getRecitationResumeWordKey(valid(source)), '1:2:1');
  journal.restore(source);
  const fresh = valid(journal.recordFinal(snapshot([], {
    blockedWordKey: '1:1:2', skippedWordKeys: ['1:1:2'], nextWordKey: '1:1:2',
    issue: { kind: 'skipped', wordKey: '1:1:2', heardText: 'الرحمن' },
  }), clock(4)));
  assert.equal(fresh.resumeWordKey, '1:1:2');
  assert.equal(fresh.reviewWords[0].flaggedAt, clock(4).iso);
  assert.equal(fresh.reviewWords[0].dismissedAt, undefined);
  assert.equal(fresh.reviewWords[0].reviewAfter, undefined);
});

test('a continue-past-issues final credits later words and flags the skipped word for review', () => {
  const journal = new ReaderSessionJournal();
  journal.begin(options(), clock(0));
  const aligner = new QuranTranscriptAligner(words, { continuePastIssues: true });
  const aligned = aligner.update({ text: 'بسم الله الرحيم الحمد لله', isFinal: true, utteranceId: 'u1' });
  const saved = valid(journal.recordFinal(aligned, clock(3)));
  assert.deepEqual(saved.confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:4', '1:2:1', '1:2:2']);
  assert.deepEqual(saved.reviewWords, [{ key: '1:1:3', reason: 'skipped', flaggedAt: clock(3).iso, issueKind: 'skipped', heardText: 'الرحيم' }]);
  // Following continued, so resume stays at the next expected word.
  assert.equal(saved.resumeWordKey, '1:2:3');
});
