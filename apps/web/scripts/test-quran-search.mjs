import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createQuranIndexLoader, createQuranSearchIndex, findSimilarQuranPhrases, normalizeQuranSearch, searchQuranText, splitHighlightedText } from '../app/quran-search.ts';

const payload = JSON.parse(readFileSync(new URL('../public/quran-search-index-v1.json', import.meta.url), 'utf8'));
const index = createQuranSearchIndex(payload.verses);

test('search index preserves all 6236 verses and their exact bundled Arabic and English text', () => {
  assert.equal(index.verses.length, 6236);
  for (let chapterId = 1; chapterId <= 114; chapterId += 1) {
    const chapter = JSON.parse(readFileSync(new URL(`../public/quran/${chapterId}.json`, import.meta.url), 'utf8'));
    const translated = JSON.parse(readFileSync(new URL(`../public/quran-en/${chapterId}.json`, import.meta.url), 'utf8'));
    for (const verse of chapter.verses) {
      const actual = index.byReference.get(`${chapterId}:${verse.id}`);
      assert.equal(actual.text, verse.text);
      assert.equal(actual.translation, translated.verses[verse.id - 1].translation);
    }
  }
});

test('Arabic phrase search ignores vocalization and presentation forms but preserves consecutive word order', () => {
  assert.equal(normalizeQuranSearch('إِيَّاكَ نَعْبُدُ'), 'اياك نعبد');
  assert.ok(searchQuranText(index, 'إياك نعبد وإياك نستعين').matches.some(({ verse }) => verse.chapterId === 1 && verse.verseId === 5));
  assert.ok(searchQuranText(index, 'مالك يوم الدين').matches.some(({ verse }) => verse.chapterId === 1 && verse.verseId === 4));
  assert.ok(searchQuranText(index, 'اهدنا الصراط المستقيم').matches.some(({ verse }) => verse.chapterId === 1 && verse.verseId === 6));
  assert.equal(searchQuranText(index, 'نستعين نعبد').total, 0);
  const fixtures = createQuranSearchIndex([[1, 1, 'رحمة الله'], [1, 2, 'رحمه الله'], [1, 3, 'رب العالمين']]);
  assert.equal(searchQuranText(fixtures, 'رحمة').total, 1);
  assert.equal(searchQuranText(fixtures, 'عالم').total, 0, 'partial word is not silently treated as the full word');
});

test('English phrase search matches translation text and result limits remain bounded', () => {
  const fixture = createQuranSearchIndex([[1, 1, 'الله', 'In the name of Allah, the Most Merciful.'], [1, 2, 'الحمد', 'All praise is for Allah.']]);
  assert.equal(searchQuranText(fixture, 'NAME OF ALLAH').total, 1);
  assert.equal(searchQuranText(fixture, 'Allah name').total, 0);
  assert.equal(searchQuranText(index, 'الله', 500).matches.length, 20);
  assert.equal(searchQuranText(index, '').total, 0);
  assert.equal(searchQuranText(index, '1:4').total, 0);
});

test('ordinary Arabic spellings find lexical miniature letters in the canonical corpus without adding pronoun consonants', () => {
  const cases = [
    ['وإذ ابتلى إبراهيم', 2, 124],
    ['وآتينا داوود', 4, 163],
    ['وآتينا داود', 17, 55],
    ['إن الله لا يستحيي', 2, 26],
    ['له ما في السماوات', 2, 255],
    ['يضل به كثيرا', 2, 26],
  ];
  for (const [query, chapter, ayah] of cases) {
    const match = searchQuranText(index, query).matches.find(({ verse }) => verse.chapterId === chapter && verse.verseId === ayah);
    assert.ok(match, query);
    const original = payload.verses.find((row) => row[0] === chapter && row[1] === ayah)[2];
    assert.equal(match.verse.text, original, 'search must not rewrite Quran source text');
    const parts = splitHighlightedText(original, match.ranges);
    assert.equal(parts.map((part) => part.text).join(''), original, 'highlight offsets must preserve every source character');
    assert.ok(parts.some((part) => part.highlighted));
  }
  for (const [query, chapter, ayah] of [['وإذ ابتلى إبراهم', 2, 124], ['لهو ما في السماوات', 2, 255], ['يضل بهي كثيرا', 2, 26]]) {
    assert.ok(!searchQuranText(index, query).matches.some(({ verse }) => verse.chapterId === chapter && verse.verseId === ayah), query);
  }
  assert.equal(normalizeQuranSearch('إِبۡرَٰهِـۧمَ'), 'ابرهيم');
  assert.deepEqual(findSimilarQuranPhrases(index, { chapterId: 2, verseId: 124 }), findSimilarQuranPhrases(createQuranSearchIndex(payload.verses), { chapterId: 2, verseId: 124 }), 'similar phrase indexing remains deterministic');
});

test('similar phrases exclude the source, require three consecutive words, and rank longer shared phrases first', () => {
  const fixture = createQuranSearchIndex([[1, 1, 'قال الله رب العالمين'], [1, 2, 'الله رب العالمين'], [1, 3, 'قال الله رب العالمين ثم'], [1, 4, 'الله رب'], [1, 5, 'قال رب الله العالمين']]);
  const matches = findSimilarQuranPhrases(fixture, { chapterId: 1, verseId: 1 });
  assert.deepEqual(matches.map(({ verse, sharedWords }) => [verse.verseId, sharedWords]), [[3, 4], [2, 3]]);
  assert.deepEqual(findSimilarQuranPhrases(fixture, { chapterId: 1, verseId: 4 }), []);
  const actual = findSimilarQuranPhrases(index, { chapterId: 55, verseId: 13 });
  assert.ok(actual.length > 0);
  assert.ok(actual.every(({ verse, sharedWords }) => `${verse.chapterId}:${verse.verseId}` !== '55:13' && sharedWords >= 3));
});

test('highlight segments preserve exact Arabic, merge overlapping matches, and ignore invalid ranges', () => {
  const match = searchQuranText(index, 'اياك نعبد').matches.find(({ verse }) => verse.chapterId === 1);
  const parts = splitHighlightedText(match.verse.text, match.ranges);
  assert.equal(parts.map(({ text }) => text).join(''), match.verse.text);
  assert.ok(parts.some(({ highlighted }) => highlighted));
  assert.deepEqual(splitHighlightedText('abcdef', [{ start: 1, end: 4 }, { start: 3, end: 5 }, { start: -1, end: 3 }]), [{ text: 'a', highlighted: false }, { text: 'bcde', highlighted: true }, { text: 'f', highlighted: false }]);
  assert.deepEqual(splitHighlightedText('<script>x</script>', []), [{ text: '<script>x</script>', highlighted: false }]);
});

test('lazy loader shares one request, retries after failure, and rejects incomplete corpora', async () => {
  let calls = 0;
  const loader = createQuranIndexLoader(async () => { calls += 1; if (calls === 1) throw new Error('offline'); return new Response(JSON.stringify(payload)); });
  await assert.rejects(loader(), /offline/);
  const first = loader();
  assert.equal(loader(), first);
  const loaded = await first;
  assert.equal(loaded.verses.length, 6236);
  assert.equal(calls, 2);
  assert.equal(await loader(), loaded);
  const incomplete = createQuranIndexLoader(async () => new Response(JSON.stringify({ version: 1, verses: [[1, 1, 'الله']] })));
  await assert.rejects(incomplete(), /incomplete/);
});
