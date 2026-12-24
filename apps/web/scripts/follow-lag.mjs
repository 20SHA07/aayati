// How long after a word is said does it appear? Runs the worker's own follow
// engine and the reader's own letter animation over a recording on a simulated
// clock: while the model "runs", the audio that would have arrived meanwhile is
// fed in, so a change of schedule shows its real effect whatever this computer
// is doing at the time.
//
//   node --experimental-strip-types apps/web/scripts/follow-lag.mjs \
//     --wav <16 kHz mono.wav> --start 18:1:1 [--from 0] [--seconds 40]
//     [--slow 1] [--swap 9] [--set fullShare=0.35,leadWindowSeconds=2.5] [--truth times.json] [--output out.json] [--verbose]
//
// --slow multiplies the model's cost (1 = a 12-thread laptop: 200 ms for a quick
// look, 355 ms for a full update). --truth: word start times to measure from,
// so runs can be compared; written by a run when the file does not exist yet.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { referenceOrdinal } from '../../../packages/recitation-core/src/recitation-reference.ts';
import { LetterReveal, WordGlide, letterEdge } from '../app/letter-reveal.ts';
import { shortenEncoder } from '../public/offline-recitation/follow/short-encoder.mjs';
import { createVocabulary, frameScores, greedyWords } from '../public/offline-recitation/follow/ctc-align.mjs';
import { Follower, FollowSession, parseTokens } from '../public/offline-recitation/follow/follow-tracker.mjs';
import { buildHeadModel } from '../public/offline-recitation/follow/head-model.mjs';
import { quranWordForms } from '../public/offline-recitation/follow/start-finder.mjs';
import { createFollowEngine, FOLLOW_TUNING } from '../public/offline-recitation/follow/follow-engine.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const pack = join(root, 'packages/voice-pack/offline-recitation');
const RATE = 16000, CHUNK = Number(arg('chunk', '1600')), slow = Number(arg('slow', '1'));
const tuning = { ...FOLLOW_TUNING };
for (const pair of (arg('set', '') || '').split(',').filter(Boolean)) { const [key, value] = pair.split('='); if (!(key in tuning)) throw new Error(`no setting ${key}`); tuning[key] = Number(value); }

const wav = readFileSync(arg('wav')); const data = wav.indexOf('data', 12) + 8;
if (wav.readUInt32LE(24) !== RATE || wav.readUInt16LE(22) !== 1) throw new Error('expected 16 kHz mono');
const from = Math.round(Number(arg('from', '0')) * RATE);
const pcm = Float32Array.from(new Int16Array(wav.buffer.slice(wav.byteOffset + data, wav.byteOffset + data + ((wav.length - data) >> 1) * 2)), (v) => v / 32768)
  .subarray(from, from + Math.round(Number(arg('seconds', '40')) * RATE));

const ort = createRequire(import.meta.url)('onnxruntime-web/wasm');
ort.env.wasm.numThreads = Number(arg('threads', '6'));
const bytes = new Uint8Array(readFileSync(join(pack, 'models/encoder.onnx'))); shortenEncoder(bytes);
const tokensText = readFileSync(join(pack, 'models/tokens.txt'), 'utf8');
const head = new Float32Array(readFileSync(join(pack, 'follow/ctc-head.bin')).buffer.slice(0));
const { skeletons, wordStart } = parseTokens(tokensText); const vocabulary = createVocabulary(skeletons);
const V = skeletons.length;
const encoder = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
const headSession = await ort.InferenceSession.create(buildHeadModel(head, V, (head.length - V) / V), { executionProviders: ['wasm'] });

if (args.includes('--verbose')) {
  const judge = FollowSession.prototype.emit;
  FollowSession.prototype.emit = function (out, words, isFinal) {
    if (isFinal) for (const word of words) if (word.fit < -0.3) console.log(`   judged ${word.ordinal} expected ${this.canonical(word.ordinal)} heard [${word.heard.join('+')}] fit ${word.fit.toFixed(2)} sure ${(word.sure ?? 0).toFixed(2)} worst ${(word.worstBest ?? 0).toFixed(1)} -> ${this.mistaken(word) ? 'WRONG' : 'accepted'}`);
    return judge.call(this, out, words, isFinal);
  };
  const update = Follower.prototype.update;
  Follower.prototype.update = function (...given) {
    const before = this.position; const out = update.apply(this, given);
    const next = [1, 2, 3].map((step) => out.evidence?.(before + step)).filter(Boolean).map((item) => `${item.ordinal}@${item.time.toFixed(1)} fit ${item.fit.toFixed(2)} [${item.heard.join('+')}]`);
    console.log(`   place ${before} -> ${this.position} voiced ${out.voiced} heardUntil ${this.heardUntil?.toFixed(1)} leap ${this.leapVotes}/${this.leapTarget} unsure ${this.unsure} | ${next.join(' | ')}`);
    return out;
  };
}
// The simulated clock (seconds). Audio reaches the engine in 0.1 s pieces.
let clock = 0, fed = 0, engine;
performance.now = () => clock * 1000;
const letterMessages = [], results = [], runs = { look: 0, update: 0 };
const advance = (to) => {
  while ((fed + CHUNK) / RATE <= to && fed + CHUNK <= pcm.length) { clock = (fed + CHUNK) / RATE; const piece = pcm.slice(fed, fed + CHUNK); fed += CHUNK; engine.accept(piece); }
  clock = Math.max(clock, to);
};
const nativeModel = async (features) => {
  const frames = features.length / 80;
  const out = await encoder.run({ audio_signal: new ort.Tensor('float32', features, [1, 80, frames]), length: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]) });
  const lp = (await headSession.run({ encoded: out.outputs })).logProbs.data;
  if (args.includes('--verbose')) { const n = lp.length / V; const scores = frameScores(vocabulary, lp, n); console.log(`${clock.toFixed(1)}s ${(frames / 100).toFixed(1)}s window: ${greedyWords(vocabulary, scores, skeletons, wordStart, 0, n - 1).join(' ')}`); }
  advance(clock + slow * (0.019 + 0.0517 * frames / 100));
  return lp;
};
engine = await createFollowEngine({
  ort, tokensText, nativeModel, tuning,
  post: (message) => { if (message.type === 'letters') { letterMessages.push({ at: clock, ...message }); if (args.includes('--verbose')) console.log(`   ${clock.toFixed(2)} letters ${message.words.map((word) => `${word.ordinal}${word.done ? '*' : ''}`).join(' ')}`); } if (message.type === 'result') results.push({ at: clock, ...message }); if (message.type === 'error') throw new Error(message.message); },
  diag: (event) => { if (event === 'follow-look') runs.look += 1; if (event === 'follow-update') runs.update += 1; },
});
const reference = JSON.parse(readFileSync(join(root, 'packages/quran-data/assets/quran-reference-v1.json'), 'utf8')).words;
const next = referenceOrdinal(arg('start', '1:1:1'));
const base = Math.max(0, next - 40);
engine.begin('lag');
// --swap N expects another word in every Nth place: the same as the reciter saying a wrong one there.
const swap = Number(arg('swap', '0'));
const swapped = (ordinal) => swap > 0 && ordinal > next && (ordinal - next) % swap === 0;
const other = (ordinal) => reference[(ordinal * 7919) % reference.length];
engine.expect({ base, forms: reference.slice(base, next + 440).map((word, i) => quranWordForms(swapped(base + i) ? other(base + i) : word)), next });
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));
while (fed + CHUNK <= pcm.length) {
  const before = fed;
  await breathe(); await breathe();
  if (fed === before && !engine.busy()) advance((fed + CHUNK) / RATE);
}
while (engine.busy()) await breathe();
await engine.finish();

// What the screen does with it, 60 frames a second.
const reveal = new LetterReveal(), glide = new WordGlide(), seen = new Map(), whole = new Map();
let at = 0;
for (let time = 0; time < pcm.length / RATE + 3; time += 1 / 60) {
  while (at < letterMessages.length && letterMessages[at].at <= time) reveal.accept(letterMessages[at++]);
  for (const { ordinal, fraction } of reveal.advance(1 / 60).changes) glide.aim(String(ordinal), ordinal, letterEdge(reference[ordinal], fraction));
  for (const { key, shown } of glide.step(1 / 60).changes) { if (shown > 0.15 && !seen.has(+key)) seen.set(+key, time); if (shown > 0.9 && !whole.has(+key)) whole.set(+key, time); }
}
const spoken = new Map();
for (const message of letterMessages) for (const word of message.words) spoken.set(word.ordinal, [word.marks[0][0], word.marks.at(-1)[0]]);
const truthPath = arg('truth');
if (truthPath && !existsSync(truthPath)) writeFileSync(truthPath, JSON.stringify([...spoken]));
const truth = truthPath ? new Map(JSON.parse(readFileSync(truthPath, 'utf8'))) : spoken;
const pick = (values, share) => { const sorted = values.toSorted((a, b) => a - b); return sorted.length ? Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))].toFixed(2)) : null; };
const starts = [...truth].filter(([ordinal]) => seen.has(ordinal)).map(([ordinal, [start]]) => seen.get(ordinal) - start);
const ends = [...truth].filter(([ordinal]) => whole.has(ordinal)).map(([ordinal, [, end]]) => whole.get(ordinal) - end);
const spelled = (text) => text.split(' ').filter(Boolean).length;
const finals = results.filter((item) => item.isFinal);
// A swapped word the engine credits anyway was missed; anything else in its place was noticed.
const swaps = [];
if (swap) for (const [ordinal, [, end]] of truth) {
  if (!swapped(ordinal)) continue;
  const wrong = quranWordForms(other(ordinal))[0];
  const near = finals.filter((item) => item.at > end - 0.5 && item.at < end + 10);
  const credited = near.find((item) => item.text.split(' ').includes(wrong));
  const told = near.find((item) => item.wrongAt === ordinal || item.text.split(' ').some((word) => quranWordForms(reference[ordinal]).includes(word)));
  swaps.push({ ordinal, said: quranWordForms(reference[ordinal])[0], expected: wrong, missed: !!credited, told: told ? Number((told.at - end).toFixed(1)) : null, finals: near.slice(0, 3).map((item) => item.text) });
}
const report = {
...(swap ? { swapped: swaps.length, missed: swaps.filter((item) => item.missed).length, told: swaps.filter((item) => item.told !== null).length, toldMedian: pick(swaps.filter((item) => item.told !== null).map((item) => item.told), 0.5) } : {}),
  set: arg('set', ''), slow, looks: runs.look, updates: runs.update, words: truth.size, shown: starts.length,
  startMedian: pick(starts, 0.5), startP90: pick(starts, 0.9), startWorst: pick(starts, 1),
  wholeMedian: pick(ends, 0.5), wholeP90: pick(ends, 0.9),
  tooEarly: starts.filter((value) => value < -0.15).length, extra: [...seen.keys()].filter((ordinal) => !truth.has(ordinal)).length,
  creditedWords: finals.reduce((sum, item) => sum + spelled(item.text), 0), flagged: finals.filter((item) => item.wrongAt !== undefined).length,
};
console.log(JSON.stringify(report));
if (arg('output')) writeFileSync(arg('output'), JSON.stringify({ report, swaps, letterMessages, results }, null, 1));
process.exit(0);
