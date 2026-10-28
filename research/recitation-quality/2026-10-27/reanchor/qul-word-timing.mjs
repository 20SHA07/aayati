// Real per-word latency against QUL word timestamps (Alafasy, api.quran.com recitation 7).
// For each fixture built from the local Alafasy ayah clips, locate every ayah in the joined
// audio (clip-offsets.json: exact sample match), turn QUL [word, startMs, endMs] into spoken
// times, then replay a real-clock worker run through the production aligner and report:
//   shown  = first time the word appeared (tentative or confirmed) minus the word's end
//   credit = first time a FINAL transcript confirmed it minus the word's end
// Negative "shown" means the word lit up while it was still being spoken.
// Run from the repo root:
//   node --experimental-strip-types research/recitation-quality/2026-10-27/reanchor/qul-word-timing.mjs [--out report.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildScorecard } from '../../../../apps/web/scripts/recitation-quality-scorecard.mjs';
import { QuranTranscriptAligner, orthographicForms } from '../../../../packages/recitation-core/src/recitation-alignment.ts';
import { RecitationReferenceWindow } from '../../../../packages/recitation-core/src/recitation-reference.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../..');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const qul = readJson(path.join(root, 'packages/quran-data/assets/recitation-segments/alafasy.json')).ayahs;
const offsets = readJson(path.join(here, 'clip-offsets.json'));
const frozen = path.join(here, '..', 'frozen');
const manifest = readJson(path.join(frozen, 'fixtures/manifest.json'));
const annotations = readJson(path.join(here, '..', 'annotations.json'));
const report = readJson(path.join(here, '..', 'worker-benchmark-frozen.json'));
const text = readJson(path.join(root, 'packages/quran-data/assets/quran-reference-v1.json')).words;
// --variant commit3 reads exp/paced-<tag>-commit3.json instead of the baseline paced-<tag>-rerun.json.
const variantIndex = process.argv.indexOf('--variant');
const variant = variantIndex > 0 ? process.argv[variantIndex + 1] : null;
const runFile = (tag) => variant ? `exp/paced-${tag}-${variant}.json` : `paced-${tag}-rerun.json`;
const runs = [['ikhlas-control', runFile('control')], ['ikhlas-repeat-verse2', runFile('repeat')], ['ikhlas-skip-verse2', runFile('skip')]]
  .filter(([, file]) => fs.existsSync(path.join(here, file)));

const pct = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null;
const stats = (values) => { const v = [...values].sort((a, b) => a - b); return { n: v.length, p10: pct(v, .1), p50: pct(v, .5), p90: pct(v, .9), max: v.at(-1) ?? null }; };
const round = (x) => x === null ? null : Math.round(x);

const out = { source: 'QUL/api.quran.com Alafasy word timings; clips located by exact sample match', fixtures: {} };
const knownWords = new Set(text.flatMap((word) => [...orthographicForms(word)]));
const allShown = [], allCredit = [], allFollowed = [];
for (const [id, file] of runs) {
  // First occurrence of each spoken word, as seconds from audio start.
  const wordEnd = {}, wordStart = {};
  for (const verse of [1, 2, 3, 4]) {
    const start = offsets[id]['v' + verse]?.[0];
    if (start === undefined) continue; // omitted verse
    for (const [position, startMs, endMs] of qul[`112:${verse}`].segments) {
      wordStart[`112:${verse}:${position}`] = start + startMs / 1000;
      wordEnd[`112:${verse}:${position}`] = start + endMs / 1000;
    }
  }
  
  void annotations;
  const paced = { ...readJson(path.join(here, file)), name: id };
  const card = buildScorecard(report, manifest, annotations, text, [paced]);
  const events = card.pacedScenarios[0].resultEvents;
  const firstSeen = new Map(), firstCredit = new Map();
  for (const event of events) {
    for (const key of [...event.tentativeWordKeys, ...event.matchedWordKeys]) if (!firstSeen.has(key)) firstSeen.set(key, event.availableMs);
    if (event.isFinal) for (const key of event.matchedWordKeys) if (!firstCredit.has(key)) firstCredit.set(key, event.availableMs);
  }
  // "Followed" is what the reader shows and counts: a word settled across partials (stablePartialUpdates: 2)
  // or confirmed by a final. Saved credit still waits for the final.
  const stableAligner = new QuranTranscriptAligner([], { continuePastIssues: true, knownWords, stablePartialUpdates: 2 });
  const stableRef = new RecitationReferenceWindow(text, '112:1:1');
  const firstFollowed = new Map();
  for (const result of paced.results) {
    stableAligner.addReferenceWords(stableRef.take(stableAligner.getSnapshot().nextWordKey));
    const snapshot = stableAligner.update({ utteranceId: String(result.utteranceId), text: result.text, isFinal: result.isFinal });
    for (const key of result.isFinal ? snapshot.matchedWordKeys : snapshot.stableWordKeys) if (!firstFollowed.has(key)) firstFollowed.set(key, result.receivedMs);
  }
  const words = [], shown = [], credit = [], followed = [];
  for (const key of Object.keys(wordEnd)) {
    const endMs = wordEnd[key] * 1000;
    const s = firstSeen.get(key), c = firstCredit.get(key), f = firstFollowed.get(key);
    if (f !== undefined) followed.push(f - endMs);
    words.push({ key, spokenMs: round(wordStart[key] * 1000), endMs: round(endMs), shownMs: s ?? null, creditMs: c ?? null, shownAfterEndMs: s === undefined ? null : round(s - endMs), creditAfterEndMs: c === undefined ? null : round(c - endMs), followedAfterEndMs: f === undefined ? null : round(f - endMs) });
    if (s !== undefined) shown.push(s - endMs);
    if (c !== undefined) credit.push(c - endMs);
  }
  const spokenCount = Object.keys(wordEnd).length;
  out.fixtures[id] = { spokenWords: spokenCount, shownCount: shown.length, creditedCount: credit.length, shownAfterEndMs: stats(shown), creditAfterEndMs: stats(credit), followedAfterEndMs: stats(followed), shownBeforeWordEnd: shown.filter((x) => x < 0).length, words };
  allShown.push(...shown); allCredit.push(...credit); allFollowed.push(...followed);
}
out.overall = { shownAfterEndMs: stats(allShown), creditAfterEndMs: stats(allCredit), followedAfterEndMs: stats(allFollowed), shownBeforeWordEnd: allShown.filter((x) => x < 0).length, total: allShown.length };

console.log('Per-word latency relative to the moment the reciter finished each word (ms; negative = shown early)\n');
for (const [id, f] of Object.entries(out.fixtures)) {
  console.log(`${id}: ${f.shownCount}/${f.spokenWords} words shown, ${f.creditedCount} credited`);
  console.log(`  shown  after word end  p10 ${round(f.shownAfterEndMs.p10)}  p50 ${round(f.shownAfterEndMs.p50)}  p90 ${round(f.shownAfterEndMs.p90)}  max ${round(f.shownAfterEndMs.max)}   (${f.shownBeforeWordEnd} shown before the word ended)`);
  console.log(`  FOLLOWED (settled partial or final)  p10 ${round(f.followedAfterEndMs.p10)}  p50 ${round(f.followedAfterEndMs.p50)}  p90 ${round(f.followedAfterEndMs.p90)}  max ${round(f.followedAfterEndMs.max)}`);
  console.log(`  credit after word end  p10 ${round(f.creditAfterEndMs.p10)}  p50 ${round(f.creditAfterEndMs.p50)}  p90 ${round(f.creditAfterEndMs.p90)}  max ${round(f.creditAfterEndMs.max)}`);
}
const o = out.overall;
console.log(`\nOVERALL shown p50 ${round(o.shownAfterEndMs.p50)} ms, p90 ${round(o.shownAfterEndMs.p90)} ms | followed p50 ${round(o.followedAfterEndMs.p50)} ms, p90 ${round(o.followedAfterEndMs.p90)} ms | saved credit p50 ${round(o.creditAfterEndMs.p50)} ms, p90 ${round(o.creditAfterEndMs.p90)} ms | ${o.shownBeforeWordEnd}/${o.total} shown before the word ended`);
const outIndex = process.argv.indexOf('--out');
if (outIndex > 0) { fs.writeFileSync(path.resolve(process.argv[outIndex + 1]), JSON.stringify(out, null, 2) + '\n', { flag: 'wx' }); console.log('wrote', process.argv[outIndex + 1]); }
