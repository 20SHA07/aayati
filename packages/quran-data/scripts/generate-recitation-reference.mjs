import { readFile, writeFile } from 'node:fs/promises';
import { VERSE_WORD_COUNTS } from '../../recitation-core/src/quran-word-index.js';

const words = [];
let chapterId = 1; let verseId = 1; let position = 1;
for (let pageNumber = 1; pageNumber <= 604; pageNumber++) {
  const page = JSON.parse(await readFile(new URL(`../assets/quran-pages-v1/${pageNumber}.json`, import.meta.url), 'utf8'));
  for (const word of page.words.filter((word) => word.charType === 'word')) {
    if (word.chapterId !== chapterId || word.verseId !== verseId || word.position !== position) throw new Error('Canonical word order mismatch');
    words.push(word.text);
    if (++position > VERSE_WORD_COUNTS[chapterId - 1][verseId - 1]) {
      position = 1;
      if (++verseId > VERSE_WORD_COUNTS[chapterId - 1].length) { chapterId++; verseId = 1; }
    }
  }
}
if (chapterId !== 115 || words.length !== 77429) throw new Error('Incomplete reference');
const output = JSON.stringify({ version: 1, words });
await writeFile(new URL('../assets/quran-reference-v1.json', import.meta.url), output + '\n');
console.log(`Verified and wrote ${words.length} canonical reference words (${Buffer.byteLength(output)} bytes).`);
