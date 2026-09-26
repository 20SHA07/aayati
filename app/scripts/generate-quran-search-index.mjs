// Rebuild only from the Quran text already bundled and validated by this app.
import { readFile, writeFile } from 'node:fs/promises';

const verses = [];
for (let chapterId = 1; chapterId <= 114; chapterId += 1) {
  const chapter = JSON.parse(await readFile(new URL(`../public/quran/${chapterId}.json`, import.meta.url), 'utf8'));
  const translated = JSON.parse(await readFile(new URL(`../public/quran-en/${chapterId}.json`, import.meta.url), 'utf8'));
  if (chapter.id !== chapterId || chapter.verses.length !== chapter.total_verses) throw new Error(`Invalid chapter ${chapterId}`);
  chapter.verses.forEach((verse, position) => {
    const translation = translated.verses[position];
    if (verse.id !== position + 1 || translation.id !== verse.id || translation.text !== verse.text) throw new Error(`Text mismatch ${chapterId}:${verse.id}`);
    verses.push([chapterId, verse.id, verse.text, translation.translation]);
  });
}
if (verses.length !== 6236) throw new Error('Incomplete Quran text');
const output = JSON.stringify({ version: 1, source: 'Bundled quran and quran-en chapter files; quran-json 3.1.2', verses });
await writeFile(new URL('../public/quran-search-index-v1.json', import.meta.url), output + '\n', 'utf8');
console.log(`Wrote ${verses.length} verified verses (${Buffer.byteLength(output)} bytes).`);
