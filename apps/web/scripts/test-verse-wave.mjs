import assert from 'node:assert/strict';
import test from 'node:test';
import { verseWave, wordsOf } from '../app/verse-wave-shape.ts';

const words = (states) => states.map((state, index) => ({ text: 'ب'.repeat(index % 5 + 1), state }));

test('a verse has one bar for each word, taller for longer words', () => {
  const bars = verseWave([{ text: 'مِن', state: 'said' }, { text: 'ٱلسَّمَآءِ', state: 'now' }, { text: 'مَآءً', state: 'ahead' }]);
  assert.deepEqual(bars.map((bar) => bar.state), ['said', 'now', 'ahead']);
  assert.equal(bars[1].height, 1);
  assert.equal(bars[0].height, 0.3);
  assert.ok(bars.every((bar) => bar.height > 0 && bar.height <= 1));
});

test('a long verse keeps to the wave and never shows unsaid words as said', () => {
  const states = Array.from({ length: 128 }, (_, index) => index < 7 ? 'said' : index === 7 ? 'now' : 'ahead');
  const bars = verseWave(words(states));
  assert.equal(bars.length, 24);
  assert.equal(bars.filter((bar) => bar.state === 'now').length, 1);
  assert.equal(bars.filter((bar) => bar.state === 'said').length, 1); // words 1 to 5; words 6 to 10 hold the current one
  assert.ok(verseWave(words(states.map(() => 'said'))).every((bar) => bar.state === 'said'));
});

test('a word to review shows even inside a shared bar', () => {
  const states = Array.from({ length: 60 }, (_, index) => index === 30 ? 'review' : 'said');
  assert.equal(verseWave(words(states)).filter((bar) => bar.state === 'review').length, 1);
});

test('no words, one word, and lone pause signs', () => {
  assert.deepEqual(verseWave([]), []);
  assert.deepEqual(verseWave([{ text: 'طه', state: 'ahead' }]), [{ height: 0.7, state: 'ahead' }]);
  assert.deepEqual(wordsOf('ذَٰلِكَ ٱلۡكِتَٰبُ لَا رَيۡبَۛ ۖ فِيهِ'), ['ذَٰلِكَ', 'ٱلۡكِتَٰبُ', 'لَا', 'رَيۡبَۛ', 'فِيهِ']);
});
