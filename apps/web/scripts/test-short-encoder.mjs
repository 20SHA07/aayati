// The in-memory edit that drops the encoder's empty history.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { shortenEncoder } from '../public/offline-recitation/follow/short-encoder.mjs';

// Just enough protobuf to write a model of the right shape.
const varint = (n) => { const out = []; do { out.push((n % 128) | (n >= 128 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return Buffer.from(out); };
const int = (field, n) => Buffer.concat([varint(field * 8), varint(n)]);
const block = (field, body) => { const b = Buffer.from(body); return Buffer.concat([varint(field * 8 + 2), varint(b.length), b]); };
const int64 = (n) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const constant = (output, n) => block(1, Buffer.concat([block(2, output), block(4, 'Constant'), block(5, Buffer.concat([block(1, 'value'), block(5, Buffer.concat([int(2, 7), block(9, int64(n))]))]))]));
const NAMES = ['/Constant_12_output_0', '/Constant_13_output_0', '/Constant_14_output_0', '/pos_enc/Constant_2_output_0', '/Constant_42_output_0', '/Constant_46_output_0'];
function model({ history = 70, names = NAMES, cacheByte = 0 } = {}) {
  const cache = Buffer.alloc(4 * 17 * history * 512); cache[1000] = cacheByte;
  return new Uint8Array(block(7, Buffer.concat([
    ...names.map((name) => constant(name, history)),
    constant('/Constant_17_output_0', -70), constant('/Constant_99_output_0', 70),
    block(5, Buffer.concat([...[1, 17, history, 512].map((n) => int(1, n)), int(2, 1), block(8, 'cache_last_channel'), block(9, cache)])),
    block(13, block(1, '/Gather_2_output_0')),
  ])));
}

test('only the history is edited, and the length stays the same', () => {
  const before = model(); const after = before.slice();
  assert.equal(shortenEncoder(after), true);
  const changed = [...before.keys()].filter((i) => before[i] !== after[i]);
  // Six lengths, the cache's size, where its zeros are filed, and one shape note.
  assert.equal(changed.length, 9);
  assert.equal(changed.filter((i) => before[i] === 70 && after[i] === 0).length, 7);
  // The same number used for something else (how far back each step may look) is kept.
  for (const name of ['/Constant_17_output_0', '/Constant_99_output_0']) {
    const at = Buffer.from(before).indexOf(name); const span = [at, at + name.length + 40];
    assert.ok(!changed.some((i) => i >= span[0] && i < span[1]), name);
  }
});

test('a second start on the same bytes leaves them alone', () => {
  const bytes = model(); shortenEncoder(bytes); const once = bytes.slice();
  assert.equal(shortenEncoder(bytes), false);
  assert.deepEqual(bytes, once);
});

test('a model of any other shape is not touched', () => {
  for (const bytes of [model({ history: 60 }), model({ names: NAMES.slice(1) }), model({ cacheByte: 1 }), model().subarray(0, 5000), new Uint8Array([1, 2, 3]), new Uint8Array(0)]) {
    const before = bytes.slice();
    assert.equal(shortenEncoder(bytes), false);
    assert.ok(Buffer.from(bytes).equals(Buffer.from(before)));
  }
});

const pack = new URL('../../../packages/voice-pack/offline-recitation/models/encoder.onnx', import.meta.url);
test('the voice pack in this checkout is the expected shape', { skip: !existsSync(pack) || statSync(pack).size < 1e6 }, () => {
  assert.equal(shortenEncoder(new Uint8Array(readFileSync(pack))), true);
});
