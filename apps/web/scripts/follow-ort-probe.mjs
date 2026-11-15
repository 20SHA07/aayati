// Probe: run the pack encoder through onnxruntime-web (wasm) in Node on a
// pre-computed feature window and time it. Scratch-style benchmark.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ort = require('onnxruntime-web/wasm');
const [featPath, threads = '1'] = process.argv.slice(2);
ort.env.wasm.numThreads = Number(threads);
const model = readFileSync(new URL('../../../packages/voice-pack/offline-recitation/models/encoder.onnx', import.meta.url));
let t = performance.now();
const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
console.log('load ms', Math.round(performance.now() - t), session.inputNames, session.outputNames);
const feats = new Float32Array(readFileSync(featPath).buffer.slice(0));
const T = feats.length / 80;
for (let i = 0; i < 4; i += 1) {
  t = performance.now();
  const out = await session.run({ audio_signal: new ort.Tensor('float32', feats, [1, 80, T]), length: new ort.Tensor('int64', BigInt64Array.from([BigInt(T)]), [1]) });
  console.log('run ms', Math.round(performance.now() - t), out.outputs.dims);
}
