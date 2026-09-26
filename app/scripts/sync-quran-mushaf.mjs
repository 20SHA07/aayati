import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pagesDirectory = join(root, 'public', 'quran-pages-v1');
const fontsDirectory = join(root, 'public', 'quran-fonts', 'v1');
const totalPages = 604;
const apiBase = 'https://api.quran.com/api/v4/verses/by_page';
const fontBase = 'https://verses.quran.foundation/fonts/quran/hafs/v1/woff2';

await mkdir(pagesDirectory, { recursive: true });
await mkdir(fontsDirectory, { recursive: true });

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function fetchWithRetry(url, attempts = 5) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { 'user-agent': 'Hifz Quran prototype asset sync' } });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await wait(350 * attempt);
    }
  }
  throw lastError;
}

async function mapConcurrent(values, concurrency, worker) {
  let cursor = 0;
  const runners = Array.from({ length: concurrency }, async () => {
    while (cursor < values.length) {
      const index = cursor;
      cursor += 1;
      await worker(values[index], index);
    }
  });
  await Promise.all(runners);
}

const pageNumbers = Array.from({ length: totalPages }, (_, index) => index + 1);
const pageData = new Array(totalPages);

console.log('Fetching canonical 1405H/QCF V1 page and line data…');
await mapConcurrent(pageNumbers, 10, async (pageNumber, index) => {
  const apiUrl = `${apiBase}/${pageNumber}?words=true&word_fields=code_v1,text_qpc_hafs,line_number,page_number&per_page=50&mushaf=2`;
  const response = await fetchWithRetry(apiUrl);
  const payload = await response.json();
  const words = payload.verses.flatMap((verse) => {
    const [chapterId, verseId] = verse.verse_key.split(':').map(Number);
    return verse.words.map((word) => ({
      id: word.id,
      position: word.position,
      charType: word.char_type_name,
      code: word.code_v1,
      text: word.text_qpc_hafs,
      lineNumber: word.line_number,
      chapterId,
      verseId,
    }));
  });
  const invalidWord = words.find((word) => word.lineNumber < 1 || word.lineNumber > 15);
  if (invalidWord) throw new Error(`Page ${pageNumber} has an invalid line number`);
  pageData[index] = {
    pageNumber,
    firstVerse: payload.verses[0]?.verse_key ?? null,
    lastVerse: payload.verses.at(-1)?.verse_key ?? null,
    words,
    specialLines: [],
  };
  if (pageNumber % 50 === 0 || pageNumber === totalPages) console.log(`  page data ${pageNumber}/${totalPages}`);
});

const occupiedLines = pageData.map((page) => new Set(page.words.map((word) => word.lineNumber)));
const reservedLines = pageData.map(() => new Set());

function findPreviousEmptySlot(startPage, startLine) {
  let pageNumber = startPage;
  let lineNumber = startLine;
  while (pageNumber >= 1) {
    if (lineNumber < 1) {
      pageNumber -= 1;
      lineNumber = 15;
      continue;
    }
    const pageIndex = pageNumber - 1;
    if (!occupiedLines[pageIndex].has(lineNumber) && !reservedLines[pageIndex].has(lineNumber)) {
      reservedLines[pageIndex].add(lineNumber);
      return { pageNumber, lineNumber };
    }
    lineNumber -= 1;
  }
  throw new Error('Could not find a free Mushaf line for a chapter opening');
}

const chapterStarts = [];
for (const page of pageData) {
  for (const word of page.words) {
    if (word.verseId === 1 && word.position === 1 && !chapterStarts.some((item) => item.chapterId === word.chapterId)) {
      chapterStarts.push({ chapterId: word.chapterId, pageNumber: page.pageNumber, lineNumber: word.lineNumber });
    }
  }
}

if (chapterStarts.length !== 114) throw new Error(`Expected 114 chapter starts, found ${chapterStarts.length}`);

for (const start of chapterStarts) {
  let cursorPage = start.pageNumber;
  let cursorLine = start.lineNumber - 1;
  if (start.chapterId !== 1 && start.chapterId !== 9) {
    const basmalaSlot = findPreviousEmptySlot(cursorPage, cursorLine);
    pageData[basmalaSlot.pageNumber - 1].specialLines.push({
      lineNumber: basmalaSlot.lineNumber,
      kind: 'basmala',
      chapterId: start.chapterId,
    });
    cursorPage = basmalaSlot.pageNumber;
    cursorLine = basmalaSlot.lineNumber - 1;
  }
  const headerSlot = findPreviousEmptySlot(cursorPage, cursorLine);
  pageData[headerSlot.pageNumber - 1].specialLines.push({
    lineNumber: headerSlot.lineNumber,
    kind: 'surah-header',
    chapterId: start.chapterId,
  });
}

let wordCount = 0;
let verseEndCount = 0;
for (const page of pageData) {
  page.specialLines.sort((left, right) => left.lineNumber - right.lineNumber);
  wordCount += page.words.filter((word) => word.charType === 'word').length;
  verseEndCount += page.words.filter((word) => word.charType === 'end').length;
  await writeFile(join(pagesDirectory, `${page.pageNumber}.json`), JSON.stringify(page));
}

console.log('Downloading the 604 official per-page QCF V1 fonts…');
await mapConcurrent(pageNumbers, 10, async (pageNumber) => {
  const destination = join(fontsDirectory, `p${pageNumber}.woff2`);
  try {
    if ((await stat(destination)).size > 1000) return;
  } catch {
    // Missing fonts are downloaded below.
  }
  const response = await fetchWithRetry(`${fontBase}/p${pageNumber}.woff2`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 1000) throw new Error(`Page ${pageNumber} font download is unexpectedly small`);
  await writeFile(destination, buffer);
  if (pageNumber % 50 === 0 || pageNumber === totalPages) console.log(`  page font ${pageNumber}/${totalPages}`);
});

const fontBytes = (await Promise.all(pageNumbers.map(async (pageNumber) => (await stat(join(fontsDirectory, `p${pageNumber}.woff2`))).size))).reduce((sum, size) => sum + size, 0);
const manifest = {
  layout: 'King Fahd Complex Madinah Mushaf 1405H, QCF V1',
  pages: totalPages,
  linesPerFullPage: 15,
  chapters: chapterStarts.length,
  quranWords: wordCount,
  verseEndMarkers: verseEndCount,
  fontBytes,
  sources: {
    content: 'https://api.quran.com/api/v4',
    fonts: fontBase,
    documentation: 'https://github.com/quran/qf-api-docs/blob/main/docs/tutorials/fonts/font-rendering.md',
  },
};
await writeFile(join(pagesDirectory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

// Read one written file back so a partial/empty write cannot silently pass.
JSON.parse(await readFile(join(pagesDirectory, '604.json'), 'utf8'));
console.log(`Done: ${totalPages} pages, ${wordCount} words, ${verseEndCount} verse markers, ${(fontBytes / 1024 / 1024).toFixed(1)} MB of fonts.`);
