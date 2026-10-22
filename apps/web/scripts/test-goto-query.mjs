import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { parseGotoQuery } from '../app/goto-query.ts';

const require = createRequire(import.meta.url);
const chapters = require('quran-json/dist/chapters/en/index.json');

test('chapter:verse queries resolve to a verse result', () => {
  assert.deepEqual(parseGotoQuery('2:255', chapters), [{ kind: 'verse', chapter: chapters[1], verse: 255 }]);
  assert.deepEqual(parseGotoQuery(' 18 . 10 ', chapters), [{ kind: 'verse', chapter: chapters[17], verse: 10 }]);
});

test('invalid chapter:verse queries report an error instead of navigating', () => {
  assert.deepEqual(parseGotoQuery('2:300', chapters), [{ kind: 'error', message: 'No such verse' }]);
  assert.deepEqual(parseGotoQuery('115:1', chapters), [{ kind: 'error', message: 'No such verse' }]);
  assert.deepEqual(parseGotoQuery('2:0', chapters), [{ kind: 'error', message: 'No such verse' }]);
});

test('page queries resolve to a page result', () => {
  assert.deepEqual(parseGotoQuery('page 50', chapters), [{ kind: 'page', page: 50 }]);
  assert.deepEqual(parseGotoQuery('p604', chapters), [{ kind: 'page', page: 604 }]);
  assert.deepEqual(parseGotoQuery('pg 1', chapters), [{ kind: 'page', page: 1 }]);
  assert.deepEqual(parseGotoQuery('page 605', chapters), [{ kind: 'error', message: 'No such page' }]);
});

test('juz queries resolve to the first verse of the juz', () => {
  assert.deepEqual(parseGotoQuery('juz 30', chapters), [{ kind: 'verse', chapter: chapters[77], verse: 1 }]);
  assert.deepEqual(parseGotoQuery("juz' 1", chapters), [{ kind: 'verse', chapter: chapters[0], verse: 1 }]);
  assert.deepEqual(parseGotoQuery('juz 31', chapters), [{ kind: 'error', message: 'No such juz' }]);
});

test('a bare surah number resolves to that chapter', () => {
  assert.deepEqual(parseGotoQuery('18', chapters), [{ kind: 'chapter', chapter: chapters[17] }]);
  assert.deepEqual(parseGotoQuery('115', chapters), [{ kind: 'error', message: 'No such surah' }]);
});

test('text queries match transliteration, translation, and Arabic names', () => {
  const kahf = parseGotoQuery('kahf', chapters);
  assert.equal(kahf[0].kind, 'chapter');
  assert.equal(kahf[0].chapter.id, 18);
  assert.equal(parseGotoQuery('الكهف', chapters)[0].chapter.id, 18);
  assert.ok(parseGotoQuery('cave', chapters).some((result) => result.chapter.id === 18));
  assert.ok(parseGotoQuery('zzz-not-a-surah', chapters).length === 0);
});

test('an empty query returns no results', () => {
  assert.deepEqual(parseGotoQuery('   ', chapters), []);
});
