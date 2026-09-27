// Fetch word-by-word tajweed markup from the public quran.com API v4 and
// convert it to our compact `[rule:text]` token format.
//
//   node scripts/generate-tajweed.mjs [--out assets/tajweed-v1.json] [--resume]
//
// Output: { version, source, rules, words: { "c:v:p": "<marked text>" } }.
// Word counts per verse are verified against the shipped page data
// (assets/quran-pages-v1) before writing — a mismatch means positions would
// not line up, so the script aborts instead of emitting bad data.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const outFile = arg('out', join(root, 'assets', 'tajweed-v1.json'));
const resume = args.includes('--resume');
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

// quran.com tajweed markup is `<rule class=NAME>…</rule>` spans inside a word.
// Verify no nesting exists and flatten to `[name:text]` tokens.
// quran.com tajweed markup is `<rule class=NAME>…</rule>` spans inside a word.
// Nesting exists (e.g. madda_normal > custom-alef-maksora); flatten to the
// innermost rule so each output token is `[name:text]` with no nesting.
function compactMarkup(text, location) {
  const out = [];
  const stack = [];
  const chunk = (value) => {
    if (!value) return;
    const innermost = stack.at(-1);
    out.push(innermost ? `[${innermost}:${value}]` : value);
  };
  const pattern = /<rule class=([a-z_0-9-]+)>|<\/rule>/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    chunk(text.slice(cursor, match.index));
    if (match[1]) stack.push(match[1]);
    else if (!stack.pop()) throw new Error(`${location}: stray </rule> in "${text}"`);
    cursor = match.index + match[0].length;
  }
  chunk(text.slice(cursor));
  if (stack.length) throw new Error(`${location}: unclosed <rule> in "${text}"`);
  return out.join('');
}

// word counts per verse from the shipped v1 pages (char_type 'word' only)
const verseWordCounts = new Map();
const pagesDir = join(root, 'assets', 'quran-pages-v1');
for (const name of await readdir(pagesDir)) {
  if (!/^\d+\.json$/.test(name)) continue;
  const page = JSON.parse(await readFile(join(pagesDir, name), 'utf8'));
  for (const word of page.words) {
    if (word.charType !== 'word') continue;
    const key = `${word.chapterId}:${word.verseId}`;
    verseWordCounts.set(key, (verseWordCounts.get(key) ?? 0) + 1);
  }
}
const expectedTotal = [...verseWordCounts.values()].reduce((a, b) => a + b, 0);
console.log(`page data: ${verseWordCounts.size} verses, ${expectedTotal} recitable words`);

const words = resume && existsSync(outFile)
  ? (JSON.parse(await readFile(outFile, 'utf8')).words ?? {})
  : {};
const rules = new Set(resume && existsSync(outFile)
  ? JSON.parse(await readFile(outFile, 'utf8')).rules ?? []
  : []);
const mismatches = [];
let doneChapters = new Set(
  Object.keys(words).map((key) => Number(key.split(':')[0])),
);

for (let chapter = 1; chapter <= 114; chapter += 1) {
  if (doneChapters.has(chapter)) continue;
  for (let page = 1; ; page += 1) {
    const url = `${API}/verses/by_chapter/${chapter}?words=true&word_fields=text_uthmani_tajweed,char_type_name&per_page=50&page=${page}`;
    const data = await fetchJson(url);
    for (const verse of data.verses) {
      const actual = verse.words.filter((word) => word.char_type_name === 'word');
      const expected = verseWordCounts.get(verse.verse_key) ?? 0;
      if (actual.length !== expected) {
        mismatches.push({
          verse: verse.verse_key,
          expected,
          actual: actual.length,
          ours: expected ? '(page data)' : 'missing',
          theirs: actual.map((word) => word.text).join(' '),
        });
        continue;
      }
      for (const word of actual) {
        const marked = compactMarkup(word.text_uthmani_tajweed ?? word.text, `${verse.verse_key}:${word.position}`);
        for (const token of marked.matchAll(/\[([a-z_0-9-]+):/g)) rules.add(token[1]);
        words[`${verse.verse_key}:${word.position}`] = marked;
      }
    }
    if (!data.pagination?.next_page) break;
    await sleep(150);
  }
  doneChapters.add(chapter);
  if (chapter % 10 === 0) console.log(`chapter ${chapter} done (${Object.keys(words).length} words)`);
  await sleep(150);
}

if (mismatches.length) {
  console.error(`WORD COUNT MISMATCH on ${mismatches.length} verse(s) — refusing to write output:`);
  for (const mismatch of mismatches.slice(0, 10)) console.error(JSON.stringify(mismatch));
  process.exit(1);
}

const total = Object.keys(words).length;
if (total !== expectedTotal) {
  console.error(`word total ${total} != page-data total ${expectedTotal} — refusing to write`);
  process.exit(1);
}

const output = {
  version: 1,
  source: {
    api: `${API}/verses/by_chapter/{chapter}?words=true&word_fields=text_uthmani_tajweed,char_type_name`,
    fetchedAt: new Date().toISOString().slice(0, 10),
    note: 'quran.com word-by-word tajweed markup; <rule class=r>…</rule> flattened to [r:text] tokens',
  },
  rules: [...rules].sort(),
  words,
};
await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, `${JSON.stringify(output)}\n`);
console.log(`wrote ${outFile}: ${total} words, ${rules.size} rules: ${[...rules].sort().join(', ')}`);
