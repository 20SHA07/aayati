import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { RecitationReferenceWindow, validateRecitationReference } from '../src/recitation-reference.ts';
import { QuranTranscriptAligner, referenceWordKey } from '../src/recitation-alignment.ts';
import { getNextWordKey } from '../../../apps/web/app/recitation-sessions.ts';

const data = JSON.parse(readFileSync(new URL('../../quran-data/assets/quran-reference-v1.json', import.meta.url), 'utf8'));
const text = validateRecitationReference(data);
const page = (number) => JSON.parse(readFileSync(new URL(`../../quran-data/assets/quran-pages-v1/${number}.json`, import.meta.url), 'utf8')).words.filter((word) => word.charType === 'word');

test('reference text retains every canonical word and ordered key across all604 pages', () => {
  const original = Array.from({ length: 604 }, (_, index) => page(index + 1)).flat();
  const buffer = new RecitationReferenceWindow(text, '1:1:1');
  const output = []; let next = null;
  for (;;) {
    const words = buffer.take(next); if (!words.length) break;
    output.push(...words); next = getNextWordKey(referenceWordKey(words.at(-1)));
  }
  assert.equal(output.length, 77429);
  assert.deepEqual(output.map(referenceWordKey), original.map(referenceWordKey));
  assert.deepEqual(output.map((word) => word.text), original.map((word) => word.text));
});

test('a cross-page final has reference text before it arrives, without page fetches', () => {
  const first = page(1).slice(-4); const second = page(2).slice(0,5);
  const buffer = new RecitationReferenceWindow(text, referenceWordKey(first[0]));
  const aligner = new QuranTranscriptAligner(buffer.take(null));
  const final = { utteranceId:'cross-page', isFinal:true, text:[...first,...second].map((word) => word.text).join(' ') };
  const snapshot = aligner.update(final);
  assert.deepEqual(snapshot.confirmedWordKeys, [...first,...second].map(referenceWordKey));
  assert.deepEqual(aligner.update(final).confirmedWordKeys, snapshot.confirmedWordKeys);
});

test('buffer stays bounded ahead, respects practice end, and ignores old backward positions', () => {
  const buffer = new RecitationReferenceWindow(text, '1:1:1');
  assert.equal(buffer.take(null).length,1024);
  assert.equal(buffer.take('1:1:1').length,0);
  const range = new RecitationReferenceWindow(text,'112:2:1','112:2:2');
  assert.deepEqual(range.take(null).map(referenceWordKey),['112:2:1','112:2:2']);
  assert.equal(range.take(null).length,0);
  assert.throws(() => new RecitationReferenceWindow(text,'112:2:1','112:1:1'));
});

test('incomplete and malformed references fail before the microphone can start', () => {
  assert.throws(() => validateRecitationReference({version:1,words:['بسم']}));
  assert.throws(() => validateRecitationReference({...data,version:2}));
  assert.throws(() => validateRecitationReference({...data,words:[null,...text.slice(1)]}));
});
