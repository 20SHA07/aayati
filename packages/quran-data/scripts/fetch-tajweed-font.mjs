// Fetches the KFGQPC V4 colour (tajweed) page fonts from the Quran Foundation
// font server and builds the matching page JSON: the quran-pages-v1 pages, line
// breaks and headers unchanged, with V4 glyph codes. The 1441H print the font
// follows ends a few pages elsewhere, so a word drawn by a neighbouring page's
// font carries `fontPage`, and the page lists those in `fontPages`. Keeping the
// 1405H layout keeps every page number in the app valid. Outputs are committed
// (licence confirmed by the project owner, 2026-12-19).
// Re-runnable; existing files are kept and every font is checked against
// scripts/tajweed-font.sha256.json.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const fontDir = join(assets, 'quran-fonts/v4-tajweed');
const pageDir = join(assets, 'quran-pages-v4-tajweed');
const lockFile = join(root, 'scripts/tajweed-font.sha256.json');
const fontUrl = (page) => `https://verses.quran.foundation/fonts/quran/hafs/v4/colrv1/woff2/p${page}.woff2`;
const wordsUrl = (page) => `https://api.quran.com/api/v4/verses/by_page/${page}?words=true&word_fields=code_v2,v2_page&per_page=50&mushaf=19`;
const PAGES = 604;

mkdirSync(fontDir, { recursive: true });
mkdirSync(pageDir, { recursive: true });
const lock = existsSync(lockFile) ? JSON.parse(readFileSync(lockFile, 'utf8')) : {};

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response;
    } catch (error) {
      if (attempt === 4) throw new Error(`${url}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
}

const words = new Map();
for (let page = 1; page <= PAGES; page++) {
  for (const word of JSON.parse(readFileSync(join(assets, `quran-pages-v1/${page}.json`), 'utf8')).words) words.set(word.id, word);
}

async function fetchPage(page) {
  const fontFile = join(fontDir, `p${page}.woff2`);
  const bytes = existsSync(fontFile) ? readFileSync(fontFile) : Buffer.from(await (await get(fontUrl(page))).arrayBuffer());
  if (bytes.toString('latin1', 0, 4) !== 'wOF2') throw new Error(`page ${page}: not a WOFF2 font`);
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (lock[page] && lock[page] !== hash) throw new Error(`page ${page}: font does not match the recorded hash`);
  lock[page] = hash;
  writeFileSync(fontFile, bytes);

  const pageFile = join(pageDir, `${page}.json`);
  if (existsSync(pageFile)) return;
  const { verses, pagination } = await (await get(wordsUrl(page))).json();
  if (pagination?.next_page) throw new Error(`page ${page}: more than one page of verses`);
  const glyphs = new Map(verses.flatMap((verse) => verse.words).map((word) => [word.id, word]));
  const original = JSON.parse(readFileSync(join(assets, `quran-pages-v1/${page}.json`), 'utf8'));
  const fontPages = new Set();
  const out = original.words.map((word) => {
    const glyph = glyphs.get(word.id);
    if (!glyph?.code_v2 || !glyph.v2_page) throw new Error(`page ${page}: no V4 glyph for word ${word.id}`);
    if (glyph.v2_page === page) return { ...word, code: glyph.code_v2 };
    fontPages.add(glyph.v2_page);
    return { ...word, code: glyph.code_v2, fontPage: glyph.v2_page };
  });
  writeFileSync(pageFile, JSON.stringify({ ...original, words: out, ...(fontPages.size ? { fontPages: [...fontPages] } : {}) }));
}

let next = 1;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next <= PAGES) {
    const page = next++;
    await fetchPage(page);
    if (page % 100 === 0) console.log(`page ${page}`);
  }
}));
writeFileSync(lockFile, `${JSON.stringify(lock, null, 1)}\n`);

let total = 0;
let shared = 0;
for (let page = 1; page <= PAGES; page++) {
  const built = JSON.parse(readFileSync(join(pageDir, `${page}.json`), 'utf8'));
  total += built.words.length;
  if (built.fontPages) shared++;
}
if (total !== words.size) throw new Error(`word coverage ${total} of ${words.size}`);
console.log(`${PAGES} pages, ${total} words; pages that also use a neighbouring font: ${shared}`);
