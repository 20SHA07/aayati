// Tests for the QUL importers. All fixtures are synthetic in-memory objects
// in the documented QUL export shapes, covering surahs 1 and 112 only; word
// counts come from assets/quran-pages-v1 exactly like the importers load
// them. Nothing is written under assets/ — file outputs go to a temp dir.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { convertAyahRecitation, convertSurahRecitation, writeSegmentsCatalog } from '../scripts/import-qul-recitation.mjs';
import { convertWordTranslation, mergeWordTranslationCatalog } from '../scripts/import-qul-word-translation.mjs';
import { convertMutashabihat, convertSimilarAyah } from '../scripts/import-qul-mutashabihat.mjs';
import { loadVerseWordCounts } from '../scripts/lib/verse-word-counts.mjs';
import { readTable } from '../scripts/lib/qul-sqlite.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const segmentsDir = join(assets, 'recitation-segments');

const allCounts = await loadVerseWordCounts();
const keysOf = (...surahs) => [...allCounts.keys()].filter((key) => surahs.includes(Number(key.split(':')[0])));
const wordCounts = new Map(keysOf(1, 112).map((key) => [key, allCounts.get(key)]));

const BASE = 'https://audio-cdn.tarteel.ai/qul/ayah-audio/test/';

function ayahFixture() {
  const json = {};
  for (const [key, count] of wordCounts) {
    const [surah, ayah] = key.split(':').map(Number);
    json[key] = {
      surah_number: surah,
      ayah_number: ayah,
      audio_url: `${BASE}${surah}/${ayah}.mp3`,
      duration: 3000,
      segments: Array.from({ length: count }, (_, index) => [index + 1, index * 100, index * 100 + 90]),
    };
  }
  return json;
}

test('ayah pack: audioBase split, integer coercion, out-of-range segment dropped', () => {
  const json = ayahFixture();
  json['1:1'].segments = [[2, 100, 190], [1, 0.9, 90.4], [99, 500, 600]]; // unsorted + out-of-range
  const { output, dropped, gaps } = convertAyahRecitation(json, { wordCounts, name: 'Test Reciter', style: 'murattal', qul: '999' });
  assert.equal(gaps.length, 0);
  assert.equal(output.version, 1);
  assert.equal(output.source.kind, 'ayah');
  assert.equal(output.audioBase, BASE);
  assert.equal(output.ayahs['1:1'].url, '1/1.mp3');
  // sorted by start, coerced to integers, position 99 dropped (word count is 4)
  assert.deepEqual(output.ayahs['1:1'].segments, [[1, 0, 90], [2, 100, 190]]);
  assert.deepEqual(dropped, [{ verse: '1:1', segment: [99, 500, 600] }]);
});

test('ayah pack: missing ayah is a gap error unless allowGaps', () => {
  const json = ayahFixture();
  delete json['1:2'];
  delete json['112:3'];
  assert.throws(() => convertAyahRecitation(json, { wordCounts, name: 'T' }), /2 gap\(s\)/);
  const { output, gaps } = convertAyahRecitation(json, { wordCounts, name: 'T', allowGaps: true });
  assert.equal(gaps.length, 2);
  assert.equal(output.ayahs['1:2'], undefined);
  assert.ok(output.ayahs['1:1']);
});

test('ayah pack: ayah with no usable segments still gets segments: []', () => {
  const json = ayahFixture();
  json['1:1'].segments = [];
  const { output, gaps } = convertAyahRecitation(json, { wordCounts, name: 'T' });
  assert.equal(gaps.length, 0);
  assert.deepEqual(output.ayahs['1:1'].segments, []);
});

test('surah pack: startMs/endMs and surah-relative url', () => {
  const surahList = {
    1: { surah_number: 1, audio_url: 'https://audio-cdn.tarteel.ai/qul/surah/test/001.mp3', duration: 50000 },
    112: { surah_number: 112, audio_url: 'https://audio-cdn.tarteel.ai/qul/surah/test/112.mp3', duration: 8000 },
  };
  const segmentsData = {};
  for (const [key, count] of wordCounts) {
    segmentsData[key] = {
      duration_sec: 3,
      duration_ms: 3000,
      timestamp_from: 1000.6,
      timestamp_to: 4000.2,
      segments: Array.from({ length: count }, (_, index) => [index + 1, 1000 + index * 100, 1000 + index * 100 + 90]),
    };
  }
  const { output, gaps } = convertSurahRecitation({ surahList, segmentsData }, { wordCounts, name: 'Test', qul: '41' });
  assert.equal(gaps.length, 0);
  assert.equal(output.version, 2);
  assert.equal(output.source.kind, 'surah');
  assert.equal(output.audioBase, 'https://audio-cdn.tarteel.ai/qul/surah/test/');
  assert.deepEqual(output.ayahs['112:1'].url, '112.mp3');
  assert.equal(output.ayahs['1:1'].url, '001.mp3');
  assert.equal(output.ayahs['1:1'].startMs, 1000);
  assert.equal(output.ayahs['1:1'].endMs, 4000);
  assert.equal(output.ayahs['1:1'].segments.length, wordCounts.get('1:1'));

  delete segmentsData['1:5'];
  assert.throws(() => convertSurahRecitation({ surahList, segmentsData }, { wordCounts, name: 'T' }), /gap\(s\)/);
});

test('segments catalog: includes existing packs plus a new slug', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'segments-catalog-'));
  try {
    await copyFile(join(segmentsDir, 'alafasy.json'), join(tmp, 'alafasy.json'));
    await copyFile(join(segmentsDir, 'husary.json'), join(tmp, 'husary.json'));
    const { output } = convertAyahRecitation(ayahFixture(), { wordCounts, name: 'Aaa Test', style: 'mujawwad', qul: '999' });
    await writeFile(join(tmp, 'zzz-test.json'), JSON.stringify(output));
    const catalog = await writeSegmentsCatalog({ segmentsDir: tmp });
    assert.equal(catalog.version, 1);
    assert.equal(catalog.reciters.length, 3);
    assert.deepEqual(catalog.reciters.map((r) => r.name), [...catalog.reciters.map((r) => r.name)].sort((a, b) => a.localeCompare(b)));
    const alafasy = catalog.reciters.find((r) => r.slug === 'alafasy');
    assert.equal(alafasy.audioKind, 'ayah');
    assert.equal(alafasy.hasSegments, true);
    assert.equal(alafasy.source, 'https://api.quran.com/api/v4/recitations/7/by_chapter/{chapter}?fields=segments');
    const added = catalog.reciters.find((r) => r.slug === 'zzz-test');
    assert.equal(added.style, 'mujawwad');
    assert.equal(added.source, '999');
    // catalog.json file itself was written and is valid JSON
    const written = JSON.parse(await readFile(join(tmp, 'catalog.json'), 'utf8'));
    assert.equal(written.reciters.length, 3);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('wbw: chapter split, dense positions, html stripped, warnings', () => {
  const count11 = wordCounts.get('1:1');
  const rows = [
    { surah: 1, ayah: 1, word: 1, text: 'In <b>the</b>  name' },
    { surah: 1, ayah: 1, word: 2, text: 'of' },
    // position 3 missing → "" ; position count11+1 beyond our words → extends array
    { surah: 1, ayah: 1, word: count11 + 1, text: 'extra' },
    { surah: 112, ayah: 1, word: 1, text: 'Say' },
    { surah: 112, ayah: 1, word: 2, text: 'He' },
    { surah: 112, ayah: 1, word: 3, text: 'is' },
    { surah: 112, ayah: 1, word: 4, text: 'Allah' },
  ];
  const { chapters, warnings } = convertWordTranslation(rows, { id: 'en-wbw-test', wordCounts });
  const ch1 = chapters.get(1);
  assert.equal(ch1.id, 'en-wbw-test');
  assert.equal(ch1.chapter, 1);
  assert.equal(ch1.verses['1'].length, count11 + 1);
  assert.equal(ch1.verses['1'][0], 'In the name');
  assert.equal(ch1.verses['1'][2], '');
  assert.equal(ch1.verses['1'][count11], 'extra');
  // 112:1 glosses match our word count → dense array, no warning for it
  assert.equal(chapters.get(112).verses['1'].length, wordCounts.get('112:1'));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /1:1/);
});

test('wbw catalog merge: replace same id, sorted by languageName then name', () => {
  const existing = {
    version: 1,
    wordTranslations: [
      { id: 'en-old', name: 'Zed', language: 'en', languageName: 'English', license: null, path: 'word-translations/en-old' },
      { id: 'ur-wbw', name: 'Alpha', language: 'ur', languageName: 'اردو', license: null, path: 'word-translations/ur-wbw' },
    ],
  };
  const entry = { id: 'en-old', name: 'New name', language: 'en', languageName: 'English', license: 'x', path: 'word-translations/en-old' };
  const merged = mergeWordTranslationCatalog(existing, entry);
  assert.equal(merged.wordTranslations.length, 2);
  assert.equal(merged.wordTranslations.find((e) => e.id === 'en-old').name, 'New name');
});

test('mutashabihat: range clipping, dangling id removal, byVerse ordering', () => {
  const key = '1:1';
  const max = wordCounts.get(key);
  const phrases = {
    50: { surahs: [1], ayahs: [1], count: 5, source: { key, from: 1, to: 2 }, ayah: { [key]: [[0, 2], [1, max + 10], [max + 5, max + 9]] } },
    // QUL exports single-word ranges as [n] (to_ranges does .uniq) → [n, n]
    60: { surahs: [1], ayahs: [2], count: 2, source: { key: '1:2', from: 1, to: 1 }, ayah: { '1:2': [[1, 1], [3]] } },
    70: { surahs: [9], ayahs: [9], count: 9, source: { key: '9:9', from: 1, to: 2 }, ayah: { '9:9': [[1, 2]] } }, // unknown verse → phrase dropped
  };
  const phraseVerses = { [key]: [50, 60, 70], '1:2': [60, 70] };
  const { output, report } = convertMutashabihat({ phrases, phraseVerses }, { wordCounts, qul: '73' });
  assert.equal(output.version, 1);
  assert.equal(output.source.qul, '73');
  // phrase 50: [0,2] clipped to [1,2]; [1, max+10] clipped to [1,max]; fully-out range dropped
  assert.deepEqual(output.phrases['50'].ayah[key], [[1, 2], [1, max]]);
  assert.equal(report.clippedRanges, 2);
  assert.ok(report.droppedRanges >= 1);
  assert.equal(output.phrases['70'], undefined);
  assert.equal(report.droppedPhrases, 1);
  assert.deepEqual(output.phrases['60'].ayah['1:2'], [[1, 1], [3, 3]]);
  // byVerse: phrase 70 removed everywhere; ids sorted by count desc → [50, 60]
  assert.deepEqual(output.byVerse[key], [50, 60]);
  assert.deepEqual(output.byVerse['1:2'], [60]);
  assert.equal(report.danglingIds, 2);
});

test('similar-ayah: sorted by score desc then coverage desc; ranges vs matched count', () => {
  const max = wordCounts.get('112:1');
  const similar = {
    '1:1': [
      { matched_ayah_key: '112:2', matched_words_count: 3, coverage: 0.7, score: 0.5, match_words: [[1, 2]] },
      { matched_ayah_key: '112:1', matched_words_count: 4, coverage: 0.6, score: 0.9, match_words: [[1, max + 10]] },
      { matched_ayah_key: '9:9', matched_words_count: 1, coverage: 1, score: 1, match_words: [[1, 1]] }, // unknown matched → dropped
    ],
    '8:8': [{ matched_ayah_key: '1:1', matched_words_count: 1, coverage: 1, score: 1, match_words: [[1, 1]] }], // unknown key → verse dropped
  };
  const { output, report } = convertSimilarAyah(similar, { wordCounts, qul: '74' });
  const list = output.byVerse['1:1'];
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((m) => m.key), ['112:1', '112:2']); // score desc
  assert.deepEqual(list[0].ranges, [[1, max]]); // clipped to matched ayah's count
  assert.equal(list[0].words, 4);
  assert.equal(output.byVerse['8:8'], undefined);
  assert.equal(report.unknownMatches, 1);
  assert.equal(report.unknownVerses, 1);
});

test('readTable reads a sqlite db created with node:sqlite', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const tmp = await mkdtemp(join(tmpdir(), 'qul-sqlite-'));
  try {
    const dbPath = join(tmp, 'tiny.db');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE verses (surah_number INTEGER, ayah_number INTEGER, audio_url TEXT, segments TEXT)');
    db.prepare('INSERT INTO verses VALUES (?, ?, ?, ?)').run(1, 1, 'https://x/1.mp3', '[[1,0,100]]');
    db.close();
    const rows = await readTable(dbPath, 'verses');
    assert.deepEqual(rows, [{ surah_number: 1, ayah_number: 1, audio_url: 'https://x/1.mp3', segments: '[[1,0,100]]' }]);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
