// Import a QUL (qul.tarteel.ai) mushaf download as a pluggable script.
// Input shapes and the manifest contract are documented in
// docs/qul-import.md. Example:
//
//   node scripts/import-qul-mushaf.mjs --script qpc-v2 --kind glyph \
//     --layout layout.json --words script-wbw.json --fonts fonts-v2 \
//     --name "Madani (1421H) — QPC V2" --edition 1421H --source "QUL 61/10/249"
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};

const scriptId = arg('script');
const kind = arg('kind', 'glyph');
const layoutFile = arg('layout');
const wordsFile = arg('words');
const fontsDir = arg('fonts');
const name = arg('name', scriptId);
const edition = arg('edition', '');
const source = arg('source', 'QUL (qul.tarteel.ai)');
if (!scriptId || !['glyph', 'text'].includes(kind) || !layoutFile || !wordsFile) {
  throw new Error('Usage: --script <id> --kind glyph|text --layout <json> --words <json> [--fonts <dir|file>] [--name --edition --source --pages-path --fonts-path --font-family --font-family-prefix]');
}
if (!/^[a-z0-9-]+$/.test(scriptId)) throw new Error(`Invalid script id ${scriptId}`);

const isDb = (file) => /\.(db|sqlite3?)$/i.test(file);

// --layout accepts either the documented JSON shape or the sqlite download
// directly: the `pages` table uses '' (empty string) for NULLs and 0/1 for
// is_centered — normalize both to the JSON shape's null/true.
let layoutRows;
if (isDb(layoutFile)) {
  const { readTable } = await import('./lib/qul-sqlite.mjs');
  layoutRows = (await readTable(layoutFile, 'pages')).map((row) => ({
    page_number: row.page_number,
    line_number: row.line_number,
    line_type: row.line_type,
    is_centered: row.is_centered === true || row.is_centered === 1,
    first_word_id: row.first_word_id === '' ? null : row.first_word_id,
    last_word_id: row.last_word_id === '' ? null : row.last_word_id,
    surah_number: row.surah_number === '' ? null : row.surah_number,
  }));
} else {
  const layoutJson = JSON.parse(await readFile(layoutFile, 'utf8'));
  layoutRows = Array.isArray(layoutJson) ? layoutJson : layoutJson.pages;
}
if (!Array.isArray(layoutRows)) throw new Error('Layout JSON must be an array or { pages: [...] }');

// --words accepts the documented JSON, or the sqlite download: table `words`
// (id = global word_index, location "s:a:w", surah, ayah, word, text per
// lib/exporter/export_quran_word_script.rb; some exports also carry
// char_type_name / line_number / page_number). Rows become the same
// { verse_key, words: [...] } records the JSON path consumes — char_type is
// left absent so the last word per ayah is treated as the end marker.
let verses;
if (isDb(wordsFile)) {
  const { readTable } = await import('./lib/qul-sqlite.mjs');
  const byVerse = new Map();
  for (const row of await readTable(wordsFile, 'words')) {
    const [surah, ayah, position] = String(row.location ?? `${row.surah}:${row.ayah}:${row.word}`).split(':').map(Number);
    const key = `${surah}:${ayah}`;
    if (!byVerse.has(key)) byVerse.set(key, { verse_key: key, words: [] });
    byVerse.get(key).words.push({
      id: row.id ?? row.word_index,
      position: Number(row.word ?? position),
      char_type: row.char_type_name ?? row.char_type ?? undefined,
      text: row.text,
      unicode: row.text_uthmani ?? row.unicode ?? undefined,
      location: row.location ?? `${key}:${position}`,
      line_number: row.line_number ?? undefined,
      page_number: row.page_number ?? undefined,
    });
  }
  for (const verse of byVerse.values()) verse.words.sort((a, b) => a.id - b.id);
  verses = [...byVerse.values()];
} else {
  const wordsJson = JSON.parse(await readFile(wordsFile, 'utf8'));
  verses = Array.isArray(wordsJson) ? wordsJson : Object.values(wordsJson);
}

// Global word-id → word record. QUL layout ranges include ayah-end markers.
const wordsById = new Map();
let nextDenseId = 0;
for (const verse of verses) {
  const [chapterId, verseId] = verse.verse_key.split(':').map(Number);
  const list = verse.words ?? [];
  for (let index = 0; index < list.length; index += 1) {
    const word = list[index];
    const position = word.position ?? index + 1;
    const record = {
      id: word.id ?? ++nextDenseId,
      position,
      line: word.line_number ?? null,
      page: word.page_number ?? null,
      charType: word.char_type ?? (index === list.length - 1 ? 'end' : 'word'),
      code: kind === 'glyph' ? word.text : undefined,
      text: word.unicode ?? word.text,
      chapterId,
      verseId,
    };
    nextDenseId = Math.max(nextDenseId, record.id);
    if (wordsById.has(record.id)) throw new Error(`Duplicate word id ${record.id}`);
    wordsById.set(record.id, record);
  }
}

const pages = new Map();
const pageOf = (number) => {
  if (!pages.has(number)) pages.set(number, { pageNumber: number, words: [], specialLines: [], centeredLines: [] });
  return pages.get(number);
};
let lastSurah = 0;
for (const row of [...layoutRows].sort((a, b) => a.page_number - b.page_number || a.line_number - b.line_number)) {
  const page = pageOf(row.page_number);
  if (row.line_type === 'surah_name') {
    lastSurah = row.surah_number;
    page.specialLines.push({ lineNumber: row.line_number, kind: 'surah-header', chapterId: row.surah_number });
  } else if (row.line_type === 'basmallah') {
    page.specialLines.push({ lineNumber: row.line_number, kind: 'basmala', chapterId: row.surah_number ?? lastSurah });
  } else if (row.line_type === 'ayah') {
    if (row.is_centered) page.centeredLines.push(row.line_number);
    // Words carry explicit line_number/page_number when the source provides
    // them (QUL sqlite words table, our own exports); otherwise the inclusive
    // first_word_id..last_word_id range selects them (QUL ids are dense).
    const selected = [...wordsById.values()].filter((word) => word.id >= row.first_word_id && word.id <= row.last_word_id && (word.line === null || (word.page === row.page_number && word.line === row.line_number)));
    for (const word of selected) {
      page.words.push({
        id: word.id,
        position: word.position,
        charType: word.charType,
        ...(kind === 'glyph' ? { code: word.code } : {}),
        text: word.text,
        lineNumber: row.line_number,
        chapterId: word.chapterId,
        verseId: word.verseId,
      });
    }
  }
}

const pageNumbers = [...pages.keys()].sort((a, b) => a - b);
const linesPerPage = Math.max(...layoutRows.map((row) => row.line_number));
const pagesPath = arg('pages-path', `quran-pages-${scriptId}`);
const fontsPath = arg('fonts-path', `quran-fonts/${scriptId}`);
const pagesDirectory = join(assets, pagesPath);
await mkdir(pagesDirectory, { recursive: true });
for (const pageNumber of pageNumbers) {
  const page = pages.get(pageNumber);
  page.words.sort((a, b) => a.lineNumber - b.lineNumber || a.id - b.id);
  page.specialLines.sort((a, b) => a.lineNumber - b.lineNumber);
  const first = page.words[0];
  const last = page.words.at(-1);
  const output = {
    pageNumber,
    firstVerse: first ? `${first.chapterId}:${first.verseId}` : null,
    lastVerse: last ? `${last.chapterId}:${last.verseId}` : null,
    words: page.words,
    specialLines: page.specialLines,
    ...(page.centeredLines.length ? { centeredLines: page.centeredLines.sort((a, b) => a - b) } : {}),
  };
  await writeFile(join(pagesDirectory, `${pageNumber}.json`), JSON.stringify(output));
}

let fontFile = null;
if (fontsDir) {
  const fontsDirectory = join(assets, fontsPath);
  await mkdir(fontsDirectory, { recursive: true });
  const stat = await import('node:fs/promises').then((fs) => fs.stat(fontsDir));
  if (stat.isDirectory()) {
    const files = (await readdir(fontsDir)).filter((file) => kind === 'text' ? /\.(woff2?|ttf|otf)$/i.test(file) : /^p\d+\.(woff2?|ttf|otf)$/i.test(file));
    for (const file of files) await copyFile(join(fontsDir, file), join(fontsDirectory, file));
    if (kind === 'text' && files.length === 1) fontFile = files[0];
  } else {
    fontFile = basename(fontsDir);
    await copyFile(fontsDir, join(fontsDirectory, fontFile));
  }
}

const manifestFile = join(assets, 'mushaf-manifest.json');
const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
const entry = {
  id: scriptId,
  name,
  kind,
  pages: pageNumbers.at(-1),
  linesPerPage,
  pagesPath,
  fontsPath,
  fontFile: kind === 'text' ? fontFile : null,
  fontFamilyPrefix: kind === 'glyph' ? arg('font-family-prefix', `${scriptId}-p`) : null,
  fontFamily: kind === 'text' ? arg('font-family', `${scriptId}-text`) : null,
  source,
  edition,
};
manifest.scripts = [...manifest.scripts.filter((item) => item.id !== scriptId), entry];
await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Imported ${scriptId}: ${pageNumbers.length} pages, ${wordsById.size} words → ${pagesPath}${fontsDir ? ` + fonts → ${fontsPath}` : ''}`);
