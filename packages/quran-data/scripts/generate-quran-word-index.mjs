// Regenerate with: node scripts/generate-quran-word-index.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const counts = Array.from({ length: 114 }, () => []);
const pageEnds = [];
let total = 0;
let previous = [1, 1, 0];
for (let page = 1; page <= 604; page++) {
  const data = JSON.parse(readFileSync(new URL(`../assets/quran-pages-v1/${page}.json`, import.meta.url), 'utf8'));
  assert.equal(data.pageNumber, page);
  for (const word of data.words.filter((word) => word.charType === 'word')) {
    const { chapterId: chapter, verseId: verse, position } = word;
    assert.ok(chapter >= 1 && chapter <= 114 && verse >= 1);
    const sameVerse = chapter === previous[0] && verse === previous[1];
    assert.equal(position, sameVerse ? previous[2] + 1 : 1, `Non-contiguous word on page ${page}`);
    if (!sameVerse) assert.ok((chapter === previous[0] && verse === previous[1] + 1) || (chapter === previous[0] + 1 && verse === 1));
    counts[chapter - 1][verse - 1] = position;
    previous = [chapter, verse, position];
    total++;
  }
  pageEnds.push(total);
}
assert.equal(counts.flat().length, 6236);
assert.equal(previous[0], 114);
assert.equal(previous[1], 6);
const output = `// Generated from all 604 canonical Quran page files. Do not edit by hand.\n// Positions exclude verse markers. Page boundaries are one-based word ordinals.\nexport const VERSE_WORD_COUNTS = ${JSON.stringify(counts)};\nexport const PAGE_END_ORDINALS = ${JSON.stringify(pageEnds)};\n`;
const target = new URL('../../recitation-core/src/quran-word-index.js', import.meta.url);
writeFileSync(target, output);
console.log(`Indexed ${total} words, 6,236 verses and 604 pages: ${fileURLToPath(target)}`);
