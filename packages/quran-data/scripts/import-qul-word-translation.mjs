// Import a QUL (qul.tarteel.ai) word-by-word translation download (json or
// sqlite) into assets/word-translations/<id>/<chapter>.json plus the
// word-translations catalog. Input shapes are documented in
// docs/qul-import.md. Example:
//
//   node scripts/import-qul-word-translation.mjs --input wbw.json \
//     --id en-wbw-qul --name "English word by word (QUL)" --language en \
//     --qul 69 --license "see QUL resource page"
//
// The exported functions take normalized rows so the test suite can drive
// them with synthetic fixtures.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readTable } from './lib/qul-sqlite.mjs';
import { loadVerseWordCounts } from './lib/verse-word-counts.mjs';
import { LANGUAGE_NAMES } from './lib/language-names.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const WB_DIR = join(assets, 'word-translations');

const isDb = (file) => /\.(db|sqlite3?)$/i.test(file);
const stripHtml = (text) => String(text ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

/** Normalize any QUL wbw export into [{ surah, ayah, word, text }] rows. */
export function rowsFromJson(json) {
  const rows = [];
  for (const [location, text] of Object.entries(json)) {
    const [surah, ayah, word] = location.split(':').map(Number);
    rows.push({ surah, ayah, word, text });
  }
  return rows;
}

export function rowsFromSqlite(rows) {
  return rows.map((row) => ({
    surah: Number(row.surah_number),
    ayah: Number(row.ayah_number),
    word: Number(row.word_number),
    text: row.text,
  }));
}

/**
 * → { chapters: Map<surahNumber, { id, chapter, verses }>, warnings }.
 * verses["<verseNumber>"] is a dense array 1..n where n = max(word position
 * seen, our word count for the verse); missing positions are "".
 */
export function convertWordTranslation(rows, options = {}) {
  const { id, wordCounts } = options;
  const warnings = [];
  const chapters = new Map();
  const byVerse = new Map();
  for (const row of rows) {
    if (!row.surah || !row.ayah || !row.word) continue;
    const key = `${row.surah}:${row.ayah}`;
    if (!byVerse.has(key)) byVerse.set(key, new Map());
    byVerse.get(key).set(row.word, stripHtml(row.text));
  }
  for (const [key, glosses] of byVerse) {
    const [surah, ayah] = key.split(':').map(Number);
    const expected = wordCounts.get(key) ?? 0;
    const size = Math.max(expected, ...glosses.keys());
    const verse = Array.from({ length: size }, (_, index) => glosses.get(index + 1) ?? '');
    if (glosses.size !== expected) {
      warnings.push(`${key}: ${glosses.size} glosses vs ${expected} words`);
    }
    if (!chapters.has(surah)) chapters.set(surah, { id, chapter: surah, verses: {} });
    chapters.get(surah).verses[String(ayah)] = verse;
  }
  return { chapters, warnings };
}

/** Insert or replace an entry in the word-translations catalog, sorted by
 * languageName then name. `existing` may be null. */
export function mergeWordTranslationCatalog(existing, entry) {
  const list = (existing?.wordTranslations ?? []).filter((item) => item.id !== entry.id);
  list.push(entry);
  list.sort((a, b) => a.languageName.localeCompare(b.languageName) || a.name.localeCompare(b.name));
  return { version: 1, wordTranslations: list };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const input = arg('input');
  const id = arg('id');
  const name = arg('name');
  const language = arg('language');
  const qul = arg('qul', null);
  const license = arg('license', null);
  if (!input || !id || !name || !language) {
    throw new Error('Usage: --input <file.json|file.db> --id <id> --name "<Name>" --language <code> [--qul <id>] [--license "<text>"]');
  }
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Invalid id ${id}`);

  const rows = isDb(input)
    ? rowsFromSqlite(await readTable(input, 'word_translation'))
    : rowsFromJson(JSON.parse(await readFile(input, 'utf8')));
  const wordCounts = await loadVerseWordCounts();
  const { chapters, warnings } = convertWordTranslation(rows, { id, wordCounts });

  const outDir = join(WB_DIR, id);
  for (const [chapter, data] of [...chapters].sort(([a], [b]) => a - b)) {
    await mkdir(outDir, { recursive: true });
    await writeFile(join(outDir, `${chapter}.json`), JSON.stringify(data));
  }
  for (const warning of warnings.slice(0, 20)) console.warn(`warning: ${warning}`);
  if (warnings.length > 20) console.warn(`warning: +${warnings.length - 20} more verse(s) with mismatched gloss counts`);

  const entry = {
    id,
    name,
    language,
    languageName: LANGUAGE_NAMES[language] ?? language,
    license,
    path: `word-translations/${id}`,
  };
  const catalogFile = join(WB_DIR, 'catalog.json');
  const existing = JSON.parse(await readFile(catalogFile, 'utf8').catch(() => 'null'));
  const catalog = mergeWordTranslationCatalog(existing, entry);
  await writeFile(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);
  console.log(`wrote ${chapters.size} chapter files to ${outDir}; catalog has ${catalog.wordTranslations.length} entries`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
