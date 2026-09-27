// Export a script's pages/fonts into the QUL-compatible JSON shapes documented
// in docs/qul-import.md (layout rows + word-by-word script JSON). Used by the
// roundtrip test to prove import-qul-mushaf.mjs reproduces our page format.
//
//   node scripts/export-qul-shape.mjs --script qpc-v1 --out /tmp/qul-export
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};

const manifest = JSON.parse(await readFile(join(root, 'assets', 'mushaf-manifest.json'), 'utf8'));
const scriptId = arg('script', manifest.default);
const script = manifest.scripts.find((entry) => entry.id === scriptId);
if (!script) throw new Error(`Unknown script ${scriptId}`);
const out = arg('out');
if (!out) throw new Error('--out <dir> is required');

// Centered lines carried in app code rather than the page files; exported as
// the layout's is_centered flag so an import can reproduce them.
const centeredMushafLines = {
  255: [2], 528: [9], 534: [6], 545: [6], 586: [1], 593: [2], 594: [5],
  600: [10], 602: [5, 15], 603: [10, 15], 604: [4, 9, 14, 15],
};

const layoutRows = [];
const verses = new Map();
for (let pageNumber = 1; pageNumber <= script.pages; pageNumber += 1) {
  const page = JSON.parse(await readFile(join(root, 'assets', script.pagesPath, `${pageNumber}.json`), 'utf8'));
  for (const special of page.specialLines ?? []) {
    layoutRows.push({
      page_number: pageNumber,
      line_number: special.lineNumber,
      line_type: special.kind === 'surah-header' ? 'surah_name' : 'basmallah',
      is_centered: true,
      first_word_id: null,
      last_word_id: null,
      surah_number: special.chapterId,
    });
  }
  const byLine = new Map();
  for (const word of page.words) {
    const key = `${word.chapterId}:${word.verseId}`;
    if (!verses.has(key)) verses.set(key, { verse_key: key, script_type: script.id === 'qpc-v1' ? 'code_v1' : 'text', font_family: '', page_number: pageNumber, words: [] });
    verses.get(key).words.push({
      id: word.id,
      position: word.position,
      char_type: word.charType,
      text: word.code ?? word.text,
      unicode: word.text,
      location: `${key}:${word.position}`,
      line_number: word.lineNumber,
      page_number: pageNumber,
    });
    const line = byLine.get(word.lineNumber) ?? [];
    line.push(word);
    byLine.set(word.lineNumber, line);
  }
  for (const [lineNumber, words] of [...byLine].sort(([a], [b]) => a - b)) {
    layoutRows.push({
      page_number: pageNumber,
      line_number: lineNumber,
      line_type: 'ayah',
      is_centered: pageNumber <= 2 || (centeredMushafLines[pageNumber] ?? []).includes(lineNumber) || (page.centeredLines ?? []).includes(lineNumber),
      first_word_id: Math.min(...words.map((word) => word.id)),
      last_word_id: Math.max(...words.map((word) => word.id)),
      surah_number: null,
    });
  }
}

layoutRows.sort((a, b) => a.page_number - b.page_number || a.line_number - b.line_number);
await mkdir(out, { recursive: true });
await writeFile(join(out, 'layout.json'), JSON.stringify({ pages: layoutRows }));
const ordered = [...verses.values()].sort((a, b) => a.verse_key.localeCompare(b.verse_key, undefined, { numeric: true }));
await writeFile(join(out, 'words.json'), JSON.stringify(Object.fromEntries(ordered.map((verse) => [verse.verse_key, verse]))));
console.log(`Exported ${layoutRows.length} layout rows and ${ordered.length} verses for ${scriptId} to ${out}`);
