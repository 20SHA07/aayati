// A reciter who leaves the passage for somewhere else in the Quran: the first
// seconds of one evaluation clip, then seconds of another from a different
// surah, fed to the worker's follow engine at real-time pace with the place
// known (as in a session). Reports whether the engine posted a "jump" and
// where it says the audio belongs.
//
//   node --experimental-strip-types apps/web/scripts/follow-jump-test.mjs \
//     --manifest packages/voice-pack/build/follow-eval/manifest.json \
//     --first alafasy-001-001:13 --then alafasy-036-001:22
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { orthographicForms } from '../../../packages/recitation-core/src/recitation-alignment.ts';
import { referenceOrdinal } from '../../../packages/recitation-core/src/recitation-reference.ts';
import { createFollowEngine } from '../public/offline-recitation/follow/follow-engine.mjs';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-web/wasm');
ort.env.wasm.numThreads = 1;
const root = new URL('../../../', import.meta.url);
const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const manifestPath = arg('manifest');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const SR = 16000;
function load(spec) {
  const [name, seconds] = spec.split(':');
  const clip = manifest.find((item) => item.name === name);
  const b = readFileSync(join(dirname(manifestPath), `${name}.wav`)); const data = b.indexOf('data', 12) + 8;
  const pcm = new Int16Array(b.buffer, b.byteOffset + data, (b.length - data) >> 1);
  return { clip, audio: Float32Array.from(pcm.subarray(0, Math.round(Number(seconds) * SR)), (v) => v / 32768) };
}
const first = load(arg('first')), then = load(arg('then'));
const audio = new Float32Array(first.audio.length + then.audio.length); audio.set(first.audio); audio.set(then.audio, first.audio.length);
const switchAt = first.audio.length / SR;

const reference = JSON.parse(readFileSync(new URL('packages/quran-data/assets/quran-reference-v1.json', root), 'utf8')).words;
const SEATED = /ـ[ً-ٕٓ-ٟ]*ٔ/g;
const followForms = (text) => { const forms = new Set(orthographicForms(text)); if (/ـ[ً-ٕٓ-ٟ]*ٔ/.test(text)) for (const form of orthographicForms(text.replace(SEATED, 'ئ'))) forms.add(form); if (text.includes('ً')) for (const form of [...forms]) if (form.length > 2 && form.endsWith('ا')) forms.add(form.slice(0, -1)); return [...forms]; };
const start = referenceOrdinal(first.clip.start);
const base = Math.max(0, start - 5);
const forms = reference.slice(base, start + 600).map(followForms);
const target = referenceOrdinal(then.clip.start);

let heard = 0;
const jumps = [];
const engine = await createFollowEngine({
  ort,
  encoder: readFileSync(new URL('packages/voice-pack/offline-recitation/models/encoder.onnx', root)),
  tokensText: readFileSync(new URL('packages/voice-pack/offline-recitation/models/tokens.txt', root), 'utf8'),
  head: new Float32Array(readFileSync(new URL('packages/voice-pack/offline-recitation/follow/ctc-head.bin', root)).buffer.slice(0)),
  post: (message) => { if (message.type === 'jump') jumps.push({ at: Number(heard.toFixed(1)), here: message.here, start: message.start, completed: message.completed }); },
  diag: (event, data) => { if (args.includes('--verbose') && event === 'follow-update') console.log(heard.toFixed(1), 'pos', data.position, 'voiced', data.voiced, 'reached', data.reached.map((r) => `${r.ordinal}:${r.fit}`).join(',')); if (event === 'follow-relocated' || event === 'follow-relocate-try') console.log(heard.toFixed(1), event, JSON.stringify(data)); },
  loadReference: async () => reference,
});
await new Promise((resolve) => setTimeout(resolve, 4000));       // let the start index build
engine.begin('jump-test');
engine.expect({ base, next: start, forms });
const t0 = performance.now();
for (let i = 0; i < audio.length; i += 1600) {
  engine.accept(audio.slice(i, i + 1600));
  heard = (i + 1600) / SR;
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, t0 + heard * 1000 - performance.now())));
}
await engine.finish();
console.log(JSON.stringify({ switchedAtSeconds: Number(switchAt.toFixed(1)), expectedTarget: target, jumps, noticed: jumps.some((jump) => Math.abs(jump.start - target) <= 12), secondsAfterSwitch: jumps.length ? Number((jumps[0].at - switchAt).toFixed(1)) : null }));
