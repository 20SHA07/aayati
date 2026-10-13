// Import a TarteelAI/quran-assets audio manifest (no account needed — the repo
// is public) into assets/recitation-segments/<slug>.json. The manifest is an
// array of one entry per surah: { duration, fileSize, verseTimings } where
// verseTimings[ayahIndex] is [[wordPosition, startMs, endMs], ...] in absolute
// surah-file time — the same shape a QUL surah-by-surah export produces, so we
// reuse the recitation importer's converter.
//
//   node scripts/import-tarteel-audio-manifest.mjs --input mishari-manifest.json \
//     --slug alafasy-tarteel --name "Mishari Rashid Alafasy (Tarteel)" \
//     --audio-base https://audio-cdn.tarteel.ai/quran/surah/alafasy/murattal/mp3/
//
// The CDN files are a 128 kbps encode of the recording the manifest timed
// (byte size × 8 / 128000 ≈ manifest duration); pair the manifest with the
// matching --audio-base. QUL asks that production apps self-host the audio
// rather than hotlinking — fine for local development.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { convertSurahRecitation, writeSegmentsCatalog } from './import-qul-recitation.mjs';
import { loadVerseWordCounts } from './lib/verse-word-counts.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEGMENTS_DIR = join(root, 'assets', 'recitation-segments');

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const input = arg('input');
const slug = arg('slug');
const name = arg('name');
const audioBase = arg('audio-base');
const style = arg('style', 'murattal');
const allowGaps = args.includes('--allow-gaps');
if (!input || !slug || !name || !audioBase) {
  throw new Error('Usage: --input <manifest.json> --slug <slug> --name "<Reciter>" --audio-base <url ending in /> [--style murattal] [--allow-gaps]');
}
if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`Invalid slug ${slug}`);
if (!audioBase.endsWith('/')) throw new Error('--audio-base must end with /');

const manifest = JSON.parse(await readFile(input, 'utf8'));
if (!Array.isArray(manifest) || manifest.length !== 114) {
  throw new Error('Manifest must be an array of 114 surah entries ({ duration, fileSize, verseTimings })');
}

const surahList = {};
const segmentsData = {};
manifest.forEach((entry, index) => {
  const surah = index + 1;
  if (!Array.isArray(entry.verseTimings)) throw new Error(`surah ${surah}: verseTimings missing`);
  surahList[String(surah)] = {
    surah_number: surah,
    audio_url: `${audioBase}${String(surah).padStart(3, '0')}.mp3`,
    duration: entry.duration,
  };
  entry.verseTimings.forEach((segments, ayahIndex) => {
    const starts = segments.map((segment) => segment[1]);
    const ends = segments.map((segment) => segment[2]);
    segmentsData[`${surah}:${ayahIndex + 1}`] = {
      segments,
      timestamp_from: Math.min(...starts),
      timestamp_to: Math.max(...ends),
    };
  });
});

const wordCounts = await loadVerseWordCounts();
const { output, gaps, dropped } = convertSurahRecitation(
  { surahList, segmentsData },
  { wordCounts, name, style, qul: null, allowGaps },
);
output.source = {
  repo: 'TarteelAI/quran-assets audio manifest',
  kind: 'surah',
  importedAt: new Date().toISOString().slice(0, 10),
  note: 'word-level timing; segments are [wordPosition, startMs, endMs]; audio is the 128kbps audio-cdn.tarteel.ai encode — self-host for production',
};

const outFile = join(SEGMENTS_DIR, `${slug}.json`);
await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, `${JSON.stringify(output)}\n`);
console.log(`wrote ${outFile}: ${Object.keys(output.ayahs).length} ayahs (surah-by-surah)`);
if (gaps.length) console.warn(`note: ${gaps.length} ayah(s) missing (--allow-gaps)`);
if (dropped.length) console.log(`note: dropped ${dropped.length} out-of-range segment(s): ${JSON.stringify(dropped.slice(0, 20))}`);

await writeSegmentsCatalog();
console.log('updated assets/recitation-segments/catalog.json');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // entry-point guard kept for parity with the other importers; top-level
  // await above already ran the import.
}
