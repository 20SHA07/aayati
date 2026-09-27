// Fetch per-word audio segments for one quran.com reciter (API v4) and write
// assets/recitation-segments/<slug>.json.
//
//   node scripts/generate-recitation-segments.mjs --reciter 7 --slug alafasy --name "Mishari Rashid Alafasy"
//
// Segments arrive as [index, wordPosition, startMs, endMs]; we keep only
// [position, startMs, endMs]. Every ayah must have segments and each position
// must be within our page-data word count for that verse.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const reciterId = Number(arg('reciter'));
const slug = arg('slug', `reciter-${reciterId}`);
const name = arg('name', slug);
const outFile = arg('out', join(root, 'assets', 'recitation-segments', `${slug}.json`));
if (!reciterId) throw new Error('Usage: --reciter <quran.com recitation id> [--slug --name --out]');
const API = 'https://api.quran.com/api/v4';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url, attempt = 0) {
  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    if (attempt < 4) { await sleep(1000 * (attempt + 1)); return fetchJson(url, attempt + 1); }
    throw error;
  }
  if (response.status === 429 || response.status >= 500) {
    if (attempt >= 4) throw new Error(`GET ${url} → HTTP ${response.status} (giving up)`);
    const retryAfter = Number(response.headers.get('retry-after')) || 2 ** attempt;
    await sleep(Math.max(1500, retryAfter * 1000));
    return fetchJson(url, attempt + 1);
  }
  if (!response.ok) throw new Error(`GET ${url} → HTTP ${response.status}`);
  return response.json();
}

const verseWordCounts = new Map();
const pagesDir = join(root, 'assets', 'quran-pages-v1');
for (const file of await readdir(pagesDir)) {
  if (!/^\d+\.json$/.test(file)) continue;
  const page = JSON.parse(await readFile(join(pagesDir, file), 'utf8'));
  for (const word of page.words) {
    if (word.charType !== 'word') continue;
    const key = `${word.chapterId}:${word.verseId}`;
    verseWordCounts.set(key, (verseWordCounts.get(key) ?? 0) + 1);
  }
}

const ayahs = existsSync(outFile) ? (JSON.parse(await readFile(outFile, 'utf8')).ayahs ?? {}) : {};
const doneChapters = new Set(Object.keys(ayahs).map((key) => Number(key.split(':')[0])));
const gaps = [];
const dropped = [];

for (let chapter = 1; chapter <= 114; chapter += 1) {
  if (doneChapters.has(chapter)) continue;
  for (let page = 1; ; page += 1) {
    const data = await fetchJson(`${API}/recitations/${reciterId}/by_chapter/${chapter}?fields=segments&per_page=50&page=${page}`);
    for (const file of data.audio_files ?? []) {
      const expected = verseWordCounts.get(file.verse_key) ?? 0;
      const segments = (file.segments ?? []).map((segment) => [segment[1], segment[2], segment[3]]);
      if (!segments.length) { gaps.push(`${file.verse_key}: no segments`); continue; }
      const bad = segments.filter(([position]) => position < 1 || position > expected);
      if (bad.length) dropped.push({ verse: file.verse_key, dropped: bad });
      const usable = segments.filter(([position]) => position >= 1 && position <= expected);
      if (!usable.length) { gaps.push(`${file.verse_key}: no usable segments`); continue; }
      ayahs[file.verse_key] = { url: file.url, segments: usable };
    }
    if (!data.pagination?.next_page) break;
    await sleep(150);
  }
  if (chapter % 20 === 0) console.log(`chapter ${chapter} done (${Object.keys(ayahs).length} ayahs)`);
  await sleep(150);
}

for (const [key] of verseWordCounts) {
  if (!ayahs[key]) gaps.push(`${key}: missing from reciter response`);
}
if (gaps.length) {
  console.error(`${gaps.length} gap(s):`);
  for (const gap of gaps.slice(0, 20)) console.error(`  ${gap}`);
  process.exit(1);
}
if (dropped.length) console.log(`note: dropped ${dropped.length} out-of-range segment(s) (beyond our word count): ${JSON.stringify(dropped)}`);

const output = {
  version: 1,
  source: {
    api: `${API}/recitations/${reciterId}/by_chapter/{chapter}?fields=segments`,
    reciterId,
    fetchedAt: new Date().toISOString().slice(0, 10),
    note: 'word-level timing; segments are [wordPosition, startMs, endMs]',
  },
  reciterId,
  name,
  audioBase: 'https://verses.quran.com/',
  ayahs,
};
await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, `${JSON.stringify(output)}\n`);
console.log(`wrote ${outFile}: ${Object.keys(ayahs).length} ayahs, reciter ${reciterId} (${name})`);
