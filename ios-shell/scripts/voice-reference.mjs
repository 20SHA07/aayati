// Writes one window of the sample recitation and what the browser runtime makes
// of it, for check-voice-model.mm to compare the native runner against.
//   node ios-shell/scripts/voice-reference.mjs <folder>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encoderInput } from '../../apps/web/public/offline-recitation/follow/features.mjs';

const folder = process.argv[2];
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'www-app');
const ort = createRequire(import.meta.url)('onnxruntime-web/wasm');
const wav = readFileSync(join(root, 'offline-recitation/sample.wav'));
const start = wav.indexOf('data', 12) + 8;
const samples = Float32Array.from({ length: 16000 * 3.5 }, (_, i) => wav.readInt16LE(start + 2 * i) / 32768);
const { data, frames } = encoderInput(samples);
const encoder = new Uint8Array(readFileSync(join(root, 'offline-recitation/models/encoder.onnx')));
for (const [at, value] of JSON.parse(readFileSync(join(root, 'native-voice/native-voice.json'), 'utf8')).encoderEdits) encoder[at] = value;
const head = readFileSync(join(root, 'native-voice/head.onnx'));
mkdirSync(folder, { recursive: true });
ort.env.wasm.numThreads = Number(process.argv[3] ?? 2);
const session = await ort.InferenceSession.create(encoder, { executionProviders: ['wasm'] });
const last = await ort.InferenceSession.create(new Uint8Array(head), { executionProviders: ['wasm'] });
let scores; const times = [];
for (let i = 0; i < 6; i += 1) {
  const began = performance.now();
  const { outputs } = await session.run({ audio_signal: new ort.Tensor('float32', data, [1, 80, frames]), length: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]) });
  scores = (await last.run({ encoded: outputs })).logProbs.data;
  times.push(performance.now() - began);
}
const bytes = (values) => Buffer.from(values.buffer, values.byteOffset, values.byteLength);
writeFileSync(join(folder, 'features.f32'), bytes(data));
writeFileSync(join(folder, 'scores.f32'), bytes(scores));
console.log(`browser runtime, ${ort.env.wasm.numThreads} threads: ${Math.round(times.slice(1).sort((a, b) => a - b)[2])} ms for 3.5 s of audio`);
process.exit(0);
