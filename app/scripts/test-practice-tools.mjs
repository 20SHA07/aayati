import test from 'node:test';
import assert from 'node:assert/strict';
import { buildListeningQueue, createSpotTestBag, nextHintWordKeys, practiceEndWordKey, recitationAudioUrl, validPracticeRange, wordInPracticeRange } from '../app/practice-tools.ts';

test('range validates actual Quran chapter and verse boundaries', () => {
  assert.equal(validPracticeRange({ chapterId: 1, firstVerse: 1, lastVerse: 7 }), true);
  for (const range of [{ chapterId: 0, firstVerse: 1, lastVerse: 7 }, { chapterId: 115, firstVerse: 1, lastVerse: 2 }, { chapterId: 1, firstVerse: 5, lastVerse: 4 }, { chapterId: 1, firstVerse: 1, lastVerse: 8 }, { chapterId: 1, firstVerse: NaN, lastVerse: 7 }]) assert.equal(validPracticeRange(range), false);
  assert.equal(practiceEndWordKey({ chapterId: 1, firstVerse: 1, lastVerse: 1 }), '1:1:4');
  assert.equal(practiceEndWordKey({ chapterId: 114, firstVerse: 1, lastVerse: 6 }), '114:6:3');
});

test('each verse repeats before advancing, whole-range rounds stay in order', () => {
  const queue = buildListeningQueue({ chapterId: 112, firstVerse: 2, lastVerse: 3, verseRepeats: 2, rangeRepeats: 2, gapSeconds: 5 });
  assert.deepEqual(queue.map((item) => [item.verseId, item.repeat, item.round]), [[2,1,1],[2,2,1],[3,1,1],[3,2,1],[2,1,2],[2,2,2],[3,1,2],[3,2,2]]);
  assert.throws(() => buildListeningQueue({ chapterId: 1, firstVerse: 1, lastVerse: 2, verseRepeats: 0, rangeRepeats: 2, gapSeconds: 5 }), RangeError);
  assert.throws(() => buildListeningQueue({ chapterId: 1, firstVerse: 1, lastVerse: 2, verseRepeats: 2, rangeRepeats: 2, gapSeconds: 999 }), RangeError);
});

test('audio links use the actual chosen reciter and valid six-digit verse', () => {
  assert.equal(recitationAudioUrl(112, 4, 'Mishari Al-Afasy'), 'https://everyayah.com/data/Alafasy_128kbps/112004.mp3');
  assert.match(recitationAudioUrl(1, 1, 'Mahmoud Husary (Muallim)'), /Husary_Muallim_128kbps\/001001.mp3$/);
  assert.throws(() => recitationAudioUrl(1, 8, 'Mishari Al-Afasy'), RangeError);
  assert.throws(() => recitationAudioUrl(1, 1, 'unknown'), RangeError);
});

test('test questions cover the chosen verses exactly once before reusing them', () => {
  const range = { chapterId: 2, firstVerse: 250, lastVerse: 286 };
  const bag = createSpotTestBag(range, () => 0.31);
  assert.equal(bag.length, 37); assert.equal(new Set(bag).size, 37);
  assert.deepEqual([...bag].sort((a, b) => a - b), Array.from({ length: 37 }, (_, i) => 250 + i));
  assert.deepEqual(createSpotTestBag({ chapterId: 112, firstVerse: 4, lastVerse: 4 }), [4]);
  assert.equal(wordInPracticeRange({ chapterId: 3, verseId: 250 }, range), false);
  assert.equal(wordInPracticeRange({ chapterId: 2, verseId: 249 }, range), false);
});

test('hints skip already heard words and do not reveal earlier selected verses', () => {
  const keys = ['1:1:1','1:1:2','1:1:3','1:1:4','1:2:1','1:2:2'];
  assert.deepEqual(nextHintWordKeys(keys, new Set(['1:1:1','1:1:2']), null, false), ['1:1:3']);
  assert.deepEqual(nextHintWordKeys(keys, new Set(['1:1:1','1:1:2']), null, true), ['1:1:3','1:1:4']);
  assert.deepEqual(nextHintWordKeys(keys, new Set(), '1:2:1', true), ['1:2:1','1:2:2']);
  assert.deepEqual(nextHintWordKeys(keys, new Set(keys), null, false), []);
});
