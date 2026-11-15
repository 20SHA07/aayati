// Replays a recording through the follow engine exactly as the worker runs it
// (JS features -> pack encoder in onnxruntime-web -> CTC head -> Follower) and
// reports which words were reached, when, and how well each fitted.
//
//   node --experimental-strip-types apps/web/scripts/follow-replay.mjs \
//     --wav <file.wav> --start 22:1:1 [--window 6] [--hop 0.45] [--output out.json]
//     [--corrupt swap|drop|none] [--verbose]
//
// --corrupt changes the EXPECTED text every 9th word (swap it for a different
// word, or drop it), which is the same as the reciter saying something else or
// skipping a word. It measures whether mistakes are noticed.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { normalizeArabic, orthographicForms } from '../../../packages/recitation-core/src/recitation-alignment.ts';
import { referenceOrdinal } from '../../../packages/recitation-core/src/recitation-reference.ts';
import { encoderInput, SAMPLE_RATE } from '../public/offline-recitation/follow/features.mjs';
import { createVocabulary } from '../public/offline-recitation/follow/ctc-align.mjs';
import { Follower, FollowSession } from '../public/offline-recitation/follow/follow-tracker.mjs';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-web/wasm');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const wavPath = arg('wav'); const startKey = arg('start', '1:1:1');
const WINDOW = Number(arg('window', '6')); const HOP = Number(arg('hop', '0.45'));
const corrupt = arg('corrupt', 'none'); const verbose = args.includes('--verbose');
if (!wavPath) { console.error('usage: follow-replay.mjs --wav <file> --start <chapter:verse:word>'); process.exit(1); }

function readWav(path) {
  const b = readFileSync(path);
  const data = b.indexOf('data', 12) + 8;
  if (b.readUInt32LE(24) !== SAMPLE_RATE || b.readUInt16LE(34) !== 16 || b.readUInt16LE(22) !== 1) throw new Error('expected 16 kHz mono 16-bit wav');
  const pcm = new Int16Array(b.buffer, b.byteOffset + data, (b.length - data) >> 1);
  let peak = 0; for (const v of pcm) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(32, 0.5 / (peak / 32768));
  return Float32Array.from(pcm, (v) => (v / 32768) * gain);
}

const pack = join(root, 'packages/voice-pack/offline-recitation');
const tokens = readFileSync(join(pack, 'models/tokens.txt'), 'utf8').split(/\r?\n/).filter(Boolean).map((line) => line.replace(/[\t ]\d+$/, ''));
const skeletons = tokens.map((token, id) => (id === tokens.length - 1 ? '' : normalizeArabic(token.replace(/▁/g, ''))));
const wordStart = tokens.map((token) => token.startsWith('▁'));
const vocabulary = createVocabulary(skeletons);
const head = new Float32Array(readFileSync(join(pack, 'follow/ctc-head.bin')).buffer.slice(0));
const V = tokens.length, D = (head.length - V) / V;
const reference = JSON.parse(readFileSync(join(root, 'packages/quran-data/assets/quran-reference-v1.json'), 'utf8')).words;
const startOrdinal = referenceOrdinal(startKey);

ort.env.wasm.numThreads = 1;
const encoder = await ort.InferenceSession.create(readFileSync(join(pack, 'models/encoder.onnx')), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });

async function logProbs(samples) {
  const { data, frames } = encoderInput(samples);
  const out = await encoder.run({ audio_signal: new ort.Tensor('float32', data, [1, 80, frames]), length: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]) });
  const enc = out.outputs.data; const T = out.outputs.dims[2];
  const lp = new Float32Array(T * V);
  const column = new Float32Array(D);
  for (let t = 0; t < T; t += 1) {
    for (let d = 0; d < D; d += 1) column[d] = enc[d * T + t];
    let max = -Infinity;
    for (let v = 0; v < V; v += 1) {
      let sum = head[V * D + v]; const row = v * D;
      for (let d = 0; d < D; d += 1) sum += head[row + d] * column[d];
      lp[t * V + v] = sum; if (sum > max) max = sum;
    }
    let total = 0; for (let v = 0; v < V; v += 1) total += Math.exp(lp[t * V + v] - max);
    const norm = max + Math.log(total);
    for (let v = 0; v < V; v += 1) lp[t * V + v] -= norm;
  }
  return { lp, frames: T };
}

// Expected words: a generous slab from the start position.
const SLAB = 400;
const expected = [];
const changed = new Map();       // ordinal in the corrupted list -> what was done
for (let i = 0, source = startOrdinal; expected.length < SLAB && source < reference.length; i += 1, source += 1) {
  const position = expected.length;
  if (corrupt === 'swap' && i % 9 === 5) { expected.push({ source, text: reference[(source + 211) % reference.length] }); changed.set(position, 'swap'); continue; }
  if (corrupt === 'drop' && i % 9 === 5) { changed.set(position, 'drop-before'); continue; }   // reciter says a word the text lacks here
  if (corrupt === 'extra' && i % 9 === 5) { expected.push({ source: -1, text: reference[(source + 211) % reference.length] }); changed.set(position, 'extra'); }
  expected.push({ source, text: reference[source] });
}
const follower = new Follower(vocabulary, skeletons, wordStart);
// Same rule as apps/web/app/follow-forms.ts.
const followForms = (text) => { const forms = new Set(orthographicForms(text)); if (text.includes('ً')) for (const form of [...forms]) if (form.length > 2 && form.endsWith('ا')) forms.add(form.slice(0, -1)); return [...forms]; };
follower.setWords(0, expected.map((word) => followForms(word.text)));
follower.setPosition(-1);
const session = new FollowSession(follower);
const events = [];          // diagnostic-style transcript events for replay-hold.mjs
const judged = new Map();   // ordinal -> last settled fit
const deliver = (results, at) => { for (const result of results) { events.push({ t: Math.round(at * 1000), kind: 'result', text: result.text, isFinal: result.isFinal, utteranceId: `follow:${result.utteranceId}` }); for (const word of result.words ?? []) judged.set(word.ordinal, word.flagged ? -99 : 0); } };

const audio = readWav(wavPath);
const seconds = audio.length / SAMPLE_RATE;
const reached = []; const compute = []; const encodeMs = [];
for (let now = HOP; ; now += HOP) {
  const end = Math.min(now, seconds); const start = Math.max(0, end - WINDOW);
  const began = performance.now();
  const { lp, frames } = await logProbs(audio.subarray(Math.round(start * SAMPLE_RATE), Math.round(end * SAMPLE_RATE)));
  encodeMs.push(performance.now() - began);
  const step = session.update(lp, frames, end);
  const update = step.update;
  deliver(step.results, end);
  compute.push(performance.now() - began);
  for (const item of update.reached) {
    reached.push({ shown: Number(end.toFixed(2)), ...item, time: Number(item.time.toFixed(2)), fit: Number(item.fit.toFixed(3)), back: update.wentBack, change: changed.get(item.ordinal) ?? null });
    if (verbose) console.log(`${end.toFixed(2).padStart(6)} word ${String(item.ordinal).padStart(3)} ${update.wentBack ? 'BACK' : '    '} fit ${item.fit.toFixed(2).padStart(6)} emitted ${item.emitted} delay ${(end - item.time).toFixed(2)} ${changed.get(item.ordinal) ?? ''} | ${normalizeArabic(expected[item.ordinal].text)} | heard ${item.heard.join(' ')}`);
  }
  if (end >= seconds) { deliver(session.finish(), end); break; }
}
const sorted = (values) => [...values].sort((a, b) => a - b);
const pct = (values, p) => { const s = sorted(values); return s.length ? Number(s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2)) : null; };
const forward = reached.filter((item) => !item.back);
const delays = forward.map((item) => item.shown - item.time);
const THRESHOLD = session.fitThreshold;
const clean = [...judged].filter(([ordinal]) => !changed.has(ordinal)).map(([, fit]) => fit);
const bad = [...judged].filter(([ordinal]) => changed.get(ordinal) === 'swap' || changed.get(ordinal) === 'extra').map(([, fit]) => fit);
const summary = {
  wav: wavPath.split(/[\\/]/).pop(), start: startKey, window: WINDOW, hop: HOP, corrupt, audioSeconds: Number(seconds.toFixed(1)),
  wordsReached: new Set(forward.map((item) => item.ordinal)).size, furthest: follower.position, wentBack: reached.filter((item) => item.back).length,
  delayP50: pct(delays, 0.5), delayP90: pct(delays, 0.9), delayMax: pct(delays, 0.999),
  computeMedianMs: Math.round(pct(compute, 0.5)), computeP90Ms: Math.round(pct(compute, 0.9)), encodeMedianMs: Math.round(pct(encodeMs, 0.5)),
  correctWords: clean.length, falseFlags: clean.filter((fit) => fit < THRESHOLD).length, fitCleanMin: pct(clean, 0),
  changedWords: bad.length, mistakesCaught: bad.filter((fit) => fit < THRESHOLD).length, fitChangedMax: pct(bad, 0.999),
};
console.log(JSON.stringify(summary));
if (arg('output')) writeFileSync(arg('output'), JSON.stringify({ summary, reached, events }, null, 1));
