import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pagesDirectory = join(root, 'public', 'quran-pages-v1');
const fontsDirectory = join(root, 'public', 'quran-fonts', 'v1');
const expectedPages = 604;
const expectedAyahs = 6236;

const pageFiles = (await readdir(pagesDirectory)).filter((name) => /^\d+\.json$/.test(name));
const fontFiles = (await readdir(fontsDirectory)).filter((name) => /^p\d+\.woff2$/.test(name));
if (pageFiles.length !== expectedPages) throw new Error(`Expected ${expectedPages} page files, found ${pageFiles.length}`);
if (fontFiles.length !== expectedPages) throw new Error(`Expected ${expectedPages} page fonts, found ${fontFiles.length}`);

let ayahEnds = 0;
let quranWords = 0;
let headers = 0;
let basmalas = 0;
let previousVerse = [1, 0];
const seenVerses = new Set();

for (let pageNumber = 1; pageNumber <= expectedPages; pageNumber += 1) {
  const page = JSON.parse(await readFile(join(pagesDirectory, `${pageNumber}.json`), 'utf8'));
  if (page.pageNumber !== pageNumber) throw new Error(`Page ${pageNumber} has the wrong page number`);
  if (!(await stat(join(fontsDirectory, `p${pageNumber}.woff2`))).size) throw new Error(`Page ${pageNumber} has an empty font`);

  const occupied = new Set();
  let previousLine = 0;
  for (const word of page.words) {
    if (word.lineNumber < 1 || word.lineNumber > 15) throw new Error(`Page ${pageNumber} has a word outside lines 1–15`);
    if (word.lineNumber < previousLine) throw new Error(`Page ${pageNumber} word lines are not monotonic`);
    previousLine = word.lineNumber;
    occupied.add(word.lineNumber);
    if (word.charType === 'word') quranWords += 1;
    if (word.charType === 'end') {
      ayahEnds += 1;
      const key = `${word.chapterId}:${word.verseId}`;
      if (seenVerses.has(key)) throw new Error(`Duplicate ayah end ${key}`);
      seenVerses.add(key);
      const expectedSameChapter = word.chapterId === previousVerse[0] && word.verseId === previousVerse[1] + 1;
      const expectedNextChapter = word.chapterId === previousVerse[0] + 1 && word.verseId === 1;
      if (!expectedSameChapter && !expectedNextChapter) throw new Error(`Unexpected ayah order at ${key}`);
      previousVerse = [word.chapterId, word.verseId];
    }
  }

  for (const line of page.specialLines) {
    if (line.lineNumber < 1 || line.lineNumber > 15) throw new Error(`Page ${pageNumber} has a special row outside lines 1–15`);
    if (occupied.has(line.lineNumber)) throw new Error(`Page ${pageNumber}, line ${line.lineNumber} contains both Quran text and decoration`);
    occupied.add(line.lineNumber);
    if (line.kind === 'surah-header') headers += 1;
    if (line.kind === 'basmala') {
      if (line.chapterId === 1 || line.chapterId === 9) throw new Error(`Page ${pageNumber} has a forbidden separate Bismillah`);
      basmalas += 1;
    }
  }

  if (pageNumber > 2 && occupied.size !== 15) throw new Error(`Page ${pageNumber} fills ${occupied.size}/15 physical rows`);
}

if (previousVerse[0] !== 114 || previousVerse[1] !== 6) throw new Error('The final ayah is not 114:6');
if (ayahEnds !== expectedAyahs || seenVerses.size !== expectedAyahs) throw new Error(`Expected ${expectedAyahs} ayahs, found ${ayahEnds}`);
if (headers !== 114) throw new Error(`Expected 114 Surah headers, found ${headers}`);
if (basmalas !== 112) throw new Error(`Expected 112 separate Bismillah rows, found ${basmalas}`);

console.log(`Validated ${expectedPages} pages, ${expectedPages * 15} physical row slots, ${quranWords} words, ${ayahEnds} ayahs, ${headers} Surah headers, ${basmalas} Bismillah rows, and ${fontFiles.length} page fonts.`);
