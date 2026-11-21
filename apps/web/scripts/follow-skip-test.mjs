// A reciter who jumps ahead: cuts N words out of a real recording (using its
// published word timings), runs the worker's follow engine over the result at
// real-time pace with the reader's place driven by the reader's own aligner,
// and reports whether the jump was noticed and what the reader would show.
//
//   node --experimental-strip-types apps/web/scripts/follow-skip-test.mjs \
//     --manifest packages/voice-pack/build/follow-eval/manifest.json --clip sudais-002-255 --at 12 --cut 30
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
const at = Number(arg('at', '12')), cut = Number(arg('cut', '30'));       // skip words [at, at + cut)
const b = readFileSync(join(dirname(manifestPath), `${clip.name}.wav`)); const data = b.indexOf('data', 12) + 8;
const pcm = new Int16Array(b.buffer, b.byteOffset + data, (b.length - data) >> 1);
const full = Float32Array.from(pcm, (v) => v / 32768);
const SR = 16000;
const from = Math.round(clip.words[at - 1].end * SR), to = Math.round(clip.words[at + cut - 1].end * SR);
const audio = new Float32Array(from + full.length - to); audio.set(full.subarray(0, from)); audio.set(full.subarray(to), from);
const jumpTo = referenceOrdinal(clip.words[at + cut].key);                 // first word after the jump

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
  diag: (event, payload) => { if (event === 'follow-relocated') events.push({ at: Number(heard.toFixed(1)), relocated: payload }); },
  loadReference: async () => reference,
});
await new Promise((resolve) => setTimeout(resolve, 3500));   // the start finder's index
engine.begin('skip'); engine.expect({ base, next: start, forms });
const t0 = performance.now();
for (let i = 0; i < audio.length; i += 1600) {
  engine.accept(audio.slice(i, i + 1600));
  heard = (i + 1600) / SR;
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, t0 + heard * 1000 - performance.now())));
}
await engine.finish();
const finalSnapshot = aligner.getSnapshot();
const relocated = events.filter((event) => event.relocated);
console.log(JSON.stringify({
  clip: clip.name, skippedWords: cut, cutAtAudioSecond: Number((from / SR).toFixed(1)), jumpTo: `${clip.words[at + cut].key}`,
  relocated: relocated.map((event) => ({ at: event.at, ...event.relocated })),
  issuesSeen: [...new Set(events.map((event) => event.issue).filter(Boolean))],
  firstIssueAt: events.find((event) => event.issue)?.at ?? null,
  confirmedWords: finalSnapshot.confirmedWordKeys.length, finalIssue: finalSnapshot.issue ? `${finalSnapshot.issue.kind}@${finalSnapshot.issue.wordKey}` : null,
  jumpOrdinal: jumpTo,
}));
