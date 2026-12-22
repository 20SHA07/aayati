// The in-memory CTC head model must give the same numbers as the plain sums.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { buildHeadModel } from '../public/offline-recitation/follow/head-model.mjs';

const ort = createRequire(import.meta.url)('onnxruntime-web/wasm');
ort.env.wasm.numThreads = 1;

test('the head model matches the head computed by hand', async () => {
  const V = 130, D = 24, T = 9;                                             // sizes past one varint byte
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const head = Float32Array.from({ length: V * D + V }, random);
  const encoded = Float32Array.from({ length: D * T }, () => random() * 6);
  const session = await ort.InferenceSession.create(buildHeadModel(head, V, D), { executionProviders: ['wasm'] });
  const { logProbs } = await session.run({ encoded: new ort.Tensor('float32', encoded, [1, D, T]) });
  assert.deepEqual([...logProbs.dims], [1, T, V]);
  for (let t = 0; t < T; t += 1) {
    const row = Array.from({ length: V }, (_, v) => { let sum = head[V * D + v]; for (let d = 0; d < D; d += 1) sum += head[v * D + d] * encoded[d * T + t]; return sum; });
    const norm = Math.log(row.reduce((sum, x) => sum + Math.exp(x), 0));
    row.forEach((x, v) => assert.ok(Math.abs(logProbs.data[t * V + v] - (x - norm)) < 1e-4));
  }
});
