// Run: node --experimental-strip-types scripts/replay-voice-mapping.mjs --report <benchmark.json> [--report ...] [--json <out>]
// End-to-end "voice mapping" check: replays the transcripts a benchmark run
// captured from the real worker through the SAME pipeline the reader uses —
// QuranRecitationLocator (find start) → RecitationReferenceWindow →
// QuranTranscriptAligner — and reports whether the recited passage was
// located at the right word and whether every expected word was confirmed.
// No model inference here; the benchmark JSON supplies the worker output.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QuranRecitationLocator } from '../../../packages/recitation-core/src/recitation-locator.ts';
import { RecitationReferenceWindow, validateRecitationReference } from '../../../packages/recitation-core/src/recitation-reference.ts';
import { QuranTranscriptAligner, referenceWordKey } from '../../../packages/recitation-core/src/recitation-alignment.ts';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reports = args.flatMap((arg, index) => (arg === '--report' ? [resolve(args[index + 1])] : []));
const jsonOut = args.includes('--json') ? resolve(args[args.indexOf('--json') + 1]) : null;
if (!reports.length) { console.error('usage: --report <benchmark.json> [--report ...] [--json <out>]'); process.exit(2); }

const referenceText = validateRecitationReference(JSON.parse(readFileSync(join(app, 'public/quran-reference-v1.json'), 'utf8')));
const canonical = [];
for (let page = 1; page <= 604; page++) {
  const data = JSON.parse(readFileSync(join(app, `public/quran-pages-v1/${page}.json`), 'utf8'));
  canonical.push(...data.words.filter((word) => word.charType === 'word'));
}

// Expected verse range per scenario. Manifest-backed runs carry it in
// `source`; `--wav` runs only carry the file path, so map the label prefix.
const labelRanges = [
  [/^fatihah/, { chapterId: 1, verseIds: [1, 2, 3] }],
  [/^(alafasy|husary)112/, { chapterId: 112, verseIds: [1, 2, 3, 4] }],
];
function expectedFor(scenario) {
  const source = scenario.source ?? {};
  let range = Number.isInteger(source.chapterId) && Array.isArray(source.verseIds) ? source : null;
  if (!range) {
    if (['normal', 'quiet04', 'quiet02', 'continuous'].includes(scenario.name)) range = { chapterId: 1, verseIds: [1, 2, 3], repeat: scenario.name === 'continuous' ? scenario.coverage.expectedWords / 10 : 1 };
    else range = labelRanges.find(([pattern]) => pattern.test(scenario.name))?.[1] ?? null;
  }
  if (!range) throw new Error(`${scenario.name}: cannot derive the expected verse range`);
  let words = canonical.filter((word) => word.chapterId === range.chapterId && range.verseIds.includes(word.verseId));
  if (range.expectedPrefix === 'basmala') words = [...canonical.filter((word) => word.chapterId === 1 && word.verseId === 1), ...words];
  return { keys: words.map(referenceWordKey), repeat: Number.isInteger(range.repeat) && range.repeat > 1 ? range.repeat : 1 };
}

// Mirrors reader.tsx: extendTrackingReference() before every aligner update.
function makeTracker(startKey) {
  const window = new RecitationReferenceWindow(referenceText, startKey);
  const aligner = new QuranTranscriptAligner([]);
  const extend = () => { const words = window.take(aligner.getSnapshot().nextWordKey); if (words.length) aligner.addReferenceWords(words); };
  extend();
  return { update(result) { extend(); return aligner.update(result); }, snapshot: () => aligner.getSnapshot() };
}

function replay(scenario, findStart) {
  const { keys: expected, repeat } = expectedFor(scenario);
  const results = scenario.results.map((message) => ({ utteranceId: String(message.utteranceId), text: message.text, isFinal: Boolean(message.isFinal) }));
  const out = { name: scenario.name, mode: findStart ? 'find-start' : 'anchored', expectedWords: expected.length * repeat, located: null, locatorStatus: null, confirmed: 0, prefixIntact: true, passes: 0, blocked: null, issue: null, uncertainFinals: 0, ok: false };
  let tracker = findStart ? null : makeTracker(expected[0]);
  let locator = findStart ? new QuranRecitationLocator(referenceText) : null;
  const consumed = new Set();
  let confirmedTotal = 0;
  let passConfirmed = 0;
  const check = (snapshot) => {
    const keys = snapshot.confirmedWordKeys;
    if (keys.some((key, index) => key !== expected[index])) out.prefixIntact = false;
    passConfirmed = keys.length;
    // Repeated-range stress fixtures: a finished pass restarts, as the reader
    // requires an explicit range reselection (never a silent rewind).
    if (keys.length === expected.length && out.passes + 1 < repeat) { out.passes += 1; confirmedTotal += keys.length; passConfirmed = 0; tracker = makeTracker(expected[0]); }
    out.blocked = snapshot.blockedWordKey; out.issue = snapshot.issue ? `${snapshot.issue.kind}@${snapshot.issue.wordKey}` : null;
  };
  for (const result of results) {
    if (locator) {
      const found = locator.accept(result);
      out.locatorStatus = found.status;
      if (found.status !== 'located' || !found.match) continue;
      out.located = found.match.wordKey;
      locator = null;
      for (const id of found.match.consumedUtteranceIds) consumed.add(id);
      tracker = makeTracker(found.match.wordKey);
      for (const final of found.match.replay) check(tracker.update(final));
      continue;
    }
    if (consumed.has(result.utteranceId)) continue;
    const snapshot = tracker.update(result);
    if (result.isFinal && snapshot.uncertain) out.uncertainFinals += 1;
    check(snapshot);
  }
  out.confirmed = confirmedTotal + passConfirmed;
  out.passes += 1;
  out.coverage = Math.round((out.confirmed / out.expectedWords) * 1000) / 1000;
  out.ok = out.prefixIntact && out.confirmed === out.expectedWords && (!findStart || out.located === expected[0]) && out.blocked === null;
  return out;
}

const rows = [];
for (const path of reports) {
  const report = JSON.parse(readFileSync(path, 'utf8'));
  for (const scenario of report.scenarios) for (const findStart of [true, false]) rows.push({ report: path, ...replay(scenario, findStart) });
}
const width = Math.max(...rows.map((row) => row.name.length));
for (const row of rows) console.log(`${row.ok ? 'ok  ' : 'FAIL'} ${row.name.padEnd(width)} ${row.mode.padEnd(10)} located=${row.located ?? '-'}${row.locatorStatus && row.located === null ? `(${row.locatorStatus})` : ''} confirmed=${row.confirmed}/${row.expectedWords} prefix=${row.prefixIntact} blocked=${row.blocked ?? '-'} issue=${row.issue ?? '-'}`);
const failures = rows.filter((row) => !row.ok);
console.log(`\n${rows.length - failures.length}/${rows.length} mapping replays fully covered`);
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ createdAt: new Date().toISOString(), reports, rows }, null, 2));
process.exitCode = failures.length ? 1 : 0;
