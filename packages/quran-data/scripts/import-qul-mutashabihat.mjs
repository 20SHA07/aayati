// Import a QUL (qul.tarteel.ai) mutashabihat directory (phrases.json +
// phrase_verses.json) into assets/mutashabihat-v1.json, and optionally a
// matching-ayah export (json or sqlite) into assets/similar-ayah-v1.json.
// Input shapes are documented in docs/qul-import.md. Example:
//
//   node scripts/import-qul-mutashabihat.mjs --input mutashabihat-dir/ \
//     --similar matching-ayah.json --qul 73 --similar-qul 74
//
// The exported functions take parsed JSON (or normalized sqlite rows) so the
// test suite can drive them with synthetic fixtures.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readTable } from './lib/qul-sqlite.mjs';
import { loadVerseWordCounts } from './lib/verse-word-counts.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');

const today = () => new Date().toISOString().slice(0, 10);
const isDb = (file) => /\.(db|sqlite3?)$/i.test(file);

/** Clip [from, to] to the verse's word range; returns the clipped range or
 * null when nothing remains. QUL's range encoder collapses single words to
 * `[n]` (the similar-ayah exporter emits `[from,last].uniq`), so a missing
 * `to` means `to === from`. Counts clips/drops on `report`. */
function clipRange(from, to = from, wordCount, report) {
  const clippedFrom = Math.max(1, Math.trunc(Number(from)));
  const clippedTo = Math.min(wordCount, Math.trunc(Number(to)));
  if (!Number.isFinite(clippedFrom) || !Number.isFinite(clippedTo) || clippedFrom > clippedTo) {
    report.droppedRanges += 1;
    return null;
  }
  if (clippedFrom !== from || clippedTo !== to) report.clippedRanges += 1;
  return [clippedFrom, clippedTo];
}

/**
 * phrases: { "<id>": { surahs, ayahs, count, source: {key, from, to},
 *   ayah: { "<key>": [[from, to], ...] } } }
 * phraseVerses: { "<key>": [phraseId, ...] }
 * → { output: mutashabihat-v1 document, report }.
 */
export function convertMutashabihat({ phrases, phraseVerses }, options = {}) {
  const { wordCounts, qul = null, importedAt = today() } = options;
  const report = { unknownVerses: 0, clippedRanges: 0, droppedRanges: 0, droppedPhrases: 0, danglingIds: 0, unknownByVerseKeys: 0 };
  const outPhrases = {};
  for (const [id, phrase] of Object.entries(phrases)) {
    const ayah = {};
    for (const [key, ranges] of Object.entries(phrase.ayah ?? {})) {
      const wordCount = wordCounts.get(key);
      if (!wordCount) {
        report.unknownVerses += 1;
        report.droppedRanges += (ranges ?? []).length;
        continue;
      }
      const kept = [];
      for (const range of ranges ?? []) {
        // QUL exports single-word ranges as [n] (to_ranges does .uniq).
        const [from, to = from] = range;
        const clipped = clipRange(from, to, wordCount, report);
        if (clipped) kept.push(clipped);
      }
      if (kept.length) ayah[key] = kept;
    }
    if (!Object.keys(ayah).length) {
      report.droppedPhrases += 1;
      continue;
    }
    outPhrases[id] = {
      count: phrase.count,
      surahs: phrase.surahs,
      ayahs: phrase.ayahs,
      source: phrase.source,
      ayah,
    };
  }
  const byVerse = {};
  for (const [key, ids] of Object.entries(phraseVerses ?? {})) {
    if (!wordCounts.has(key)) {
      report.unknownByVerseKeys += 1;
      report.danglingIds += ids.length;
      continue;
    }
    const kept = ids.filter((id) => outPhrases[id]);
    report.danglingIds += ids.length - kept.length;
    if (kept.length) {
      byVerse[key] = kept.sort((a, b) => outPhrases[b].count - outPhrases[a].count || Number(a) - Number(b));
    }
  }
  return {
    output: { version: 1, source: { qul, importedAt }, phrases: outPhrases, byVerse },
    report,
  };
}

/**
 * similar: { "<key>": [ { matched_ayah_key, matched_words_count, coverage,
 *   score, match_words: [[from, to], ...] }, ... ] }
 * → { output: similar-ayah-v1 document, report }.
 * Ranges are validated against the matched ayah's word count.
 */
export function convertSimilarAyah(similar, options = {}) {
  const { wordCounts, qul = null, importedAt = today() } = options;
  const report = { unknownVerses: 0, unknownMatches: 0, clippedRanges: 0, droppedRanges: 0 };
  const byVerse = {};
  for (const [key, matches] of Object.entries(similar)) {
    if (!wordCounts.has(key)) {
      report.unknownVerses += 1;
      continue;
    }
    const list = [];
    for (const match of matches ?? []) {
      const wordCount = wordCounts.get(match.matched_ayah_key);
      if (!wordCount) {
        report.unknownMatches += 1;
        continue;
      }
      const ranges = [];
      for (const range of match.match_words ?? []) {
        const [from, to = from] = range;
        const clipped = clipRange(from, to, wordCount, report);
        if (clipped) ranges.push(clipped);
      }
      list.push({
        key: match.matched_ayah_key,
        words: match.matched_words_count,
        coverage: match.coverage,
        score: match.score,
        ranges,
      });
    }
    list.sort((a, b) => b.score - a.score || b.coverage - a.coverage);
    if (list.length) byVerse[key] = list;
  }
  return {
    output: { version: 1, source: { qul, importedAt }, byVerse },
    report,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const input = arg('input');
  const similarFile = arg('similar');
  const qul = arg('qul', null);
  const similarQul = arg('similar-qul', null);
  if (!input) {
    throw new Error('Usage: --input <dir containing phrases.json + phrase_verses.json> [--similar <matching_ayah.json|.db>] [--qul 73] [--similar-qul 74]');
  }

  const wordCounts = await loadVerseWordCounts();
  const phrases = JSON.parse(await readFile(join(input, 'phrases.json'), 'utf8'));
  const phraseVerses = JSON.parse(await readFile(join(input, 'phrase_verses.json'), 'utf8'));
  const { output, report } = convertMutashabihat({ phrases, phraseVerses }, { wordCounts, qul });
  await mkdir(assets, { recursive: true });
  await writeFile(join(assets, 'mutashabihat-v1.json'), `${JSON.stringify(output)}\n`);
  console.log(`wrote assets/mutashabihat-v1.json: ${Object.keys(output.phrases).length} phrases, ${Object.keys(output.byVerse).length} verses`, report);

  if (similarFile) {
    const similar = isDb(similarFile)
      ? await similarFromSqlite(similarFile)
      : JSON.parse(await readFile(similarFile, 'utf8'));
    const result = convertSimilarAyah(similar, { wordCounts, qul: similarQul });
    await writeFile(join(assets, 'similar-ayah-v1.json'), `${JSON.stringify(result.output)}\n`);
    console.log(`wrote assets/similar-ayah-v1.json: ${Object.keys(result.output.byVerse).length} verses`, result.report);
  }
}

async function similarFromSqlite(file) {
  const similar = {};
  for (const row of await readTable(file, 'similar_ayahs')) {
    if (!similar[row.verse_key]) similar[row.verse_key] = [];
    similar[row.verse_key].push({
      matched_ayah_key: row.matched_ayah_key,
      matched_words_count: row.matched_words_count,
      coverage: row.coverage,
      score: row.score,
      match_words: JSON.parse(row.match_words_range ?? '[]'),
    });
  }
  return similar;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
