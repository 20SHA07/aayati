// How fast and how reliably the follow engine's StartFinder finds where a
// recitation starts, replayed as the worker runs it (growing window up to 6 s,
// one look every --hop seconds).
//
//   node --experimental-strip-types apps/web/scripts/follow-locate-test.mjs \
//     --manifest packages/voice-pack/build/follow-eval/manifest.json [--filter x] [--mid 3]
//   ... --wav <file.wav> --start 14:19:1
//
// --mid N also starts each evaluation clip at N places in the middle of the
// passage (cut at a word boundary from the published timings), so the start
// is not always the first word of a verse.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { referenceOrdinal } from '../../../packages/recitation-core/src/recitation-reference.ts';
import { encoderInput, SAMPLE_RATE } from '../public/offline-recitation/follow/features.mjs';
import { shortenEncoder } from '../public/offline-recitation/follow/short-encoder.mjs';
import { createVocabulary } from '../public/offline-recitation/follow/ctc-align.mjs';
import { parseTokens } from '../public/offline-recitation/follow/follow-tracker.mjs';
import { StartFinder } from '../public/offline-recitation/follow/start-finder.mjs';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-web/wasm');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const HOP = Number(arg('hop', '0.5'));
const pack = join(root, 'packages/voice-pack/offline-recitation');
const { skeletons, wordStart } = parseTokens(readFileSync(join(pack, 'models/tokens.txt'), 'utf8'));
const vocabulary = createVocabulary(skeletons);
const head = new Float32Array(readFileSync(join(pack, 'follow/ctc-head.bin')).buffer.slice(0));
const V = skeletons.length, D = (head.length - V) / V;
const reference = JSON.parse(readFileSync(join(root, 'packages/quran-data/assets/quran-reference-v1.json'), 'utf8')).words;
let t = performance.now();
const finder = new StartFinder(vocabulary, skeletons, wordStart, reference);
console.error(`index built in ${Math.round(performance.now() - t)} ms`);
ort.env.wasm.numThreads = 1;
const encoderBytes = new Uint8Array(readFileSync(join(pack, 'models/encoder.onnx')));
shortenEncoder(encoderBytes);
const encoder = await ort.InferenceSession.create(encoderBytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });

function readWav(path) {
  const b = readFileSync(path);
  const data = b.indexOf('data', 12) + 8;
  const pcm = new Int16Array(b.buffer, b.byteOffset + data, (b.length - data) >> 1);
  return Float32Array.from(pcm, (v) => v / 32768);
}
async function logProbs(samples) {
  const s = samples.slice();
  let peak = 0; for (const v of s) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0 ? Math.min(32, 0.5 / peak) : 1;
  for (let i = 0; i < s.length; i += 1) s[i] *= gain;
  const { data, frames } = encoderInput(s);
  const out = await encoder.run({ audio_signal: new ort.Tensor('float32', data, [1, 80, frames]), length: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]) });
  const enc = out.outputs.data; const T = out.outputs.dims[2];
  const lp = new Float32Array(T * V); const column = new Float32Array(D);
  for (let tt = 0; tt < T; tt += 1) {
    for (let d = 0; d < D; d += 1) column[d] = enc[d * T + tt];
    let max = -Infinity;
    for (let v = 0; v < V; v += 1) { let sum = head[V * D + v]; const row = v * D; for (let d = 0; d < D; d += 1) sum += head[row + d] * column[d]; lp[tt * V + v] = sum; if (sum > max) max = sum; }
    let total = 0; for (let v = 0; v < V; v += 1) total += Math.exp(lp[tt * V + v] - max);
    const norm = max + Math.log(total); for (let v = 0; v < V; v += 1) lp[tt * V + v] -= norm;
  }
  return { lp, frames: T };
}

/** @returns { lockedAt, startOrdinal, correct } */
async function locate(audio, expectedStart, firstSpeech = 0) {
  const seconds = audio.length / SAMPLE_RATE;
  let findMs = 0, looks = 0;
  for (let now = HOP; now <= Math.min(seconds, 25); now += HOP) {
    const start = Math.max(0, now - 6);
    const { lp, frames } = await logProbs(audio.subarray(Math.round(start * SAMPLE_RATE), Math.round(now * SAMPLE_RATE)));
    const began = performance.now();
    const found = finder.find(lp, frames);
    findMs += performance.now() - began; looks += 1;
    if (args.includes('--verbose')) console.log(now.toFixed(1), found ? JSON.stringify({ heard: found.heard?.join(' '), best: found.best && { at: keyOf(found.best.start), words: found.best.words, score: Number(found.best.score.toFixed(3)) }, lead: found.lead == null ? null : Number(found.lead.toFixed(3)), expected: keyOf(expectedStart) }) : 'null');
    if (found && !found.listening) {
      // Correct when the locked passage covers the true start: its first
      // spoken word is the true start, or a word or two around it.
      // As the engine does: look back over everything heard so far (up to 20 s).
      const all = await logProbs(audio.subarray(Math.round(Math.max(0, now - 20) * SAMPLE_RATE), Math.round(now * SAMPLE_RATE)));
      found.start = finder.firstSpoken(all.lp, all.frames, found);
      const correct = Math.abs(found.start - expectedStart) <= 1;
      return { lockedAt: Number((now - firstSpeech).toFixed(2)), startOrdinal: found.start, correct, off: found.start - expectedStart, words: found.best.words, findMs: Math.round(findMs / looks) };
    }
  }
  return { lockedAt: null, correct: false, findMs: Math.round(findMs / Math.max(1, looks)) };
}

const rows = [];
if (arg('manifest')) {
  const manifestPath = arg('manifest'); const dir = dirname(manifestPath);
  const clips = JSON.parse(readFileSync(manifestPath, 'utf8')).filter((clip) => clip.speed === 1 && (!arg('filter') || clip.name.includes(arg('filter'))));
  const mids = Number(arg('mid', '0'));
  for (const clip of clips) {
    const audio = readWav(join(dir, `${clip.name}.wav`));
    const truth = clip.words;
    const cuts = [{ index: -1 }];
    for (let k = 1; k <= mids; k += 1) { const index = Math.floor((truth.length * k) / (mids + 1)); if (index > 0 && index < truth.length - 4) cuts.push({ index }); }
    for (const cut of cuts) {
      // Cut just after the end of the word before the new start.
      const from = cut.index < 0 ? 0 : truth[cut.index - 1].end;
      const startKey = cut.index < 0 ? clip.start : truth[cut.index].key;
      const piece = audio.subarray(Math.round(from * SAMPLE_RATE));
      const firstSpeech = cut.index < 0 ? Math.max(0, (truth[0]?.end ?? 0) - 0.8) : 0;
      const result = await locate(piece, referenceOrdinal(startKey), firstSpeech);
      const row = { clip: clip.name, from: startKey, ...result, foundKey: result.startOrdinal != null ? keyOf(result.startOrdinal) : null };
      rows.push(row); console.log(JSON.stringify(row));
    }
  }
} else {
  const result = await locate(readWav(arg('wav')), referenceOrdinal(arg('start')));
  rows.push({ clip: arg('wav'), from: arg('start'), ...result, foundKey: result.startOrdinal != null ? keyOf(result.startOrdinal) : null });
  console.log(JSON.stringify(rows[0]));
}
function keyOf(ordinal) {
  // referenceOrdinal is a bijection; invert it by search within the verse index.
  let chapter = 1;
  while (chapter < 114 && referenceOrdinal(`${chapter + 1}:1:1`) <= ordinal) chapter += 1;
  let verse = 1;
  for (;;) { try { if (referenceOrdinal(`${chapter}:${verse + 1}:1`) <= ordinal) { verse += 1; continue; } } catch { /* last verse */ } break; }
  return `${chapter}:${verse}:${ordinal - referenceOrdinal(`${chapter}:${verse}:1`) + 1}`;
}
const locked = rows.filter((row) => row.lockedAt != null);
const times = locked.map((row) => row.lockedAt).sort((a, b) => a - b);
console.log(JSON.stringify({ tries: rows.length, locked: locked.length, correct: rows.filter((row) => row.correct).length, wrong: locked.filter((row) => !row.correct).length,
  lockP50: times[times.length >> 1] ?? null, lockP90: times[Math.floor(times.length * 0.9)] ?? null }));
