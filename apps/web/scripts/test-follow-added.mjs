// Speech the text does not have: letters added inside a word, and whole added words.
import assert from 'node:assert/strict';
import test from 'node:test';
import { QuranTranscriptAligner } from '../../../packages/recitation-core/src/recitation-alignment.ts';
import { createVocabulary } from '../public/offline-recitation/follow/ctc-align.mjs';
import { quranWordForms } from '../public/offline-recitation/follow/start-finder.mjs';
import { Follower, FollowSession, bareLetters } from '../public/offline-recitation/follow/follow-tracker.mjs';

const TOKENS = ['_ومن', '_شر', '_غاسق', '_اذا', '_وقب', '_يعلمون', '_النفثت', '_بسم', '_الله', '_الرحمن', '_الرحيم', '_والمص', 'ت', 'دقت', '_وق', '_اذاوقب', '<blk>'];
const skeletons = TOKENS.map((token, id) => (id === TOKENS.length - 1 ? '' : bareLetters(token.replace('_', ''))));
const vocabulary = createVocabulary(skeletons);
const V = TOKENS.length, BLANK = V - 1;
const EXPECTED = ['ومن', 'شر', 'غاسق', 'اذا', 'وقب', 'ومن', 'شر', 'النفثت', 'والمصدقت'];

function recite(tokens) {
  const rows = [];
  for (const token of tokens) { const id = TOKENS.indexOf(token); assert.ok(id >= 0, token); rows.push(id, id, BLANK, BLANK); }
  for (let i = 0; i < 20; i += 1) rows.push(BLANK);
  const logProbs = new Float32Array(rows.length * V).fill(Math.log(0.00001 / (V - 1)));
  rows.forEach((id, t) => { logProbs[t * V + id] = Math.log(0.99999); });
  const follower = new Follower(vocabulary, skeletons, TOKENS.map((token) => token.startsWith('_')));
  follower.setWords(0, EXPECTED.map((word) => [word])); follower.setPosition(-1);
  const session = new FollowSession(follower);
  const spoken = rows.length - 20;
  return [...session.update(logProbs.subarray(0, spoken * V), spoken, spoken * 0.08).results, ...session.finish()].filter((result) => result.isFinal);
}
const words = (results) => results.flatMap((result) => result.words);
const FIRST = ['_ومن', '_شر', '_غاسق', '_اذا', '_وقب'];
const REST = ['_ومن', '_شر', '_النفثت'];

test('a word the text does not have is reported between its neighbours', () => {
  const results = recite([...FIRST, '_يعلمون', ...REST]);
  assert.deepEqual(words(results).filter((word) => word.added).map((word) => [word.ordinal, word.added]), [[5, 'يعلمون']]);
  assert.match(results.map((result) => result.text).join(' '), /وقب يعلمون ومن/);
  // ...and the reader shows it as an extra word.
  const aligner = new QuranTranscriptAligner(EXPECTED.map((text, i) => ({ id: i + 1, chapterId: 113, verseId: 3, position: i + 1, text })), { knownWords: new Set([...EXPECTED, 'يعلمون']) });
  let snapshot;
  for (const result of results) snapshot = aligner.update({ utteranceId: String(result.utteranceId), text: result.text, isFinal: true });
  assert.deepEqual([snapshot.issue?.kind, snapshot.issue?.wordKey, snapshot.issue?.heardText], ['extra', '113:3:6', 'يعلمون']);
});

test('correct recitation, a repeated word or phrase, a word begun twice and the basmala add nothing', () => {
  for (const said of [
    [...FIRST, ...REST],
    [...FIRST, '_وقب', ...REST],
    [...FIRST, '_اذا', '_وقب', ...REST],
    ['_ومن', '_شر', '_غاسق', '_اذا', '_وق', '_وقب', ...REST],
    [...FIRST, '_اذاوقب', ...REST],                    // two words run together on the way back
    [...FIRST, '_بسم', '_الله', '_الرحمن', '_الرحيم', ...REST],
  ]) assert.deepEqual(words(recite(said)).filter((word) => word.added || word.flagged), [], said.join(' '));
});

test('a letter added inside a word is a mistake', () => {
  const said = (word) => words(recite([...FIRST, ...REST, ...word])).filter((item) => item.flagged).map((item) => item.heard);
  assert.deepEqual(said(['_والمص', 'دقت']), []);
  assert.deepEqual(said(['_والمص', 'ت', 'دقت']), ['والمصتدقت']);
});

test('a bare hamza is accepted on the seat ordinary spelling gives it, and other letters are not', () => {
  assert.ok(quranWordForms('رُءۡيَاكَ').includes('رؤياك'));
  assert.ok(quranWordForms('يَسۡتَهۡزِءُونَ').includes('يستهزئون'));
  assert.ok(!quranWordForms('رُءۡيَاكَ').includes('ريياك'));
  assert.deepEqual(quranWordForms('شَآءَ').filter((form) => /[ؤئ]/.test(form)), [], 'a hamza at the end is left alone');
});

test('other speech swallowed by a word is not letters added to it (2:278 begun a few words early, 2026-11-22)', () => {
  const follower = { base: 0, forms: EXPECTED.map((word) => [word]) };
  const session = new FollowSession(follower);
  const word = (heard, more = {}) => ({ ordinal: 8, settled: true, fit: -1, sure: -0.05, worst: 0, worstBest: 0, extraBest: -9, heard, ...more });
  assert.equal(session.mistaken(word(['والمتصدقت'])), true);
  assert.equal(session.mistaken(word(['يعلمون', 'والمصدقت'])), false, 'a whole phrase in one word');
  assert.equal(session.addedLettersIn(word(['والقنتت'])), false, 'a different word is for the other rules to judge');
  assert.equal(session.mistaken(word(['والمتصدقت'], { extraBest: undefined })), false, 'nothing clear was heard before it');
});
