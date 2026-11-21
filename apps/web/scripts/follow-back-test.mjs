// A reciter who goes back: recites up to word `at`, then repeats from `back`
// words earlier and carries on for `tail` more words (all cut from one real
// recording using its published word timings). Runs the worker's follow engine
// at real-time pace with the reader's own aligner driving its place, and
// reports whether the reader stayed sane: no stuck hold, no false mistakes, the
// place ends where the recitation ends, and what the engine offered.
//
//   node --experimental-strip-types apps/web/scripts/follow-back-test.mjs //     --manifest packages/voice-pack/build/follow-eval/manifest.json --clip sudais-002-255 --at 20 --back 4 [--tail 6]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { QuranTranscriptAligner, orthographicForms } from '../../../packages/recitation-core/src/recitation-alignment.ts';
import { RecitationReferenceWindow, referenceOrdinal } from '../../../packages/recitation-core/src/recitation-reference.ts';
import { createFollowEngine } from '../public/offline-recitation/follow/follow-engine.mjs';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-web/wasm');
ort.env.wasm.numThreads = 1;
const root = new URL('../../../', import.meta.url);
const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const manifestPath = arg('manifest');
const clip = JSON.parse(readFileSync(manifestPath, 'utf8')).find((item) => item.name === arg('clip'));
const at = Number(arg('at', '12')), back = Number(arg('back', '4')), tail = Number(arg('tail', '6'));
const b = readFileSync(join(dirname(manifestPath), `${clip.name}.wav`)); const data = b.indexOf('data', 12) + 8;
const pcm = new Int16Array(b.buffer, b.byteOffset + data, (b.length - data) >> 1);
const full = Float32Array.from(pcm, (v) => v / 32768);
const SR = 16000;
const firstEnd = Math.round(clip.words[at].end * SR);                       // up to and including word `at`
const againFrom = Math.round(clip.words[at - back].end * SR);               // repeat from word at-back+1
const againTo = Math.round(clip.words[Math.min(clip.words.length - 1, at + tail)].end * SR);
const audio = new Float32Array(firstEnd + (againTo - againFrom)); audio.set(full.subarray(0, firstEnd)); audio.set(full.subarray(againFrom, againTo), firstEnd);
const endOrdinal = referenceOrdinal(clip.words[Math.min(clip.words.length - 1, at + tail)].key);

const reference = JSON.parse(readFileSync(new URL('packages/quran-data/assets/quran-reference-v1.json', root), 'utf8')).words;
const knownWords = new Set(reference.flatMap((word) => [...orthographicForms(word)]));
const SEATED = /ـ[ً-ٕٓ-ٟ]*ٔ/g;
const followForms = (text) => { const forms = new Set(orthographicForms(text)); if (/ـ[ً-ٕٓ-ٟ]*ٔ/.test(text)) for (const form of orthographicForms(text.replace(SEATED, 'ئ'))) forms.add(form); if (text.includes('ً')) for (const form of [...forms]) if (form.length > 2 && form.endsWith('ا')) forms.add(form.slice(0, -1)); return [...forms]; };

const start = referenceOrdinal(clip.start);
const base = Math.max(0, start - 5);
const forms = reference.slice(base, start + 600).map(followForms);
const window = new RecitationReferenceWindow(reference, clip.start);
const aligner = new QuranTranscriptAligner([], { knownWords, stablePartialUpdates: 2 });
let heard = 0, engine;
const events = [];
const sync = () => {
  const next = aligner.getSnapshot().nextWordKey;
  if (next) engine.expect({ base, next: referenceOrdinal(next), forms });
};
engine = await createFollowEngine({
  ort,
  encoder: readFileSync(new URL('packages/voice-pack/offline-recitation/models/encoder.onnx', root)),
  tokensText: readFileSync(new URL('packages/voice-pack/offline-recitation/models/tokens.txt', root), 'utf8'),
  head: new Float32Array(readFileSync(new URL('packages/voice-pack/offline-recitation/follow/ctc-head.bin', root)).buffer.slice(0)),
  post: (message) => {
    if (message.type !== 'result') return;
    aligner.addReferenceWords(window.take(aligner.getSnapshot().nextWordKey));
    const snapshot = aligner.update({ utteranceId: `f:${message.utteranceId}`, text: message.text, isFinal: message.isFinal });
    const issue = snapshot.issue ? `${snapshot.issue.kind}@${snapshot.issue.wordKey}` : null;
    events.push({ at: Number(heard.toFixed(1)), final: message.isFinal, words: message.text.split(' ').length, next: snapshot.nextWordKey, issue });
    sync();
  },
  diag: (event, payload) => { if (event === 'follow-relocated') events.push({ at: Number(heard.toFixed(1)), relocated: payload }); if (event === 'follow-update' && payload.wentBack) events.push({ at: Number(heard.toFixed(1)), wentBack: true }); },
  loadReference: async () => reference,
});
await new Promise((resolve) => setTimeout(resolve, 3500));   // the start finder's index
engine.begin('back'); engine.expect({ base, next: start, forms });
const t0 = performance.now();
for (let i = 0; i < audio.length; i += 1600) {
  engine.accept(audio.slice(i, i + 1600));
  heard = (i + 1600) / SR;
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, t0 + heard * 1000 - performance.now())));
}
await engine.finish();
if (args.includes('--events')) for (const event of events) console.log(JSON.stringify(event));
const finalSnapshot = aligner.getSnapshot();
const relocated = events.filter((event) => event.relocated);
const nextOrdinal = finalSnapshot.nextWordKey ? referenceOrdinal(finalSnapshot.nextWordKey) : null;
console.log(JSON.stringify({
  clip: clip.name, wentBackWords: back, atWord: at, sayingAgainFrom: clip.words[at - back + 1].key,
  engineWentBack: events.filter((event) => event.wentBack).length, offeredJump: relocated.map((event) => ({ at: event.at, start: event.relocated.start })),
  issuesSeen: [...new Set(events.map((event) => event.issue).filter(Boolean))],
  finalIssue: finalSnapshot.issue ? `${finalSnapshot.issue.kind}@${finalSnapshot.issue.wordKey}` : null,
  nextAtEnd: finalSnapshot.nextWordKey, expectedNext: endOrdinal + 1, nextOrdinal,
  placeOk: nextOrdinal !== null && Math.abs(nextOrdinal - (endOrdinal + 1)) <= 2,
}));
