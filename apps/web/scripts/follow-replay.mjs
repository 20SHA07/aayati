// Replays recordings through the follow engine exactly as the worker runs it
// (JS features -> pack encoder in onnxruntime-web -> CTC head -> Follower ->
// FollowSession), then through the reader's real aligner in stop-and-wait
// mode, and reports which words were reached, when, and what was flagged.
//
// One recording:
//   node --experimental-strip-types apps/web/scripts/follow-replay.mjs \
//     --wav <file.wav> --start 22:1:1 [--window 6] [--hop 0.45] [--output out.json]
//     [--corrupt swap|near|extra|drop] [--verbose] [--cache <dir>]
// An evaluation set built by packages/voice-pack/scripts/follow-eval-build.py:
//   ... follow-replay.mjs --manifest <dir>/manifest.json [--filter text] [--output results.json]
//
// --corrupt changes the EXPECTED text every 9th word (swap it for a different
// word, add a word the reciter does not say, or drop one), which is the same
// as the reciter saying something else or skipping a word.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { QuranTranscriptAligner, normalizeArabic, orthographicForms } from '../../../packages/recitation-core/src/recitation-alignment.ts';
import { RecitationReferenceWindow, referenceOrdinal } from '../../../packages/recitation-core/src/recitation-reference.ts';
import { encoderInput, leadingQuiet, SAMPLE_RATE } from '../public/offline-recitation/follow/features.mjs';
import { shortenEncoder } from '../public/offline-recitation/follow/short-encoder.mjs';
import { createVocabulary } from '../public/offline-recitation/follow/ctc-align.mjs';
import { Follower, FollowSession, parseTokens } from '../public/offline-recitation/follow/follow-tracker.mjs';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-web/wasm');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const WINDOW = Number(arg('window', '6')); const HOP = Number(arg('hop', '0.45'));
// --pad N appends N seconds of silence (--padnoise: its amplitude) to every window, to see whether the model commits the newest word sooner when it sees the word end.
const PAD = Number(arg('pad', '0')); const PAD_NOISE = Number(arg('padnoise', '0'));
const corrupt = arg('corrupt', 'none'); const verbose = args.includes('--verbose');
if (!arg('wav') && !arg('manifest')) { console.error('usage: follow-replay.mjs --wav <file> --start <chapter:verse:word> | --manifest <manifest.json>'); process.exit(1); }

function readWav(path) {
  const b = readFileSync(path);
  const data = b.indexOf('data', 12) + 8;
  if (b.readUInt32LE(24) !== SAMPLE_RATE || b.readUInt16LE(34) !== 16 || b.readUInt16LE(22) !== 1) throw new Error('expected 16 kHz mono 16-bit wav');
  const pcm = new Int16Array(b.buffer, b.byteOffset + data, (b.length - data) >> 1);
  return Float32Array.from(pcm, (v) => v / 32768);
}

const pack = join(root, 'packages/voice-pack/offline-recitation');
// --pack <dir> overrides individual files of the shipped pack with a candidate model's.
const packFile = (path) => (arg('pack') && existsSync(join(arg('pack'), path)) ? join(arg('pack'), path) : join(pack, path));
const { skeletons, wordStart } = parseTokens(readFileSync(packFile('models/tokens.txt'), 'utf8'));
const vocabulary = createVocabulary(skeletons);
const head = new Float32Array(readFileSync(packFile('follow/ctc-head.bin')).buffer.slice(0));
const V = skeletons.length, D = (head.length - V) / V;
const reference = JSON.parse(readFileSync(join(root, 'packages/quran-data/assets/quran-reference-v1.json'), 'utf8')).words;
const knownWords = new Set(reference.flatMap((word) => [...orthographicForms(word)]));
// Same rule as apps/web/app/follow-forms.ts.
const SEATED_HAMZA = /ـ[ً-ٕٓ-ٟ]*ٔ/g;
const followForms = (text) => { const forms = new Set(orthographicForms(text)); if (/ـ[ً-ٕٓ-ٟ]*ٔ/.test(text)) for (const form of orthographicForms(text.replace(SEATED_HAMZA, 'ئ'))) forms.add(form); if (text.includes('ً')) for (const form of [...forms]) if (form.length > 2 && form.endsWith('ا')) forms.add(form.slice(0, -1)); return [...forms]; };

ort.env.wasm.numThreads = 1;
const encoderBytes = new Uint8Array(readFileSync(packFile('models/encoder.onnx')));
shortenEncoder(encoderBytes);
const encoder = await ort.InferenceSession.create(encoderBytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });

// --cache <dir> keeps each window's model output: it depends on the audio only, so
// other expected texts and judging thresholds can then be tried in seconds.
const cacheDir = arg('cache');
async function cached(key, compute) {
  if (!cacheDir) return compute();
  const path = join(cacheDir, `${key.replace(/[^\w.-]/g, '_')}.lp`);
  if (existsSync(path)) { const b = readFileSync(path); return { frames: b.readUInt32LE(0), lp: new Float32Array(b.buffer.slice(b.byteOffset + 4, b.byteOffset + b.length)) }; }
  const out = await compute();
  const header = Buffer.alloc(4); header.writeUInt32LE(out.frames);
  writeFileSync(path, Buffer.concat([header, Buffer.from(out.lp.buffer)]));
  return out;
}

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


// Another Quran word within one or two letters of `word` (bare letters), or null.
const bareVocabulary = [...new Map(reference.map((word) => [normalizeArabic(word), word])).entries()];
const nearCache = new Map();
function distance(x, y, limit) {
  if (Math.abs(x.length - y.length) > limit) return limit + 1;
  let previous = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= y.length; j += 1) row.push(Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)));
    previous = row;
  }
  return previous[y.length];
}
function nearWord(word) {
  const bare = normalizeArabic(word);
  if (bare.length < 4) return null;
  if (nearCache.has(bare)) return nearCache.get(bare);
  let best = null, bestDistance = 3;
  for (const [candidate, text] of bareVocabulary) {
    if (candidate === bare || candidate.length < 3) continue;
    const d = distance(bare, candidate, 2);
    if (d < bestDistance || (d === bestDistance && best && candidate < best[0])) { bestDistance = d; best = [candidate, text]; }
  }
  const found = best ? best[1] : null;
  nearCache.set(bare, found);
  return found;
}

const pct = (values, p) => { const s = [...values].sort((a, b) => a - b); return s.length ? Number(s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2)) : null; };

/** The reader's own aligner, stop-and-wait, over the transcripts the engine produced. */
function readerCredit(events, startKey) {
  const window = new RecitationReferenceWindow(reference, startKey);
  const aligner = new QuranTranscriptAligner([], { knownWords, stablePartialUpdates: 2 });
  let holds = 0, lastIssue = null, snapshot = aligner.getSnapshot();
  const heldAt = [];
  for (const event of events) {
    aligner.addReferenceWords(window.take(aligner.getSnapshot().nextWordKey));
    snapshot = aligner.update({ utteranceId: event.utteranceId, text: event.text, isFinal: event.isFinal });
    if (event.wrongAt !== undefined && snapshot.nextWordKey && !snapshot.issue && referenceOrdinal(snapshot.nextWordKey) === event.wrongAt) snapshot = aligner.reportWrongWord(snapshot.nextWordKey, event.text);
    if (!event.isFinal) continue;
    const issue = snapshot.issue ? `${snapshot.issue.kind}@${snapshot.issue.wordKey}` : null;
    if (issue && issue !== lastIssue) { holds += 1; heldAt.push(issue); }
    lastIssue = issue;
  }
  return { confirmed: aligner.getSnapshot().confirmedWordKeys.length, holds, heldAt };
}

/**
 * @param {{ wav: string, startKey: string, truth?: { key: string, end: number }[], name?: string }} clip
 */
async function run(clip) {
  const startOrdinal = referenceOrdinal(clip.startKey);
  const expected = [];
  const changed = new Map();       // index in the expected list -> what was done
  for (let i = 0, source = startOrdinal; expected.length < 400 && source < reference.length; i += 1, source += 1) {
    const position = expected.length;
    // A near miss: another Quran word one or two letters away (a wrong ending, a swapped letter), the kind of mistake people really make.
    if (corrupt === 'near' && i % 9 === 5) { const alt = nearWord(reference[source]); if (alt) { expected.push(alt); changed.set(position, 'swap'); continue; } }
    if (corrupt === 'swap' && i % 9 === 5) { expected.push(reference[(source + 211) % reference.length]); changed.set(position, 'swap'); continue; }
    if (corrupt === 'drop' && i % 9 === 5) { changed.set(position, 'drop-before'); continue; }
    // A whole run of words the reciter never says (a skipped verse).
    if (corrupt === 'verse' && i === 20) { for (let k = 0; k < Number(arg('skipwords', '10')); k += 1) { changed.set(expected.length, 'extra'); expected.push(reference[(source + 300 + k) % reference.length]); } }
    if (corrupt === 'extra' && i % 9 === 5) { expected.push(reference[(source + 211) % reference.length]); changed.set(position, 'extra'); }
    expected.push(reference[source]);
  }
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, expected.map(followForms));
  follower.setPosition(-1);
  const session = new FollowSession(follower, args.includes('--worst') ? { worstThreshold: arg('worst', '-8') === 'off' ? null : Number(arg('worst', '-8')) } : {});
  const events = [];          // diagnostic-style transcript events
  const judged = new Map();   // index -> flagged in its final transcript
  const deliver = (results, at) => {
    for (const result of results) {
      events.push({ t: Math.round(at * 1000), kind: 'result', text: result.text, isFinal: result.isFinal, wrongAt: result.wrongAt === undefined ? undefined : startOrdinal + result.wrongAt, utteranceId: `follow:${result.utteranceId}` });
      for (const word of result.words ?? []) { judged.set(word.ordinal, word.flagged); if (args.includes('--judged')) console.log(`JUDGED ${word.ordinal} ${changed.get(word.ordinal) ?? 'clean'} fit ${word.fit} sure ${word.sure} worst ${word.worst} len ${normalizeArabic(expected[word.ordinal]).length} ${word.flagged ? 'FLAG' : ''} | ${normalizeArabic(expected[word.ordinal])} | ${word.heard}`); }
    }
  };
  const audio = readWav(clip.wav);
  const seconds = audio.length / SAMPLE_RATE;
  const reached = []; const encodeMs = [];
  for (let now = HOP; ; now += HOP) {
    const end = Math.min(now, seconds); const start = Math.max(0, end - WINDOW);
    const samples = audio.slice(Math.round(start * SAMPLE_RATE), Math.round(end * SAMPLE_RATE));
    let peak = 0; for (const v of samples) { const a = Math.abs(v); if (a > peak) peak = a; }
    const gain = peak > 0 ? Math.min(32, 0.5 / peak) : 1;
    for (let i = 0; i < samples.length; i += 1) samples[i] *= gain;
    const began = performance.now();
    let fed = samples;
    if (PAD > 0) { fed = new Float32Array(samples.length + Math.round(PAD * SAMPLE_RATE)); fed.set(samples); for (let i = samples.length; i < fed.length; i += 1) fed[i] = (Math.random() * 2 - 1) * PAD_NOISE; }
    fed = fed.subarray(leadingQuiet(fed.subarray(0, samples.length)));   // as the engine does
    const { lp, frames } = await cached(`${clip.name ?? clip.wav.split(/[\\/]/).pop()}-${WINDOW}-${HOP}-${PAD}-${PAD_NOISE}-${end.toFixed(2)}`, () => logProbs(fed));
    encodeMs.push(performance.now() - began);
    const step = session.update(lp, frames, end + PAD);
    deliver(step.results, end);
    for (const item of step.update?.reached ?? []) {
      reached.push({ shown: Number(end.toFixed(2)), ordinal: item.ordinal, time: Number(item.time.toFixed(2)), fit: Number(item.fit.toFixed(3)), heard: item.heard, back: step.update.wentBack, change: changed.get(item.ordinal) ?? null });
      if (verbose) console.log(`${end.toFixed(2).padStart(6)} word ${String(item.ordinal).padStart(3)} ${step.update.wentBack ? 'BACK' : '    '} fit ${item.fit.toFixed(2).padStart(6)} lag ${(end - item.time).toFixed(2)} ${changed.get(item.ordinal) ?? ''} | ${normalizeArabic(expected[item.ordinal])} | heard ${item.heard.join(' ')}`);
    }
    if (end >= seconds) { deliver(session.finish(), end); break; }
  }
  const forward = reached.filter((item) => !item.back);
  const firstShown = new Map();
  for (const item of forward) if (!firstShown.has(item.ordinal)) firstShown.set(item.ordinal, item.shown);
  const clean = [...judged].filter(([index]) => !changed.has(index));
  const bad = [...judged].filter(([index]) => changed.get(index) === 'swap' || changed.get(index) === 'extra');
  const summary = {
    name: clip.name ?? clip.wav.split(/[\\/]/).pop(), start: clip.startKey, corrupt, audioSeconds: Number(seconds.toFixed(1)),
    wordsReached: firstShown.size, furthest: follower.position, wentBack: reached.filter((item) => item.back).length,
    lagP50: pct(forward.map((item) => item.shown - item.time), 0.5), lagP90: pct(forward.map((item) => item.shown - item.time), 0.9),
    encodeMedianMs: Math.round(pct(encodeMs, 0.5)),
    correctWords: clean.length, falseFlags: clean.filter(([, flagged]) => flagged).length,
    changedWords: bad.length, mistakesCaught: bad.filter(([, flagged]) => flagged).length,
  };
  if (clip.truth) {
    // Against the reciter's published word timings: every word of the passage
    // should be reached, close to when it was actually finished.
    const truth = clip.truth.map((word) => ({ index: referenceOrdinal(word.key) - startOrdinal, end: word.end })).filter((word) => word.index >= 0);
    const total = Math.max(...truth.map((word) => word.index)) + 1;
    const delays = truth.filter((word) => firstShown.has(word.index)).map((word) => firstShown.get(word.index) - word.end);
    Object.assign(summary, {
      passageWords: total, reachedInPassage: [...firstShown.keys()].filter((index) => index < total).length,
      flaggedInPassage: [...judged].filter(([index, flagged]) => index < total && flagged).length,
      delayP50: pct(delays, 0.5), delayP90: pct(delays, 0.9), delayMax: pct(delays, 0.999),
      wordsPerSecond: Number((total / (Math.max(...truth.map((word) => word.end)) || 1)).toFixed(2)),
    });
  }
  if (corrupt === 'none') Object.assign(summary, { reader: readerCredit(events, clip.startKey) });
  return { summary, reached, events };
}

if (arg('manifest')) {
  const manifestPath = arg('manifest');
  const dir = dirname(manifestPath);
  const filter = arg('filter');
  const clips = JSON.parse(readFileSync(manifestPath, 'utf8')).filter((clip) => !filter || clip.name.includes(filter));
  const results = [];
  for (const clip of clips) {
    const { summary } = await run({ wav: join(dir, `${clip.name}.wav`), startKey: clip.start, truth: clip.words, name: clip.name });
    Object.assign(summary, { reciter: clip.reciter, speed: clip.speed });
    results.push(summary);
    console.log(JSON.stringify(summary));
    if (arg('output')) writeFileSync(arg('output'), JSON.stringify(results, null, 1));
  }
} else {
  const result = await run({ wav: arg('wav'), startKey: arg('start', '1:1:1') });
  console.log(JSON.stringify(result.summary));
  if (arg('output')) writeFileSync(arg('output'), JSON.stringify(result, null, 1));
}
