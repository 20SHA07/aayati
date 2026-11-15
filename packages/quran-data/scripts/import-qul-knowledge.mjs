// Imports four QUL "knowledge" datasets into assets/:
//   surah information  (resources/surah-info/<id>, json)   -> assets/surah-info/<lang>.json
//   ayah themes        (resources/ayah-theme/62, sqlite)   -> assets/ayah-themes-v1.json
//   word roots/lemmas  (resources/morphology, sqlite x2)   -> assets/word-morphology/<chapter>.json
//   topics             (resources/ayah-topics/45, sqlite)  -> assets/topics-v1.json
//
// QUL downloads need a signed-in account, so every input is a local file:
//   node scripts/import-qul-knowledge.mjs --input build/qul-downloads/knowledge
// The input directory holds the unzipped downloads, one folder each:
//   surah-info-<lang>/*.json  ayah-themes/*.db  topics/*.db  word-root/*.db  word-lemma/*.db
// Any dataset whose folder is missing is skipped and reported.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const inputArg = args[args.indexOf('--input') + 1];
if (!args.includes('--input') || !inputArg) {
  console.error('usage: node scripts/import-qul-knowledge.mjs --input <dir of unzipped QUL downloads>');
  process.exit(1);
}
const input = resolve(inputArg);
const assets = join(pkg, 'assets');
const counts = JSON.parse(readFileSync(join(assets, 'quran-reference-v1.json'), 'utf8')).words.length;

const firstFile = (dir, pattern) => {
  const folder = join(input, dir);
  if (!existsSync(folder)) return null;
  const name = readdirSync(folder).find((file) => pattern.test(file));
  return name ? join(folder, name) : null;
};
const write = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
  return path.slice(pkg.length + 1).replaceAll('\\', '/');
};
const report = [];

// Text from QUL is HTML written by many hands. Keep a small structural
// allowlist with no attributes; everything else is reduced to its text.
const ALLOWED = new Set(['h2', 'h3', 'p', 'ol', 'ul', 'li', 'b', 'i', 'em', 'strong', 'br', 'blockquote']);
export function sanitizeHtml(html) {
  return String(html ?? '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g, (tag, name) => {
      const lower = name.toLowerCase();
      if (!ALLOWED.has(lower)) return '';
      return tag.startsWith('</') ? `</${lower}>` : `<${lower}>`;
    })
    .replace(/\s+/g, ' ')
    .trim();
}
const plainText = (html) => String(html ?? '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------- surah info
for (const folder of existsSync(input) ? readdirSync(input).filter((name) => /^surah-info-[a-z]{2,3}$/.test(name)) : []) {
  const file = firstFile(folder, /\.json$/);
  if (!file) continue;
  const language = folder.slice('surah-info-'.length);
  const source = JSON.parse(readFileSync(file, 'utf8'));
  const out = {};
  for (let chapter = 1; chapter <= 114; chapter += 1) {
    const row = source[chapter];
    if (!row) throw new Error(`surah info (${language}) has no entry for surah ${chapter}`);
    if (Number(row.surah_number) !== chapter) throw new Error(`surah info (${language}) entry ${chapter} is numbered ${row.surah_number}`);
    out[chapter] = { name: String(row.surah_name ?? ''), short: plainText(row.short_text), html: sanitizeHtml(row.text) };
  }
  report.push(`${write(join(assets, 'surah-info', `${language}.json`), out)}: 114 surahs`);
}

// ---------------------------------------------------------------- ayah themes
const themesFile = firstFile('ayah-themes', /\.db$/);
if (themesFile) {
  const db = new DatabaseSync(themesFile, { readOnly: true });
  const rows = db.prepare('select theme, surah_number, ayah_from, ayah_to from themes order by surah_number, ayah_from, ayah_to').all();
  const out = {};
  const seen = new Set();
  for (const row of rows) {
    const theme = plainText(row.theme);
    const key = `${row.surah_number}:${row.ayah_from}:${row.ayah_to}:${theme}`;
    // The export repeats every row; keep one.
    if (!theme || seen.has(key)) continue;
    seen.add(key);
    if (!(row.surah_number >= 1 && row.surah_number <= 114 && row.ayah_from >= 1 && row.ayah_to >= row.ayah_from)) throw new Error(`bad theme range ${key}`);
    (out[row.surah_number] ??= []).push([row.ayah_from, row.ayah_to, theme]);
  }
  report.push(`${write(join(assets, 'ayah-themes-v1.json'), out)}: ${seen.size} themes in ${Object.keys(out).length} surahs`);
}

// ---------------------------------------------------------------- roots + lemmas
const rootFile = firstFile('word-root', /\.db$/);
const lemmaFile = firstFile('word-lemma', /\.db$/);
if (rootFile && lemmaFile) {
  const rootDb = new DatabaseSync(rootFile, { readOnly: true });
  const lemmaDb = new DatabaseSync(lemmaFile, { readOnly: true });
  const roots = new Map(rootDb.prepare('select id, arabic_trilateral from roots').all().map((row) => [row.id, String(row.arabic_trilateral).split(/\s+/).filter(Boolean).join(' ')]));
  const lemmas = new Map(lemmaDb.prepare('select id, text from lemmas').all().map((row) => [row.id, String(row.text)]));
  const rootCount = new Map();
  const lemmaCount = new Map();
  const chapters = new Map();
  const place = (location, slot, id, names, tally) => {
    const [chapter, ayah, word] = String(location).split(':').map(Number);
    if (!(chapter >= 1 && chapter <= 114 && ayah >= 1 && word >= 1) || !names.has(id)) throw new Error(`bad morphology row ${location} -> ${id}`);
    const words = chapters.get(chapter) ?? chapters.set(chapter, new Map()).get(chapter);
    const entry = words.get(`${ayah}:${word}`) ?? words.set(`${ayah}:${word}`, [0, 0]).get(`${ayah}:${word}`);
    entry[slot] = id;
    tally.set(id, (tally.get(id) ?? 0) + 1);
  };
  for (const row of rootDb.prepare('select root_id, word_location from root_words').all()) place(row.word_location, 0, row.root_id, roots, rootCount);
  for (const row of lemmaDb.prepare('select lemma_id, word_location from lemma_words').all()) place(row.word_location, 1, row.lemma_id, lemmas, lemmaCount);
  let total = 0;
  for (const [chapter, words] of chapters) {
    // Each chapter file is self-contained: only the roots and lemmas it uses,
    // each with its count across the whole Quran.
    const out = { roots: {}, lemmas: {}, words: {} };
    for (const [key, [root, lemma]] of words) {
      out.words[key] = [root, lemma];
      if (root) out.roots[root] = [roots.get(root), rootCount.get(root)];
      if (lemma) out.lemmas[lemma] = [lemmas.get(lemma), lemmaCount.get(lemma)];
      total += 1;
    }
    write(join(assets, 'word-morphology', `${chapter}.json`), out);
  }
  if (chapters.size !== 114) throw new Error(`morphology covers ${chapters.size} surahs, expected 114`);
  report.push(`assets/word-morphology/<1-114>.json: ${total} of ${counts} words, ${roots.size} roots, ${lemmas.size} lemmas`);
}

// ---------------------------------------------------------------- topics
const topicsFile = firstFile('topics', /\.db$/);
if (topicsFile) {
  const db = new DatabaseSync(topicsFile, { readOnly: true });
  const rows = db.prepare('select topic_id, name, arabic_name, parent_id, description, ayahs from topics order by topic_id').all();
  const ids = new Set(rows.map((row) => row.topic_id));
  const out = [];
  for (const row of rows) {
    const name = plainText(row.name);
    if (!name) continue;
    const ayahs = String(row.ayahs ?? '').split(',').map((key) => key.trim()).filter((key) => /^\d{1,3}:\d{1,3}$/.test(key));
    out.push({
      id: row.topic_id,
      name,
      ...(row.arabic_name ? { arabic: plainText(row.arabic_name) } : {}),
      ...(row.parent_id && ids.has(row.parent_id) ? { parent: row.parent_id } : {}),
      ...(row.description ? { about: plainText(row.description) } : {}),
      ayahs,
    });
  }
  const used = new Set(out.flatMap((topic) => (topic.parent ? [topic.parent] : [])));
  const kept = out.filter((topic) => topic.ayahs.length > 0 || used.has(topic.id));
  report.push(`${write(join(assets, 'topics-v1.json'), kept)}: ${kept.length} topics (${out.length - kept.length} without ayahs or children dropped)`);
}

if (report.length === 0) { console.error(`nothing imported: no known dataset folders under ${input}`); process.exit(1); }
for (const line of report) console.log(line);
