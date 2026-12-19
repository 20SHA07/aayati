// The closer vowel check, without its models: text handling, scoring on
// made-up model output, and where a phrase's audio starts. The models
// themselves are measured in research/voice-improvement/hf-models.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPhrase, ctcScore, letterSpellings, logMel, pauseStart, scoreWords, soundSpellings, vowelChanges } from '../public/offline-recitation/vowels/vowel-check.mjs';
import { wordRuns } from '../app/use-vowel-check.ts';

const LETTERS = [...'\0 ءابةتثجحخدذرزسشصضطظعغفقكلمنهوي', '\u064e', '\u0650', '\u064f', '\u0652', '\u0651', '\u064b', '\u064d', '\u064c'];
/** Model output that clearly spells `text`: two frames a letter, a blank between. */
function spoken(text, before = 0) {
  const frames = [...Array(before).fill(LETTERS.indexOf('ش')), 0, ...[...text].flatMap((c) => [LETTERS.indexOf(c), LETTERS.indexOf(c), 0])];
  const lp = new Float32Array(frames.length * LETTERS.length).fill(-8);
  frames.forEach((id, t) => { lp[t * LETTERS.length + id] = -0.01; });
  return lp;
}

test('a correctly said word may be joined, stopped on, or written with a long alif', () => {
  const forms = letterSpellings('ٱلرَّحۡمَٰنِ').map((form) => form.normalize()); // same mark order
  for (const form of ['الرَّحْمَنِ', 'الرَّحْمَن', 'الرَّحْمَانِ', 'الرَّحْمَان']) assert.ok(forms.includes(form.normalize()), form);
  assert.deepEqual(soundSpellings('رَببِ|رَببڇ|رَببِ'), ['رَببِ', 'رَبب', 'رَببڇ']);
});

test('vowel changes leave the letters alone and skip vowels a long vowel prolongs', () => {
  assert.deepEqual(vowelChanges('رَبِّ').sort(), ['رُبِّ', 'رِبِّ', 'رَبَّ', 'رَبُّ'].sort());
  assert.deepEqual(vowelChanges('مَا'), []);
});

test('only the word whose vowel was changed leads', () => {
  const options = ['رَبِّ', 'مَلَكِ', 'قُلْ'].map(letterSpellings);
  const right = scoreWords(spoken('رَبِّ مَلَكِ قُلْ'), LETTERS.length, options, 'letters');
  assert.ok(right.every((word) => word.margin < -5), JSON.stringify(right));
  const wrong = scoreWords(spoken('رَبِّ مَلِكِ قُلْ'), LETTERS.length, options, 'letters');
  assert.equal(wrong[1].heard, 'مَلِكِ'); assert.ok(wrong[1].margin > 5);
  assert.ok(wrong[0].margin < -5 && wrong[2].margin < -5);
  const late = scoreWords(spoken('رَبِّ مَلِكِ قُلْ', 40), LETTERS.length, options, 'letters');
  assert.ok(late[1].margin > 5 && late[0].margin < -5, 'other speech before the words is allowed for');
});

test('words that were not said are not judged', () => {
  assert.equal(scoreWords(spoken('خَزْطُ ضَغْثُ ذَهْشُ'), LETTERS.length, ['رَبِّ', 'مَلَكِ', 'قُلْ'].map(letterSpellings), 'letters'), null);
});

test('CTC likelihood prefers what the frames spell', () => {
  const lp = spoken('قُلْ'), ids = (text) => [...text].map((c) => LETTERS.indexOf(c)), score = (text) => ctcScore(lp, LETTERS.length, 0, lp.length / LETTERS.length, ids(text));
  assert.ok(score('قُلْ') > score('قَلْ') + 5);
});

test('a phrase starts in the pause before it, or not trimmed without one', () => {
  const tone = (seconds) => Float32Array.from({ length: seconds * 16000 }, (_, i) => 0.2 * Math.sin(i * 0.1));
  const samples = tone(4), from = 16000, to = 16000 + 4800; samples.fill(0.001, from, to);
  const at = pauseStart(samples, 1.8 * 16000);
  assert.ok(at >= from && at < to, String(at));
  assert.equal(pauseStart(tone(4), 1.8 * 16000), 0);
  assert.equal(pauseStart(samples, 0.5 * 16000), 0, 'a later pause is inside the phrase');
});

test('words confirmed a phrase late are looked for in the phrase before, and only then', async () => {
  const calls = [], run = (...ordinals) => ordinals.map((ordinal) => ({ ordinal, text: 'x' }));
  const checker = { check: async (audio, runs) => { calls.push([audio, runs.map((r) => r[0].ordinal)]); return runs.filter((r) => audio === 'both' || r[0].ordinal === 10).flat(); } };
  assert.deepEqual((await checkPhrase(checker, 'latest', 'both', [run(4, 5), run(10, 11)])).map((r) => r.ordinal), [10, 11, 4, 5]);
  assert.deepEqual(calls, [['latest', [4, 10]], ['both', [4]]]);
  calls.length = 0; await checkPhrase(checker, 'latest', 'both', [run(10, 11)]); assert.equal(calls.length, 1);
  calls.length = 0; await checkPhrase(checker, 'latest', null, [run(4, 5)]); assert.equal(calls.length, 1);
});

test('log-mel has the shape the models expect', () => {
  const mel = logMel(new Float32Array(16000)); assert.equal(mel.frames, 100); assert.equal(mel.data.length, 8000); assert.ok(mel.data.every(Number.isFinite));
});

test('matched words are checked in runs that follow each other', () => {
  const word = (ordinal) => ({ key: `k${ordinal}`, ordinal, text: 'x' });
  assert.deepEqual(wordRuns([word(4), word(3), word(3), word(5), word(9), word(20), word(21), word(-1)]).map((run) => run.map((w) => w.ordinal)), [[3, 4, 5], [20, 21]]);
});
