// Drives the worker's follow engine (follow-engine.mjs) in Node at real-time
// pace with a recording and prints what it posts, with no reader attached:
// the rough reading, then the passage the start finder locks on.
//   node apps/web/scripts/follow-engine-smoke.mjs <file.wav> [seconds]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createFollowEngine } from '../public/offline-recitation/follow/follow-engine.mjs';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-web/wasm');
ort.env.wasm.numThreads = 1;
const root = new URL('../../../', import.meta.url);
const [wav, limit = '15'] = process.argv.slice(2);
const b = readFileSync(wav); const data = b.indexOf('data', 12) + 8;
const pcm = new Int16Array(b.buffer, b.byteOffset + data, (b.length - data) >> 1);
const audio = Float32Array.from(pcm, (v) => v / 32768);
const began = performance.now();
const at = () => ((performance.now() - began) / 1000).toFixed(2);
const engine = await createFollowEngine({
  ort,
  encoder: readFileSync(new URL('packages/voice-pack/offline-recitation/models/encoder.onnx', root)),
  tokensText: readFileSync(new URL('packages/voice-pack/offline-recitation/models/tokens.txt', root), 'utf8'),
  head: new Float32Array(readFileSync(new URL('packages/voice-pack/offline-recitation/follow/ctc-head.bin', root)).buffer.slice(0)),
  post: (message) => console.log(at(), message.type, message.isFinal ? 'FINAL' : '', message.utteranceId ?? '', message.text ?? message.message ?? ''),
  diag: (event, payload) => { if (event === 'follow-located' || event === 'follow-finder-ready') console.log(at(), 'diag', event, JSON.stringify(payload)); },
  loadReference: async () => JSON.parse(readFileSync(new URL('packages/quran-data/assets/quran-reference-v1.json', root), 'utf8')).words,
});
await new Promise((resolve) => setTimeout(resolve, 3500));   // let the start finder index build
engine.begin('smoke');
const t0 = performance.now();
for (let i = 0; i < Math.min(audio.length, Number(limit) * 16000); i += 1600) {
  engine.accept(audio.slice(i, i + 1600));
  const due = t0 + (i / 16000) * 1000;
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, due - performance.now())));
}
await engine.finish();
