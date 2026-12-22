// The CTC head (one matrix multiply, a bias and a log-softmax) as a tiny ONNX
// model built in memory, so the runtime runs it with SIMD on every thread. The
// same sums in plain JavaScript took over a quarter of each update.
const encoder = new TextEncoder();

function varint(value) {
  const out = [];
  while (value > 127) { out.push((value % 128) | 128); value = Math.floor(value / 128); }
  out.push(value);
  return Uint8Array.from(out);
}
function join(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
const int = (field, value) => join([varint(field * 8), varint(value)]);
const bytes = (field, value) => join([varint(field * 8 + 2), varint(value.length), value]);
const text = (field, value) => bytes(field, encoder.encode(value));

const FLOAT = 1, INT = 2, INTS = 7;                                        // TensorProto / AttributeProto types
const attribute = (name, type, fields) => bytes(5, join([text(1, name), ...fields, int(20, type)]));
const node = (type, inputs, output, attributes = []) => bytes(1, join([...inputs.map((name) => text(1, name)), text(2, output), text(4, type), ...attributes]));
const weight = (name, dims, data) => bytes(5, join([...dims.map((size) => int(1, size)), int(2, FLOAT), text(8, name), bytes(9, new Uint8Array(data.buffer, data.byteOffset, data.byteLength))]));
const value = (field, name, dims) => bytes(field, join([text(1, name), bytes(2, bytes(1, join([int(1, FLOAT), bytes(2, join(dims.map((dim) => bytes(1, typeof dim === 'number' ? int(1, dim) : text(2, dim)))))])))]));

/**
 * Input `encoded` [1, dim, frames] (the encoder's output as it comes), output
 * `logProbs` [1, frames, vocab].
 * @param {Float32Array} head [vocab * dim] weights, then [vocab] bias
 * @param {number} vocab
 * @param {number} dim
 * @returns {Uint8Array} the model
 */
export function buildHeadModel(head, vocab, dim) {
  const weights = new Float32Array(vocab * dim);
  for (let v = 0; v < vocab; v += 1) for (let d = 0; d < dim; d += 1) weights[d * vocab + v] = head[v * dim + d];
  const graph = join([
    node('Transpose', ['encoded'], 'steps', [attribute('perm', INTS, [int(8, 0), int(8, 2), int(8, 1)])]),
    node('MatMul', ['steps', 'weights'], 'product'),
    node('Add', ['product', 'bias'], 'logits'),
    node('LogSoftmax', ['logits'], 'logProbs', [attribute('axis', INT, [int(3, 2)])]),
    text(2, 'ctc-head'),
    weight('weights', [dim, vocab], weights),
    weight('bias', [vocab], head.slice(vocab * dim, vocab * dim + vocab)),
    value(11, 'encoded', [1, dim, 'frames']),
    value(12, 'logProbs', [1, 'frames', vocab]),
  ]);
  return join([int(1, 8), bytes(7, graph), bytes(8, int(2, 13))]);           // IR version 8, opset 13
}
