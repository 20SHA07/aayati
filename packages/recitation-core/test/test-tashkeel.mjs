// Unit checks for the tashkeel (diacritic) grading helpers plus the journal's
// tashkeel review-word lifecycle. Grading only reads marks the recognizer
// actually reported; silent letters are never a claim.
import assert from 'node:assert/strict';
import test from 'node:test';
import { decomposeWord, gradeTashkeel, describeTashkeelDiffs } from '../src/tashkeel.ts';
import { ReaderSessionJournal } from '../src/reader-session.ts';
import { validateRecitationSession } from '../src/recitation-sessions.ts';

const clock = (iso, ms = 0) => ({ iso, monotonicMs: ms });
const basmala = [
  { key: '1:1:1', text: 'بِسْمِ' }, { key: '1:1:2', text: 'اللَّهِ' },
  { key: '1:1:3', text: 'الرَّحْمَٰنِ' }, { key: '1:1:4', text: 'الرَّحِيمِ' },
];

test('decomposeWord attaches marks to the preceding letter and drops non-Arabic', () => {
  assert.deepEqual(decomposeWord('بِسْمِ'), [
    { letter: 'ب', marks: ['ِ'], raw: 'بِ' },
    { letter: 'س', marks: ['ْ'], raw: 'سْ' },
    { letter: 'م', marks: ['ِ'], raw: 'مِ' },
  ]);
  assert.deepEqual(decomposeWord('أَ'), [{ letter: 'ا', marks: ['َ'], raw: 'أَ' }]);
  assert.deepEqual(decomposeWord('الله، peace'), [
    { letter: 'ا', marks: [], raw: 'ا' }, { letter: 'ل', marks: [], raw: 'ل' },
    { letter: 'ل', marks: [], raw: 'ل' }, { letter: 'ه', marks: [], raw: 'ه' },
  ]);
  assert.deepEqual(decomposeWord(''), []);
});

test('gradeTashkeel reports nothing when every reported mark agrees', () => {
  const reports = gradeTashkeel(basmala, 'بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ');
  assert.equal(reports.length, 4);
  for (const report of reports) assert.deepEqual(report.diffs, []);
  assert.ok(reports.every((report) => report.gradedLetters > 0));
});

test('an unmarked transcript produces zero graded letters and no diffs', () => {
  const reports = gradeTashkeel(basmala, 'بسم الله الرحمن الرحيم');
  assert.equal(reports.length, 4);
  assert.ok(reports.every((report) => report.gradedLetters === 0 && report.diffs.length === 0));
});

test('conflicting vowels flag the letter; unmarked letters stay silent', () => {
  const reports = gradeTashkeel(basmala, 'بِسْمَ اللَّهَ الرَّحْمَنِ الرَّحِيمِ');
  assert.equal(reports[0].diffs.length, 1);
  assert.equal(describeTashkeelDiffs(reports[0]), 'م: ِ → َ');
  assert.equal(reports[1].diffs.length, 1);
  // الرَّحْمَنِ and الرَّحِيمِ heard with agreeing marks carry no diffs.
  assert.deepEqual(reports[2].diffs, []);
  assert.deepEqual(reports[3].diffs, []);
});

test('partial evidence grades only the marked letters of the word', () => {
  const [report] = gradeTashkeel([{ key: '1:1:1', text: 'بِسْمِ' }], 'بِسْمَ');
  assert.equal(report.gradedLetters, 3);
  assert.equal(report.diffs.length, 1);
  const [clean] = gradeTashkeel([{ key: '1:1:1', text: 'بِسْمِ' }], 'بسْمِ');
  assert.equal(clean.gradedLetters, 2);
  assert.deepEqual(clean.diffs, []);
});

test('orthographic variants grade the same way the aligner accepts them', () => {
  // Dagger alif is orthography: العالمين and الْعَالَمِينَ both grade clean.
  const words = [{ key: '1:2:4', text: 'ٱلْعَٰلَمِينَ' }];
  for (const heard of ['العالمين', 'الْعَالَمِينَ', 'ٱلْعَٰلَمِينَ']) {
    const [report] = gradeTashkeel(words, heard);
    assert.ok(report, `expected ${heard} to align`);
    assert.deepEqual(report.diffs, []);
  }
});

test('marks compare as sets: order is free, added heard marks are notation', () => {
  // لَّ (fatha then shaddah) vs the canonical لَّ (shaddah then fatha): same set.
  const [clean] = gradeTashkeel([{ key: '44:34:4', text: 'كَلَّا' }], 'كَلَّا');
  assert.deepEqual(clean.diffs, []);
  // A heard tanween on a letter the canonical leaves unmarked is ASR
  // orthography (اً/ًا spell the same "an"), not a pronunciation claim.
  const [unflagged] = gradeTashkeel([{ key: '112:4:4', text: 'كُفُوًا' }], 'كُفُواً');
  assert.deepEqual(unflagged.diffs, []);
});

test('added sukun on an unmarked canonical letter does not flag', () => {
  // The recognizer writes sukun on letters the mushaf leaves bare (إِنْ,
  // هَدَيْنَا, مِنْ) — same pronunciation, extra notation.
  const [report] = gradeTashkeel([{ key: '14:19:9', text: 'إِن' }], 'إِنْ');
  assert.deepEqual(report.diffs, []);
});

test('Uthmani cue marks grade against the vowel they denote', () => {
  // ٖ (U+0656 implied kasra-tanween) and ٗ (U+0657 implied fatha-tanween):
  // the canonical cue is unwritten orthography for a pronounced vowel.
  const words = [{ key: '14:19:14', text: 'جَدِيدٖ' }, { key: '14:21:3', text: 'جَمِيعٗا' }];
  const [clean1, clean2] = gradeTashkeel(words, 'جَدِيدٍ جَمِيعًا');
  assert.deepEqual(clean1.diffs, []);
  assert.deepEqual(clean2.diffs, []);
  // A genuinely different vowel still flags against the folded expectation.
  const [flagged] = gradeTashkeel([{ key: '14:19:14', text: 'جَدِيدٖ' }], 'جَدِيدً');
  assert.equal(flagged.diffs.length, 1);
});

test('a dropped shaddah still flags when other marks were heard', () => {
  // مُّغۡنُونَ heard مُغْنُونَ: the engine vocalized the word but dropped the
  // shaddah — contradictory evidence, so it stays a diff.
  const [flagged] = gradeTashkeel([{ key: '14:21:14', text: 'مُّغۡنُونَ' }], 'مُغْنُونَ');
  assert.equal(flagged.diffs.length, 1);
});

test('the Uthmani ۡ sukun equals the plain ْ the recognizer reports', () => {
  // The mushaf writes sukun as ۡ (U+06DF small high rounded zero); engines
  // emit ْ (U+0652). Without the equivalence every sukun-final word flagged.
  const [report] = gradeTashkeel([{ key: '112:1:1', text: 'قُلۡ' }], 'قُلْ');
  assert.equal(report.gradedLetters, 2);
  assert.deepEqual(report.diffs, []);
  // It still counts as real evidence — a missing heard sukun stays silent
  // but a conflicting one flags (kasra on ل is a genuine mismatch).
  const [flagged] = gradeTashkeel([{ key: '112:1:1', text: 'قُلۡ' }], 'قُلِ');
  assert.equal(flagged.diffs.length, 1);
  assert.equal(flagged.diffs[0].letter, 'ل');
});

test('misordered heard words bind the earliest remaining occurrence', () => {
  const reports = gradeTashkeel(basmala, 'الرَّحِيمِ بِسْمِ');
  assert.deepEqual(reports.map((report) => report.wordKey), ['1:1:1']);
});

test('recordTashkeel flags mismatches, resolves clean regrades, ignores transcript flags', () => {
  const journal = new ReaderSessionJournal();
  journal.begin({ sessionId: 's1', segmentId: 'seg1', kind: 'recitation', wordKey: '1:1:1', memorization: false, resume: false }, clock('2026-01-01T10:00:00Z', 0));
  journal.recordFinal({
    utteranceId: 'u1', confirmedWordKeys: ['1:1:1', '1:1:2'], tentativeWordKeys: [], matchedWordKeys: ['1:1:1', '1:1:2'],
    activeWordKey: '1:1:2', partialWordKey: null, nextWordKey: '1:1:3', blockedWordKey: null, skippedWordKeys: [],
    ignoredTokenCount: 0, uncertain: false, issue: null,
  }, clock('2026-01-01T10:00:05Z', 5000));
  journal.recordTashkeel([{ key: '1:1:1', heardText: 'بِسْمَ', correct: false }], clock('2026-01-01T10:00:05Z', 5000));
  let session = journal.getSnapshot();
  assert.equal(session.reviewWords.length, 1);
  assert.equal(session.reviewWords[0].reason, 'tashkeel');
  assert.equal(session.reviewWords[0].heardText, 'بِسْمَ');
  // The word stays confirmed and the resume position is unchanged.
  assert.ok(session.confirmedWordKeys.includes('1:1:1'));
  assert.equal(session.resumeWordKey, '1:1:3');
  // A clean regrade resolves the flag.
  journal.recordTashkeel([{ key: '1:1:1', heardText: 'بِسْمِ', correct: true }], clock('2026-01-01T10:00:20Z', 20000));
  session = journal.getSnapshot();
  assert.ok(session.reviewWords[0].resolvedAt);
  assert.equal(validateRecitationSession(session) !== null, true);
});

test('recordTashkeel does not relabel an open skipped flag', () => {
  const journal = new ReaderSessionJournal();
  journal.begin({ sessionId: 's1', segmentId: 'seg1', kind: 'recitation', wordKey: '1:1:1', memorization: false, resume: false }, clock('2026-01-01T10:00:00Z', 0));
  journal.recordFinal({
    utteranceId: 'u1', confirmedWordKeys: ['1:1:1'], tentativeWordKeys: [], matchedWordKeys: ['1:1:1'],
    activeWordKey: '1:1:2', partialWordKey: null, nextWordKey: '1:1:2', blockedWordKey: '1:1:2', skippedWordKeys: ['1:1:2'],
    ignoredTokenCount: 0, uncertain: true, issue: { kind: 'skipped', wordKey: '1:1:2', heardText: 'x' },
  }, clock('2026-01-01T10:00:05Z', 5000));
  journal.recordTashkeel([{ key: '1:1:2', heardText: 'اللَّهَ', correct: false }], clock('2026-01-01T10:00:06Z', 6000));
  const session = journal.getSnapshot();
  assert.equal(session.reviewWords.find((word) => word.key === '1:1:2').reason, 'skipped');
});
