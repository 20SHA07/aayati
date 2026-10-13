// Verse → word count map derived from the reference pages
// (assets/quran-pages-v1), matching scripts/generate-recitation-segments.mjs:
// only words with charType 'word' count (ayah-end markers are excluded).
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultPagesDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'quran-pages-v1');

export async function loadVerseWordCounts(pagesDir = defaultPagesDir) {
  const counts = new Map();
  for (const file of await readdir(pagesDir)) {
    if (!/^\d+\.json$/.test(file)) continue;
    const page = JSON.parse(await readFile(join(pagesDir, file), 'utf8'));
    for (const word of page.words) {
      if (word.charType !== 'word') continue;
      const key = `${word.chapterId}:${word.verseId}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}
