// How the follow engine's per-word letter progress ("letters" messages) tracks
// a recitation whose word timings are known. Feeds a clip to the worker's
// engine at real-time pace with the place known, and reports for each word how
// many progress messages it got, where its first/last fraction landed, and how
// far behind the voice the first letters appeared.
//
//   node --experimental-strip-types apps/web/scripts/follow-letters-test.mjs \
//     --manifest packages/voice-pack/build/follow-eval/manifest.json --clip alafasy-001-001 [--seconds 25] [--verbose]
//
// --simulate <cache dir>: a virtual clock instead of real time. Each model run
// is charged what it takes on the test laptop (--cost "fixed,per second" in ms),
// and its output is kept, so results repeat exactly, clips can run side by side
// and a change to the display logic is tried in seconds.
// --start <chapter:verse:word>: expect another place than the one recited: anything shown is wrong.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { orthographicForms } from '../../../packages/recitation-core/src/recitation-alignment.ts';
import { referenceOrdinal } from '../../../packages/recitation-core/src/recitation-reference.ts';
import { LetterReveal, WordGlide, letterEdge } from '../app/letter-reveal.ts';
import { createFollowEngine } from '../public/offline-recitation/follow/follow-engine.mjs';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-web/wasm');
ort.env.wasm.numThreads = Number(process.env.THREADS ?? 4);
const root = new URL('../../../', import.meta.url);
const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const manifestPath = arg('manifest');
const clip = JSON.parse(readFileSync(manifestPath, 'utf8')).find((item) => item.name === arg('clip'));
if (!clip) { console.error('clip not found'); process.exit(1); }
const limit = Number(arg('seconds', '25'));
const GLIDE = Number(arg('glide', '0.12'));   // reader.tsx eases toward the target with this time constant
const b = readFileSync(join(dirname(manifestPath), `${clip.name}.wav`)); const data = b.indexOf('data', 12) + 8;
const pcm = new Int16Array(b.buffer, b.byteOffset + data, (b.length - data) >> 1);
const audio = Float32Array.from(pcm, (v) => v / 32768);

const simulate = arg('simulate');
const pendingRuns = [];              // model runs under way on the virtual clock
let computing = 0, clock = 0;
const realNow = performance.now.bind(performance), timeOrigin = performance.timeOrigin;   // the model runtime waits on the real clock, the engine reads the virtual one
if (simulate) { mkdirSync(simulate, { recursive: true }); ort.env.wasm.numThreads = 1; globalThis.setTimeout = (run) => setImmediate(run); }
const [fixedCost, secondCost] = arg('cost', '40,26').split(',').map(Number);
const runtime = !simulate ? ort : { Tensor: ort.Tensor, InferenceSession: { create: async (...input) => {
  let loaded = null;                 // the big model is only loaded when an output is not kept yet
  const session = { run: async (feeds) => (await (loaded ??= ort.InferenceSession.create(...input))).run(feeds) };
  return { run: async (feeds) => {
    if (!feeds.audio_signal) { computing += 1; try { return await session.run(feeds); } finally { computing -= 1; } }
    computing += 1;
    const path = join(simulate, createHash('sha1').update(new Uint8Array(feeds.audio_signal.data.buffer, feeds.audio_signal.data.byteOffset, feeds.audio_signal.data.byteLength)).digest('hex'));
    let output;
    if (existsSync(path)) { const saved = readFileSync(path); const values = new Float32Array(saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.length)); output = new ort.Tensor('float32', values, [1, 512, values.length / 512]); }
    else { const out = await session.run(feeds); output = out.outputs ?? Object.values(out)[0]; writeFileSync(path, new Uint8Array(output.data.buffer, output.data.byteOffset, output.data.byteLength)); }
    await new Promise((resolve) => { pendingRuns.push({ at: clock + fixedCost + secondCost * feeds.audio_signal.dims[2] / 100, resolve }); computing -= 1; });
    return { outputs: output };
  } };
} } };
/** Let the engine work until it waits for audio or for a model run. */
const settle = async () => { for (let quiet = 0; quiet < 4; quiet = computing ? 0 : quiet + 1) await new Promise((resolve) => setTimeout(resolve, 1)); };
async function until(time) {
  await settle();
  while (pendingRuns.length && pendingRuns[0].at <= time) { const next = pendingRuns.shift(); clock = Math.max(clock, next.at); next.resolve(); await settle(); }
  clock = Math.max(clock, time);
}

const reference = JSON.parse(readFileSync(new URL('packages/quran-data/assets/quran-reference-v1.json', root), 'utf8')).words;
const SEATED_HAMZA = /ـ[ً-ٕٓ-ٟ]*ٔ/g;
const followForms = (text) => { const forms = new Set(orthographicForms(text)); if (/ـ[ً-ٕٓ-ٟ]*ٔ/.test(text)) for (const form of orthographicForms(text.replace(SEATED_HAMZA, 'ئ'))) forms.add(form); if (text.includes('ً')) for (const form of [...forms]) if (form.length > 2 && form.endsWith('ا')) forms.add(form.slice(0, -1)); return [...forms]; };

const start = referenceOrdinal(arg('start', clip.start));
const base = Math.max(0, start - 5);
// --swap: every 9th expected word is replaced by another one, which is the same
// as the reciter saying a wrong word there. Its letters must not be shown.
const swapped = new Set();
const forms = reference.slice(base, start + 400).map((word, i) => {
  const ordinal = base + i;
  if (!args.includes('--swap') || ordinal < start || (ordinal - start) % 9 !== 5) return followForms(word);
  swapped.add(ordinal);
  return followForms(reference[(ordinal + 211) % reference.length]);
});
let heard = 0;                       // seconds of audio fed so far
let t0 = 0;                          // the voice's clock: real time since the first sample, also while the model is computing
const timeline = [];                 // [real seconds, message], replayed through the display afterwards at 60 frames a second
const messages = [];
const reveal = new LetterReveal();
const shownAt = new Map();           // ordinal -> { start, full } in audio seconds, as the screen would show it
const engine = await createFollowEngine({
  ort: runtime,
  encoder: readFileSync(new URL('packages/voice-pack/offline-recitation/models/encoder.onnx', root)),
  tokensText: readFileSync(new URL('packages/voice-pack/offline-recitation/models/tokens.txt', root), 'utf8'),
  head: new Float32Array(readFileSync(new URL('packages/voice-pack/offline-recitation/follow/ctc-head.bin', root)).buffer.slice(0)),
  post: (message) => { if (message.type === 'error') { console.error(message.message); process.exit(1); } const at = (performance.now() - t0) / 1000; if (message.type === 'letters') { timeline.push([at, message]); for (const word of message.words) messages.push({ at, ...word }); } },
  diag: (event, payload) => { if (event === 'follow-update' && args.includes('--raw')) console.log(`${payload.seconds.toFixed(1)}s pos ${payload.position} voiced ${payload.voiced} inside ${payload.inside ?? '-'} frac ${payload.insideFraction ?? '-'} fit ${payload.insideFit ?? '-'} reached ${payload.reached.map((r) => r.ordinal).join(',')}`); },
});
if (simulate) globalThis.performance = { timeOrigin, now: () => (computing ? realNow() : clock) };
engine.begin('letters');
engine.expect({ base, next: start, forms });
t0 = performance.now();
for (let i = 0; i < Math.min(audio.length, limit * 16000); i += 1600) {
  engine.accept(audio.slice(i, i + 1600));
  heard = (i + 1600) / 16000;
  // A browser hands over every waiting piece before the next timer: so does this.
  if (simulate) { await until(heard * 1000); continue; }
  const wait = t0 + heard * 1000 - performance.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}
{ const ended = engine.finish(); if (simulate) { let over = false; void ended.then(() => { over = true; }); while (!over) await until(clock + 100); } await ended; }
// What the screen shows: the letter scheduler plus the reader's own glide
// (WordGlide), at 60 frames a second, exactly as reader.tsx drives them.
const glide = new WordGlide();
const trace = new Map();             // ordinal -> [[time, shown share]] while it was changing
const END = Math.min(limit, audio.length / 16000) + 2;
for (let now = 0, next = 0; now < END; now += 1 / 60) {
  while (next < timeline.length && timeline[next][0] <= now) { reveal.accept(timeline[next][1]); next += 1; }
  for (const { ordinal, fraction } of reveal.advance(1 / 60).changes) glide.aim(String(ordinal), ordinal, letterEdge(reference[ordinal], fraction));
  for (const { key, shown } of glide.step(1 / 60).changes) {
    const ordinal = Number(key);
    const row = shownAt.get(ordinal) ?? { start: null, half: null, full: null };
    if (row.start === null && shown >= 0.1) row.start = now;
    if (row.half === null && shown >= 0.5) row.half = now;
    if (row.full === null && shown >= 0.97) row.full = now;
    shownAt.set(ordinal, row);
    const points = trace.get(ordinal) ?? []; points.push([now, shown]); trace.set(ordinal, points);
  }
}
// How the sweep looks: seconds from 10% to 90% of the word, and the longest
// stretch with no progress in between.
const sweeps = [], stalls = [], steps = [];
for (const points of trace.values()) {
  const from = points.find(([, v]) => v >= 0.1), to = points.find(([, v]) => v >= 0.9);
  if (!from || !to) continue;
  sweeps.push(to[0] - from[0]);
  const inside = points.filter(([t]) => t >= from[0] && t <= to[0]);
  let stall = 0;
  for (let i = 1; i < inside.length; i += 1) { stall = Math.max(stall, inside[i][0] - inside[i - 1][0]); steps.push(inside[i][1] - inside[i - 1][1]); }
  stalls.push(stall);
}

// Truth: word k is spoken between end(k-1) and end(k).
const spans = clip.words.map((word, k) => ({ ordinal: referenceOrdinal(word.key), from: k ? clip.words[k - 1].end : 0, to: word.end }));
const rows = [];
for (const span of spans) {
  if (span.to > limit - 3) break;
  const done = messages.filter((item) => item.ordinal === span.ordinal && item.done).at(-1);
  const early = messages.filter((item) => item.ordinal === span.ordinal && !item.done);
  const marks = done?.marks ?? [];
  const row = { ordinal: span.ordinal, from: span.from, to: span.to, marks: marks.length, steps: marks.map(([t, f]) => `${t.toFixed(2)}:${f.toFixed(2)}`).join(' '),
    startError: marks.length ? Number((marks[0][0] - span.from).toFixed(2)) : null, endError: marks.length ? Number((marks.at(-1)[0] - span.to).toFixed(2)) : null,
    arrivedLate: done && marks.length ? Number((done.at - marks.at(-1)[0]).toFixed(2)) : null, underWayReports: early.length,
    screenStartLag: shownAt.get(span.ordinal)?.start != null ? Number((shownAt.get(span.ordinal).start - span.from).toFixed(2)) : null, screenFullLag: shownAt.get(span.ordinal)?.full != null ? Number((shownAt.get(span.ordinal).full - span.to).toFixed(2)) : null };
  row.screenHalfLag = shownAt.get(span.ordinal)?.half != null ? Number((shownAt.get(span.ordinal).half - (span.from + span.to) / 2).toFixed(2)) : null;
  rows.push(row);
  if (args.includes('--verbose')) console.log(JSON.stringify(row));
}
const covered = rows.filter((row) => row.marks > 0);
const sorted = (values) => values.filter((v) => v != null).sort((x, y) => x - y);
const med = (values) => { const v = sorted(values); return v[v.length >> 1] ?? null; };
const p90 = (values) => { const v = sorted(values); return v[Math.floor(v.length * 0.9)] ?? null; };
console.log(JSON.stringify({
  clip: clip.name, seconds: limit, words: rows.length, withMarks: covered.length, marksPerWord: Number((covered.reduce((sum, row) => sum + row.marks, 0) / Math.max(1, covered.length)).toFixed(2)),
  endErrorMedian: med(covered.map((row) => row.endError)), endErrorP90: p90(covered.map((row) => Math.abs(row.endError))),
  arrivedLateMedian: med(covered.map((row) => row.arrivedLate)), arrivedLateP90: p90(covered.map((row) => row.arrivedLate)),
  screenStartLagMedian: med(rows.map((row) => row.screenStartLag)), screenStartLagP90: p90(rows.map((row) => row.screenStartLag)),
  screenFullLagMedian: med(rows.map((row) => row.screenFullLag)), screenFullLagP90: p90(rows.map((row) => row.screenFullLag)),
  screenHalfLagMedian: med(rows.map((row) => row.screenHalfLag)), shownBeforeSaid: rows.filter((row) => row.screenStartLag != null && row.screenStartLag < -0.1).length,
  ...(swapped.size ? { wrongWords: rows.filter((row) => swapped.has(row.ordinal)).length, wrongWordsShown: rows.filter((row) => swapped.has(row.ordinal) && row.screenStartLag != null).map((row) => row.ordinal) } : {}),
  wordsShown: [...shownAt.values()].filter((row) => row.start !== null).length,
  neverShown: rows.filter((row) => row.screenStartLag == null).length,
  sweepMedian: med(sweeps) === null ? null : Number(med(sweeps).toFixed(2)), poppedUnder0_1s: sweeps.filter((v) => v < 0.1).length, sweepWords: sweeps.length, longestPause: Number(Math.max(0, ...stalls).toFixed(2)), pausesOver0_3s: stalls.filter((v) => v > 0.3).length, biggestJump: Number(Math.max(0, ...steps).toFixed(2)),
}));
