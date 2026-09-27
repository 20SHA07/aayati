// Imports translations, tafsirs, IndoPak word-by-word text and revelation
// metadata from TarteelAI/quran-assets (pinned commit) into assets/.
//
//   node scripts/fetch-tarteel-assets.mjs [--only translations,tafsir,indopak,metadata] [--skip-download]
//
// Raw files are cached under build/tarteel-quran-assets/ (gitignored);
// --skip-download reuses the cache and only regenerates the assets.

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const scratch = join(root, 'build', 'tarteel-quran-assets');

const REPO = 'TarteelAI/quran-assets';
const SHA = 'a5284b17034d36567e4a4bac982a17ba56837448';
const RAW = `https://raw.githubusercontent.com/${REPO}/${SHA}/`;
const TREE_API = `https://api.github.com/repos/${REPO}/git/trees/${SHA}?recursive=1`;

const args = process.argv.slice(2);
const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1] : '';
const only = onlyArg ? new Set(onlyArg.split(',').map((part) => part.trim()).filter(Boolean)) : null;
const skipDownload = args.includes('--skip-download');
const sections = ['translations', 'tafsir', 'indopak', 'metadata'].filter((name) => !only || only.has(name));

// --- language names ------------------------------------------------------

const LANGUAGE_NAMES = {
  am: 'Amharic', ankobambara: 'Anko Bambara', ar: 'العربية', asante: 'Asante Twi',
  assamese: 'Assamese', az: 'Azərbaycan', ber: 'Tamazight', bg: 'Български',
  bn: 'বাংলা', bs: 'Bosanski', cs: 'Čeština', dagbani: 'Dagbani', de: 'Deutsch',
  dv: 'ދިވެހި', en: 'English', es: 'Español', fa: 'فارسی', fr: 'Français',
  gu: 'ગુજરાતી', ha: 'Hausa', he: 'עברית', hi: 'हिन्दी', id: 'Bahasa Indonesia',
  it: 'Italiano', ja: '日本語', kk: 'Қазақша', km: 'ខ្មែរ', ko: '한국어',
  ku: 'Kurdî', lg: 'Luganda', ml: 'മലയാളം', mr: 'मराठी', ms: 'Bahasa Melayu',
  ne: 'नेपाली', nl: 'Nederlands', no: 'Norsk', ny: 'Chichewa', om: 'Afaan Oromoo',
  pl: 'Polski', ps: 'پښتو', pt: 'Português', ro: 'Română', ru: 'Русский',
  rw: 'Kinyarwanda', sd: 'سنڌي', si: 'සිංහල', so: 'Soomaali', sq: 'Shqip',
  sv: 'Svenska', sw: 'Kiswahili', ta: 'தமிழ்', te: 'తెలుగు', tg: 'Тоҷикӣ',
  th: 'ไทย', tl: 'Tagalog', tr: 'Türkçe', tt: 'Татарча', ug: 'ئۇيغۇرچە',
  uk: 'Українська', ur: 'اردو', uz: 'Oʻzbek', vi: 'Tiếng Việt',
  yaw: 'Yaw', yo: 'Yorùbá', zh: '中文',
};

// Well-known translator display names; anything unlisted falls back to a
// humanised file basename.
const TRANSLATOR_NAMES = {
  'en-sahih': 'Saheeh International', 'en-yusufali': 'Abdullah Yusuf Ali',
  'en-pickthall': 'Marmaduke Pickthall', 'en-asad': 'Muhammad Asad',
  'en-arberry': 'A. J. Arberry', 'en-maududi': 'Abul A’la Maududi',
  'en-hilali': 'Hilali & Khan', 'en-shakir': 'M. H. Shakir',
  'en-daryabadi': 'Abdul Majid Daryabadi', 'en-itani': 'Talal Itani',
  'en-qarai': 'Ali Quli Qarai', 'en-qaribullah': 'Qaribullah & Darwish',
  'en-sarwar': 'Muhammad Sarwar', 'en-wahiduddin': 'Wahiduddin Khan',
  'en-ahmedali': 'Ahmed Ali', 'en-ahmedraza': 'Ahmed Raza Khan',
  'en-mubarakpuri': 'Safi-ur-Rahman al-Mubarakpuri',
  'en-transliteration': 'English Transliteration',
  'tr-transliteration': 'Turkish Transliteration',
};

const TAFSIR_NAMES = {
  'en-tafsir-ibn-kathir': 'Tafsir Ibn Kathir (Abridged)',
  'en-tafsir-maarif-ul-quran': 'Maarif-ul-Quran',
  'en-tafsir-mokhtasar': 'Al-Mukhtasar (Tafsir Mokhtasar)',
  'ar-tafsir-baghawy': 'تفسير البغوي', 'ar-tafsir-qurtubi': 'تفسير القرطبي',
  'ar-tafsir-saddi': 'تفسير السعدي', 'ar-tafsir-tanweer': 'التحرير والتنوير',
  'ar-tafsir-waseet': 'التفسير الوسيط',
  'bn-tafsir-abu-bakr-zakaria': 'তাফসীরে আবু বকর যাকারিয়া',
  'bn-tafsir-ahsanul-bayaan': 'আহসানুল বায়ান', 'bn-tafsir-ibn-kathir': 'তাফসীরে ইবনে কাসীর',
  'ru-tafsir-saddi': 'Тафсир ас-Саади',
  'ur-tafsir-bayan-ul-quran': 'بیان القرآن', 'ur-tafsir-fe-zalal-ul-quran': 'فی ظلال القرآن',
  'ur-tafsir-ibn-kathir': 'تفسیر ابن کثیر',
};

// --- helpers -------------------------------------------------------------

async function fetchJson(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'hifz-asset-import' } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

async function downloadFile(path, size) {
  const destination = join(scratch, path);
  const existing = await stat(destination).catch(() => null);
  if (existing && existing.size === size) return 'cached';
  await mkdir(dirname(destination), { recursive: true });
  const response = await fetch(RAW + path, { headers: { 'User-Agent': 'hifz-asset-import' } });
  if (!response.ok || !response.body) throw new Error(`${path}: HTTP ${response.status}`);
  await writeFile(destination, Buffer.from(await response.arrayBuffer()));
  const written = await stat(destination);
  if (written.size !== size) throw new Error(`${path}: expected ${size} bytes, wrote ${written.size}`);
  return 'downloaded';
}

function humanize(basename) {
  return basename
    .split(/[-_]/)
    .map((part) => (part.length ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ');
}

/** "en-saheeh" → language "en"; "ankobambara_foudi" → "ankobambara". */
function languageOf(basename) {
  const dash = basename.indexOf('-');
  if (dash > 0) return basename.slice(0, dash);
  const under = basename.indexOf('_');
  return under > 0 ? basename.slice(0, under) : basename;
}

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const ALLOWED_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'p', 'div', 'span', 'b', 'i', 'em', 'strong', 'br', 'ul', 'ol', 'li', 'blockquote', 'sup', 'sub', 'a']);

/** Dependency-free HTML whitelist: keeps structural tags, `class`, and safe
 * `a[href]`; drops scripts, styles, event handlers, and every other tag. */
function sanitizeHtml(html) {
  return html.replace(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|./gs, (token) => {
    if (!token.startsWith('<')) return token === '>' || token === '<' ? escapeHtml(token) : token;
    if (token.startsWith('<!--')) return '';
    const match = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>$/.exec(token);
    if (!match) return escapeHtml(token);
    const [, closing, rawTag, rawAttrs] = match;
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (closing) return `</${tag}>`;
    let attrs = '';
    if (tag === 'a') {
      const href = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+)/i.exec(rawAttrs);
      const value = href?.[2] ?? href?.[3] ?? href?.[1] ?? '';
      if (/^https?:\/\//i.test(value)) attrs += ` href="${value.replace(/"/g, '&quot;')}"`;
    }
    const cls = /\bclass\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+)/i.exec(rawAttrs);
    if (cls) attrs += ` class="${(cls[2] ?? cls[3] ?? cls[1] ?? '').replace(/"/g, '&quot;')}"`;
    return `<${tag}${attrs}${/\/\s*$/.test(rawAttrs) || tag === 'br' ? ' />' : '>'}`;
  }).replace(/<\/br>/g, '');
}

/** Tafsir body → safe HTML. Entries containing tags are sanitized; plain text
 * is escaped and wrapped in <p> blocks split on blank lines. */
function tafsirEntryToHtml(entry) {
  const text = String(entry ?? '').trim();
  if (!text) return '';
  if (/<[a-zA-Z][^>]*>/.test(text)) return sanitizeHtml(text);
  return text.split(/\n\s*\n/).map((block) => `<p>${escapeHtml(block.trim()).replace(/\n/g, '<br />')}</p>`).join('');
}

// --- shared data ---------------------------------------------------------

/** Expected per-chapter ayah counts from the bundled quran/<c>.json files. */
async function chapterVerseCounts() {
  const counts = [];
  for (let chapter = 1; chapter <= 114; chapter += 1) {
    const data = JSON.parse(await readFile(join(assets, 'quran', `${chapter}.json`), 'utf8'));
    counts.push(data.verses?.length ?? data.total_verses);
  }
  return counts;
}

function validateChapters(chapters, counts, label) {
  if (!Array.isArray(chapters) || chapters.length !== 114) throw new Error(`${label}: expected 114 chapters, found ${chapters?.length}`);
  for (let index = 0; index < 114; index += 1) {
    if (!Array.isArray(chapters[index]) || chapters[index].length !== counts[index]) {
      throw new Error(`${label}: chapter ${index + 1} has ${chapters[index]?.length} verses, expected ${counts[index]}`);
    }
  }
}

async function writeJson(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(data));
}

// --- sections ------------------------------------------------------------

async function runTranslations(tree, counts) {
  // QuranEnc publishes a translation index; use it for display names when
  // reachable, else fall back to humanised basenames.
  const quranencNames = {};
  if (!skipDownload) {
    try {
      const list = await fetchJson('https://quranenc.com/api/v1/translations/list');
      for (const entry of list?.translations ?? []) {
        const key = String(entry.key ?? '');
        const suffix = key.slice(key.indexOf('_') + 1);
        const title = entry.title ?? entry.name;
        if (suffix && title) quranencNames[suffix] = title;
      }
    } catch (error) {
      console.warn(`QuranEnc name lookup skipped: ${error.message}`);
    }
  }

  const files = tree.filter((entry) => /^translations\/(tanzil|quranenc)\/[^/]+\.json$/.test(entry.path));
  const catalog = [];
  const skipped = [];
  for (const entry of files) {
    const source = entry.path.split('/')[1];
    const basename = entry.path.split('/')[2].replace(/\.json$/, '');
    const id = `${source}-${basename}`;
    let chapters;
    try {
      if (!skipDownload) await downloadFile(entry.path, entry.size);
      chapters = JSON.parse(await readFile(join(scratch, entry.path), 'utf8'));
      if (source === 'quranenc') {
        chapters = chapters.map((verses) => verses.map((verse) => String(verse).replace(/^\(\d+\)\s*/, '')));
      }
      validateChapters(chapters, counts, id);
    } catch (error) {
      skipped.push(`${id}: ${error.message}`);
      continue;
    }
    const language = languageOf(basename);
    const quranencKey = basename.includes('-') ? basename.slice(basename.indexOf('-') + 1) : basename;
    const name = TRANSLATOR_NAMES[basename] ?? (source === 'quranenc' ? quranencNames[quranencKey] : undefined) ?? humanize(basename.slice(language.length + 1) || basename);
    catalog.push({
      id,
      name,
      language,
      languageName: LANGUAGE_NAMES[language] ?? language,
      source,
      license: source === 'tanzil' ? 'CC-BY 3.0 (tanzil.net)' : 'quranenc.com',
      file: `translations/${id}.json`,
    });
    await writeJson(join(assets, 'translations', `${id}.json`), { id, chapters });
  }
  catalog.sort((a, b) => a.languageName.localeCompare(b.languageName) || a.id.localeCompare(b.id));
  await writeJson(join(assets, 'translations', 'catalog.json'), {
    version: 1,
    source: { repo: REPO, sha: SHA },
    translations: catalog,
  });
  console.log(`translations: ${catalog.length} files written${skipped.length ? `, skipped ${skipped.length}` : ''}`);
  for (const item of skipped) console.warn(`  skipped ${item}`);
  return catalog.length;
}

async function runTafsir(tree, counts) {
  const files = tree.filter((entry) => /^tafsir\/[^/]+\.json$/.test(entry.path));
  const catalog = [];
  const skipped = [];
  for (const entry of files) {
    const id = entry.path.split('/')[1].replace(/\.json$/, '');
    let chapters;
    try {
      if (!skipDownload) await downloadFile(entry.path, entry.size);
      chapters = JSON.parse(await readFile(join(scratch, entry.path), 'utf8'));
      validateChapters(chapters, counts, id);
    } catch (error) {
      skipped.push(`${id}: ${error.message}`);
      continue;
    }
    const language = languageOf(id);
    for (let chapter = 0; chapter < 114; chapter += 1) {
      await writeJson(join(assets, 'tafsir', id, `${chapter + 1}.json`), {
        id,
        chapter: chapter + 1,
        ayahs: chapters[chapter].map((verse) => tafsirEntryToHtml(verse)),
      });
    }
    catalog.push({
      id,
      name: TAFSIR_NAMES[id] ?? humanize(id.replace(/-tafsir-/, ' ').replace(/^tafsir-/, '')),
      language,
      languageName: LANGUAGE_NAMES[language] ?? language,
      license: 'quran.com / Quran Foundation (via TarteelAI/quran-assets)',
      path: `tafsir/${id}`,
    });
  }
  catalog.sort((a, b) => a.id.localeCompare(b.id));
  await writeJson(join(assets, 'tafsir', 'catalog.json'), {
    version: 1,
    source: { repo: REPO, sha: SHA },
    tafsirs: catalog,
  });
  console.log(`tafsir: ${catalog.length} tafsirs written${skipped.length ? `, skipped ${skipped.length}` : ''}`);
  for (const item of skipped) console.warn(`  skipped ${item}`);
  return catalog.length;
}

const BIDI_MARKS = /[‎‏‪-‮]/g;

async function runIndopak(tree, counts) {
  // Load the word-by-word files: { "<ayah>": { total_words, words[] } } per
  // surah; the last "word" is the ayah-number marker.
  const indopak = new Map();
  const files = tree.filter((entry) => /^indopak-word-by-word\/\d+\.json$/.test(entry.path));
  if (files.length !== 114) throw new Error(`indopak-word-by-word: expected 114 files, found ${files.length}`);
  for (const entry of files) {
    const chapter = Number(entry.path.split('/')[1].replace(/\.json$/, ''));
    if (!skipDownload) await downloadFile(entry.path, entry.size);
    const data = JSON.parse(await readFile(join(scratch, entry.path), 'utf8'));
    for (const [ayahKey, value] of Object.entries(data)) {
      const words = value.words.map((word) => word.replace(BIDI_MARKS, ''));
      if (value.total_words !== words.length) throw new Error(`indopak ${chapter}:${ayahKey}: total_words ${value.total_words} != ${words.length} words`);
      indopak.set(`${chapter}:${Number(ayahKey)}`, words);
    }
  }

  // Sanity: every ayah's word count (excluding the end marker) must match the
  // count of charType 'word' entries across the V1 pages.
  const expected = new Map();
  for (let page = 1; page <= 604; page += 1) {
    const data = JSON.parse(await readFile(join(assets, 'quran-pages-v1', `${page}.json`), 'utf8'));
    for (const word of data.words) {
      if (word.charType !== 'word') continue;
      const key = `${word.chapterId}:${word.verseId}`;
      expected.set(key, (expected.get(key) ?? 0) + 1);
    }
  }
  if (expected.size !== indopak.size) throw new Error(`indopak ayah coverage ${indopak.size} != V1 ayah coverage ${expected.size}`);
  for (const [key, words] of indopak) {
    const want = expected.get(key) ?? 0;
    if (words.length - 1 !== want) throw new Error(`indopak ${key}: ${words.length - 1} words, V1 pages have ${want}`);
  }

  // Second pass: emit the pages with code removed and text replaced,
  // streaming the indopak words in page order.
  const cursor = new Map();
  for (let page = 1; page <= 604; page += 1) {
    const data = JSON.parse(await readFile(join(assets, 'quran-pages-v1', `${page}.json`), 'utf8'));
    const words = data.words.map((word) => {
      const { code, ...rest } = word;
      const key = `${word.chapterId}:${word.verseId}`;
      const list = indopak.get(key);
      if (word.charType === 'end') return { ...rest, text: list.at(-1) };
      const index = cursor.get(key) ?? 0;
      cursor.set(key, index + 1);
      return { ...rest, text: list[index] };
    });
    await writeJson(join(assets, 'quran-pages-indopak', `${page}.json`), { ...data, words });
  }

  // Merge the manifest entry (qpc-v1 stays first and default).
  const manifestPath = join(assets, 'mushaf-manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const entry = {
    id: 'indopak',
    name: 'IndoPak (Madani 15-line layout)',
    kind: 'text',
    pages: 604,
    linesPerPage: 15,
    pagesPath: 'quran-pages-indopak',
    fontsPath: 'quran-fonts/indopak',
    fontFile: null,
    fontFamilyPrefix: null,
    fontFamily: 'indopak-text',
    source: 'TarteelAI/quran-assets indopak-word-by-word (layout: QCF V1 pages)',
    edition: 'IndoPak text',
  };
  manifest.scripts = [manifest.scripts[0], entry, ...manifest.scripts.slice(1).filter((script) => script.id !== 'indopak')];
  manifest.default = manifest.default ?? 'qpc-v1';
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log('indopak: 604 pages written, manifest entry added');
}

async function runMetadata(tree) {
  const entry = tree.find((item) => item.path === 'metadata/revelation-data.csv');
  if (!entry) throw new Error('metadata/revelation-data.csv not found in tree');
  if (!skipDownload) await downloadFile(entry.path, entry.size);
  const csv = (await readFile(join(scratch, entry.path), 'utf8')).replace(/^﻿/, '');
  const order = {};
  for (const line of csv.trim().split(/\r?\n/)) {
    const [orderNo, , surah] = line.split(',');
    const orderNumber = Number(orderNo);
    const surahNumber = Number(surah);
    if (!Number.isInteger(orderNumber) || !Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
      throw new Error(`revelation-data.csv: malformed row "${line}"`);
    }
    order[String(surahNumber)] = orderNumber;
  }
  if (Object.keys(order).length !== 114 || new Set(Object.values(order)).size !== 114) {
    throw new Error('revelation-data.csv: expected 114 unique chapters and orders');
  }
  await writeJson(join(assets, 'revelation-order-v1.json'), order);
  console.log('metadata: revelation-order-v1.json written');
}

// --- main ----------------------------------------------------------------

const treePath = join(scratch, 'tree.json');
let tree;
const cachedTree = await stat(treePath).catch(() => null);
if (cachedTree) {
  tree = JSON.parse(await readFile(treePath, 'utf8')).tree;
} else {
  const data = await fetchJson(TREE_API);
  if (data.truncated) throw new Error('GitHub tree API response was truncated');
  await mkdir(scratch, { recursive: true });
  await writeFile(treePath, JSON.stringify(data));
  tree = data.tree;
}
const blobs = tree.filter((entry) => entry.type === 'blob');

const counts = await chapterVerseCounts();
for (const section of sections) {
  if (section === 'translations') await runTranslations(blobs, counts);
  else if (section === 'tafsir') await runTafsir(blobs, counts);
  else if (section === 'indopak') await runIndopak(blobs, counts);
  else if (section === 'metadata') await runMetadata(blobs);
}
console.log('Done.');
