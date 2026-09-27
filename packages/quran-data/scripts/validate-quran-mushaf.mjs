import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const expectedAyahs = 6236;
const expectedWords = 77429;

// Per-chapter ayah counts from the bundled text chapters.
const chapterVerses = [];
for (let chapter = 1; chapter <= 114; chapter += 1) {
  const data = JSON.parse(await readFile(join(root, 'assets', 'quran', `${chapter}.json`), 'utf8'));
  chapterVerses.push(data.verses?.length ?? data.total_verses);
}

const args = process.argv.slice(2);
const onlyScript = args.includes('--script') ? args[args.indexOf('--script') + 1] : null;

const manifest = JSON.parse(await readFile(join(root, 'assets', 'mushaf-manifest.json'), 'utf8'));
const scripts = onlyScript ? manifest.scripts.filter((script) => script.id === onlyScript) : manifest.scripts;
if (!scripts.length) throw new Error(onlyScript ? `Unknown mushaf script ${onlyScript}` : 'mushaf-manifest.json lists no scripts');

for (const script of scripts) {
  const pagesDirectory = join(root, 'assets', script.pagesPath);
  const fontsDirectory = join(root, 'assets', script.fontsPath);
  const expectedPages = script.pages;
  const linesPerPage = script.linesPerPage;

  const pageFiles = (await readdir(pagesDirectory)).filter((name) => /^\d+\.json$/.test(name));
  if (pageFiles.length !== expectedPages) throw new Error(`${script.id}: expected ${expectedPages} page files, found ${pageFiles.length}`);
  if (script.kind === 'glyph') {
    const fontFiles = (await readdir(fontsDirectory)).filter((name) => /^p\d+\.(woff2|ttf|otf)$/.test(name));
    if (fontFiles.length !== expectedPages) throw new Error(`${script.id}: expected ${expectedPages} page fonts, found ${fontFiles.length}`);
  } else {
    // fontFile null = render Unicode text through the system font stack.
    const fontFile = join(fontsDirectory, script.fontFile ?? '');
    const fontSize = script.fontFile ? await stat(fontFile).then((info) => info.size).catch(() => 0) : 0;
    if (script.fontFile && !fontSize) throw new Error(`${script.id}: shared font ${script.fontFile} is missing or empty`);
    if (!script.fontFile) console.warn(`${script.id}: no shared font configured; using system fonts`);
  }

  let ayahEnds = 0;
  let quranWords = 0;
  let headers = 0;
  let basmalas = 0;
  let previousVerse = [1, 0];
  const seenVerses = new Set();

  for (let pageNumber = 1; pageNumber <= expectedPages; pageNumber += 1) {
    const page = JSON.parse(await readFile(join(pagesDirectory, `${pageNumber}.json`), 'utf8'));
    if (page.pageNumber !== pageNumber) throw new Error(`${script.id}: page ${pageNumber} has the wrong page number`);
    if (script.kind === 'glyph') {
      let fontSize = 0;
      for (const extension of ['woff2', 'woff', 'ttf', 'otf']) {
        fontSize = await stat(join(fontsDirectory, `p${pageNumber}.${extension}`)).then((info) => info.size).catch(() => 0);
        if (fontSize) break;
      }
      if (!fontSize) throw new Error(`${script.id}: page ${pageNumber} has a missing or empty font`);
    }

    const occupied = new Set();
    let previousLine = 0;
    for (const word of page.words) {
      if (word.lineNumber < 1 || word.lineNumber > linesPerPage) throw new Error(`${script.id}: page ${pageNumber} has a word outside lines 1–${linesPerPage}`);
      if (word.lineNumber < previousLine) throw new Error(`${script.id}: page ${pageNumber} word lines are not monotonic`);
      previousLine = word.lineNumber;
      occupied.add(word.lineNumber);
      if (word.charType === 'word') quranWords += 1;
      if (script.kind === 'glyph' && typeof word.code !== 'string') throw new Error(`${script.id}: page ${pageNumber} glyph word is missing its code`);
      if (script.kind === 'text' && typeof word.text !== 'string') throw new Error(`${script.id}: page ${pageNumber} text word is missing text`);
      if (word.charType === 'end') {
        ayahEnds += 1;
        const key = `${word.chapterId}:${word.verseId}`;
        if (seenVerses.has(key)) throw new Error(`${script.id}: duplicate ayah end ${key}`);
        seenVerses.add(key);
        const expectedSameChapter = word.chapterId === previousVerse[0] && word.verseId === previousVerse[1] + 1;
        const expectedNextChapter = word.chapterId === previousVerse[0] + 1 && word.verseId === 1;
        if (!expectedSameChapter && !expectedNextChapter) throw new Error(`${script.id}: unexpected ayah order at ${key}`);
        previousVerse = [word.chapterId, word.verseId];
      }
    }

    for (const line of page.specialLines) {
      if (line.lineNumber < 1 || line.lineNumber > linesPerPage) throw new Error(`${script.id}: page ${pageNumber} has a special row outside lines 1–${linesPerPage}`);
      if (occupied.has(line.lineNumber)) throw new Error(`${script.id}: page ${pageNumber}, line ${line.lineNumber} contains both Quran text and decoration`);
      occupied.add(line.lineNumber);
      if (line.kind === 'surah-header') headers += 1;
      if (line.kind === 'basmala') {
        if (line.chapterId === 1 || line.chapterId === 9) throw new Error(`${script.id}: page ${pageNumber} has a forbidden separate Bismillah`);
        basmalas += 1;
      }
    }

    if (expectedPages === 604 && pageNumber > 2 && occupied.size !== linesPerPage) throw new Error(`${script.id}: page ${pageNumber} fills ${occupied.size}/${linesPerPage} physical rows`);
  }

  if (previousVerse[0] !== 114 || previousVerse[1] !== 6) throw new Error(`${script.id}: the final ayah is not 114:6`);
  if (ayahEnds !== expectedAyahs || seenVerses.size !== expectedAyahs) throw new Error(`${script.id}: expected ${expectedAyahs} ayahs, found ${ayahEnds}`);
  if (expectedPages === 604) {
    if (quranWords !== expectedWords) throw new Error(`${script.id}: expected ${expectedWords} words, found ${quranWords}`);
    if (headers !== 114) throw new Error(`${script.id}: expected 114 Surah headers, found ${headers}`);
    if (basmalas !== 112) throw new Error(`${script.id}: expected 112 separate Bismillah rows, found ${basmalas}`);
  }

  console.log(`${script.id}: validated ${expectedPages} pages, ${quranWords} words, ${ayahEnds} ayahs, ${headers} Surah headers, ${basmalas} Bismillah rows.`);
}

if (!onlyScript) {
  // Translation and tafsir catalogs (generated by fetch-tarteel-assets.mjs):
  // every entry's files must exist and carry the right verse counts.
  const translationsCatalog = await readFile(join(root, 'assets', 'translations', 'catalog.json'), 'utf8').catch(() => null);
  if (translationsCatalog) {
    const { translations } = JSON.parse(translationsCatalog);
    for (const entry of translations ?? []) {
      const data = JSON.parse(await readFile(join(root, 'assets', entry.file), 'utf8'));
      if (!Array.isArray(data.chapters) || data.chapters.length !== 114) throw new Error(`translation ${entry.id}: expected 114 chapters`);
      for (let chapter = 0; chapter < 114; chapter += 1) {
        if (data.chapters[chapter].length !== chapterVerses[chapter]) throw new Error(`translation ${entry.id}: chapter ${chapter + 1} has ${data.chapters[chapter].length} verses, expected ${chapterVerses[chapter]}`);
      }
    }
    console.log(`translations: validated ${translations.length} catalog entries.`);
  }
  const tafsirCatalog = await readFile(join(root, 'assets', 'tafsir', 'catalog.json'), 'utf8').catch(() => null);
  if (tafsirCatalog) {
    const { tafsirs } = JSON.parse(tafsirCatalog);
    for (const entry of tafsirs ?? []) {
      for (let chapter = 1; chapter <= 114; chapter += 1) {
        const data = JSON.parse(await readFile(join(root, 'assets', entry.path, `${chapter}.json`), 'utf8'));
        if (data.chapter !== chapter || !Array.isArray(data.ayahs) || data.ayahs.length !== chapterVerses[chapter - 1]) {
          throw new Error(`tafsir ${entry.id}: chapter ${chapter} has ${data.ayahs?.length} ayahs, expected ${chapterVerses[chapter - 1]}`);
        }
      }
    }
    console.log(`tafsir: validated ${tafsirs.length} catalog entries.`);
  }
}
