// Import a QUL (qul.tarteel.ai) recitation download (ayah-by-ayah or
// surah-by-surah, json or sqlite) into assets/recitation-segments/<slug>.json
// plus the recitation-segments catalog. Input shapes and the output contract
// are documented in docs/qul-import.md. Example:
//
//   node scripts/import-qul-recitation.mjs --input recitation.json \
//     --slug mishari-qul --name "Mishari Rashid Alafasy" --style murattal --qul 775
//
//   node scripts/import-qul-recitation.mjs --input surah-recitation-dir/ \
//     --slug husary-surah --name "Mahmoud Khalil Al-Husary" --qul 41
//
// The exported functions take parsed JSON (or normalized sqlite rows) so the
// test suite can drive them with synthetic fixtures.
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listTables, readTable } from './lib/qul-sqlite.mjs';
import { loadVerseWordCounts } from './lib/verse-word-counts.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const SEGMENTS_DIR = join(assets, 'recitation-segments');

const today = () => new Date().toISOString().slice(0, 10);
const STYLES = new Set(['murattal', 'mujawwad', 'muallim']);
const SEGMENT_NOTE = 'word-level timing; segments are [wordPosition, startMs, endMs]';

/** Longest common prefix of the audio urls, cut back at the last '/'. */
function commonAudioBase(urls) {
  if (!urls.length) return '';
  let prefix = urls[0];
  for (const url of urls.slice(1)) {
    while (!url.startsWith(prefix)) prefix = prefix.slice(0, -1);
    if (!prefix) break;
  }
  const slash = prefix.lastIndexOf('/');
  return slash >= 0 ? prefix.slice(0, slash + 1) : '';
}

/** Keep [wordPosition, startMs, endMs] integer segments with
 * 1 <= position <= expected; returns { kept, dropped }. */
function cleanSegments(rawSegments, expected, key) {
  const kept = [];
  const dropped = [];
  for (const segment of rawSegments ?? []) {
    const [position, startMs, endMs] = segment.map((value) => Math.trunc(Number(value)));
    if (!Number.isFinite(position) || position < 1 || position > expected) {
      dropped.push({ verse: key, segment: [position, startMs, endMs] });
    } else {
      kept.push([position, startMs, endMs]);
    }
  }
  kept.sort((a, b) => a[1] - b[1]);
  return { kept, dropped };
}

function gapError(gaps) {
  const listing = gaps.slice(0, 20).map((gap) => `  ${gap}`).join('\n');
  return new Error(`${gaps.length} gap(s) in recitation package (re-run with --allow-gaps to import anyway):\n${listing}`);
}

/**
 * Ayah-by-ayah JSON: { "s:a": { surah_number, ayah_number, audio_url,
 * duration, segments: [[wordPosition, startMs, endMs], ...] } }
 * → version-1 pack { audioBase, ayahs: { "s:a": { url, segments } } }.
 */
export function convertAyahRecitation(json, options = {}) {
  const { wordCounts, name, style = null, qul = null, allowGaps = false, importedAt = today() } = options;
  const ayahs = {};
  const gaps = [];
  const dropped = [];
  const urls = [];
  for (const [key, expected] of wordCounts) {
    const record = json[key];
    if (!record) {
      gaps.push(`${key}: missing from package`);
      continue;
    }
    const { kept, dropped: bad } = cleanSegments(record.segments, expected, key);
    dropped.push(...bad);
    ayahs[key] = { url: record.audio_url, segments: kept };
    if (record.audio_url) urls.push(record.audio_url);
  }
  if (gaps.length && !allowGaps) throw gapError(gaps);
  const audioBase = commonAudioBase(urls);
  for (const entry of Object.values(ayahs)) {
    entry.url = entry.url?.startsWith(audioBase) ? entry.url.slice(audioBase.length) : entry.url;
  }
  return {
    output: {
      version: 1,
      source: { qul, kind: 'ayah', importedAt, note: SEGMENT_NOTE },
      reciterId: null,
      name,
      style,
      audioBase,
      ayahs,
    },
    gaps,
    dropped,
  };
}

/**
 * Surah-by-surah: surahList { "<surah>": { surah_number, audio_url, duration } }
 * and segmentsData { "s:a": { segments, timestamp_from, timestamp_to, ... } }
 * (absolute ms within the surah audio file) → version-2 pack
 * { audioBase, ayahs: { "s:a": { url, startMs, endMs, segments } } }.
 */
export function convertSurahRecitation({ surahList, segmentsData }, options = {}) {
  const { wordCounts, name, style = null, qul = null, allowGaps = false, importedAt = today() } = options;
  const ayahs = {};
  const gaps = [];
  const dropped = [];
  const audioBase = commonAudioBase(Object.values(surahList).map((surah) => surah.audio_url).filter(Boolean));
  const remainder = (url) => (url?.startsWith(audioBase) ? url.slice(audioBase.length) : url);
  for (const [key, expected] of wordCounts) {
    const [surahNumber] = key.split(':').map(Number);
    const record = segmentsData[key];
    const surah = surahList[String(surahNumber)];
    if (!record || !surah) {
      gaps.push(`${key}: missing from package`);
      continue;
    }
    const { kept, dropped: bad } = cleanSegments(record.segments, expected, key);
    dropped.push(...bad);
    ayahs[key] = {
      url: remainder(surah.audio_url),
      startMs: Math.trunc(Number(record.timestamp_from)),
      endMs: Math.trunc(Number(record.timestamp_to)),
      segments: kept,
    };
  }
  if (gaps.length && !allowGaps) throw gapError(gaps);
  return {
    output: {
      version: 2,
      source: { qul, kind: 'surah', importedAt, note: SEGMENT_NOTE },
      reciterId: null,
      name,
      style,
      audioBase,
      ayahs,
    },
    gaps,
    dropped,
  };
}

const isDb = (file) => /\.(db|sqlite3?)$/i.test(file);

async function loadInput(input) {
  const info = await stat(input).catch(() => null);
  if (info?.isDirectory()) {
    const surahList = JSON.parse(await readFile(join(input, 'surah.json'), 'utf8'));
    const segmentsData = JSON.parse(await readFile(join(input, 'segments.json'), 'utf8'));
    return { kind: 'surah', surahList, segmentsData };
  }
  if (isDb(input)) {
    const tables = await listTables(input);
    if (tables.includes('verses')) {
      const json = {};
      for (const row of await readTable(input, 'verses')) {
        json[`${row.surah_number}:${row.ayah_number}`] = {
          surah_number: row.surah_number,
          ayah_number: row.ayah_number,
          audio_url: row.audio_url,
          duration: row.duration,
          segments: typeof row.segments === 'string' ? JSON.parse(row.segments) : row.segments,
        };
      }
      return { kind: 'ayah', json };
    }
    if (tables.includes('surah_list') && tables.includes('segments')) {
      const surahList = {};
      for (const row of await readTable(input, 'surah_list')) {
        surahList[String(row.surah_number)] = {
          surah_number: row.surah_number,
          audio_url: row.audio_url,
          duration: row.duration,
        };
      }
      const segmentsData = {};
      for (const row of await readTable(input, 'segments')) {
        segmentsData[`${row.surah_number}:${row.ayah_number}`] = {
          duration_sec: row.duration_sec,
          duration_ms: row.duration_ms,
          timestamp_from: row.timestamp_from,
          timestamp_to: row.timestamp_to,
          segments: typeof row.segments === 'string' ? JSON.parse(row.segments) : row.segments,
        };
      }
      return { kind: 'surah', surahList, segmentsData };
    }
    throw new Error(`${input}: sqlite db has neither a 'verses' table (ayah-by-ayah) nor 'surah_list'+'segments' tables (surah-by-surah)`);
  }
  return { kind: 'ayah', json: JSON.parse(await readFile(input, 'utf8')) };
}

/** Scan assets/recitation-segments/*.json and rewrite catalog.json.
 * Override segmentsDir to build a catalog elsewhere (tests). */
export async function writeSegmentsCatalog(options = {}) {
  const segmentsDir = options.segmentsDir ?? SEGMENTS_DIR;
  const catalogFile = options.catalogFile ?? join(segmentsDir, 'catalog.json');
  const reciters = [];
  for (const file of await readdir(segmentsDir)) {
    if (!/^[a-z0-9-]+\.json$/.test(file) || file === 'catalog.json') continue;
    const data = JSON.parse(await readFile(join(segmentsDir, file), 'utf8'));
    reciters.push({
      slug: file.replace(/\.json$/, ''),
      name: data.name ?? file.replace(/\.json$/, ''),
      style: data.style ?? null,
      audioKind: data.version === 2 ? 'surah' : 'ayah',
      hasSegments: Object.values(data.ayahs ?? {}).some((ayah) => (ayah.segments ?? []).length > 0),
      source: data.source?.qul ?? data.source?.api ?? '',
    });
  }
  reciters.sort((a, b) => a.name.localeCompare(b.name));
  const catalog = { version: 1, reciters };
  await mkdir(dirname(catalogFile), { recursive: true });
  await writeFile(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);
  return catalog;
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const input = arg('input');
  const slug = arg('slug');
  const name = arg('name');
  const style = arg('style', null);
  const qul = arg('qul', null);
  const allowGaps = args.includes('--allow-gaps');
  if (!input || !slug || !name || (style && !STYLES.has(style))) {
    throw new Error('Usage: --input <file.json|file.db|dir> --slug <slug> --name "<Reciter name>" [--style murattal|mujawwad|muallim] [--qul <resource id or url>] [--allow-gaps]');
  }
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`Invalid slug ${slug}`);

  const loaded = await loadInput(input);
  const wordCounts = await loadVerseWordCounts();
  const options = { wordCounts, name, style, qul, allowGaps };
  const { output, gaps, dropped } = loaded.kind === 'surah'
    ? convertSurahRecitation(loaded, options)
    : convertAyahRecitation(loaded.json, options);

  const outFile = join(SEGMENTS_DIR, `${slug}.json`);
  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, `${JSON.stringify(output)}\n`);
  console.log(`wrote ${outFile}: ${Object.keys(output.ayahs).length} ayahs (${loaded.kind}-by-${loaded.kind === 'ayah' ? 'ayah' : 'surah'})`);
  if (gaps.length) console.warn(`note: ${gaps.length} ayah(s) missing from the package (--allow-gaps)`);
  if (dropped.length) console.log(`note: dropped ${dropped.length} out-of-range segment(s): ${JSON.stringify(dropped.slice(0, 20))}`);

  await writeSegmentsCatalog();
  console.log('updated assets/recitation-segments/catalog.json');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
