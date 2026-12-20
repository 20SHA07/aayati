// The voice pack's encoder was exported from a streaming model: it expects 70
// steps (5.6 s) of earlier context and, with none to give, reads 70 steps of
// zeros on every pass and then masks them out. For the short passes the follow
// engine makes that is a large part of the work, for nothing. This edits the
// loaded model bytes so the empty context has length 0 instead. The file on
// disk is not touched, and every edit keeps the byte length, so nothing is
// copied. If the model is not exactly the expected shape nothing is changed.

const HISTORY = 70;
// Constants holding the history length (added to lengths, or where the real audio starts).
const LENGTHS = new Set(['/Constant_12_output_0', '/Constant_13_output_0', '/Constant_14_output_0', '/pos_enc/Constant_2_output_0', '/Constant_42_output_0', '/Constant_46_output_0']);
const CACHE = 'cache_last_channel';
const CACHE_DIMS = [1, 17, HISTORY, 512];
const decoder = new TextDecoder();

/** Walk the fields of one protobuf message; `visit(field, wire, start, end, tagAt)`. */
function walk(bytes, from, to, visit) {
  let at = from;
  const varint = () => {
    let value = 0, scale = 1, byte;
    do { if (at >= to) throw new Error('truncated'); byte = bytes[at++]; value += (byte & 127) * scale; scale *= 128; } while (byte & 128);
    return value;
  };
  while (at < to) {
    const tagAt = at;
    const tag = varint(); const field = Math.floor(tag / 8); const wire = tag % 8;
    let start = at;
    if (wire === 0) varint();
    else if (wire === 1) at += 8;
    else if (wire === 5) at += 4;
    else if (wire === 2) { const size = varint(); start = at; at += size; }
    else throw new Error('not a model');
    if (at > to) throw new Error('truncated');
    visit(field, wire, start, at, tagAt);
  }
}
const text = (bytes, start, end) => decoder.decode(bytes.subarray(start, end));
const isHistory = (bytes, at) => bytes[at] === HISTORY && bytes.subarray(at + 1, at + 8).every((byte) => byte === 0);

/**
 * @param {Uint8Array} bytes encoder.onnx, edited in place
 * @returns {boolean} true when the model now runs without the empty history
 */
export function shortenEncoder(bytes) {
  const edits = [];               // [offset, value]: applied only when every one was found
  let lengths = 0, cache = 0;
  try {
    walk(bytes, 0, bytes.length, (field, wire, graphStart, graphEnd) => {
      if (field !== 7 || wire !== 2) return;                          // ModelProto.graph
      walk(bytes, graphStart, graphEnd, (part, kind, start, end, partAt) => {
        if (kind !== 2) return;
        if (part === 1) {                                             // NodeProto
          // Constants are tiny; skip the parse for everything that cannot be one of ours.
          let output = '', type = '', value = null;
          walk(bytes, start, end, (f, w, s, e) => {
            if (f === 2) output = text(bytes, s, e);
            else if (f === 4) type = text(bytes, s, e);
            else if (f === 5) value = [s, e];
          });
          if (type !== 'Constant' || !LENGTHS.has(output) || !value) return;
          walk(bytes, value[0], value[1], (f, w, s, e) => {           // AttributeProto.t
            if (f !== 5 || w !== 2) return;
            walk(bytes, s, e, (tf, tw, ts, te) => {                   // TensorProto.raw_data
              if (tf === 9 && te - ts === 8 && isHistory(bytes, ts)) { edits.push([ts, 0]); lengths += 1; }
            });
          });
        } else if (part === 5) {                                      // TensorProto (a weight)
          let name = ''; const dims = []; let raw = null;
          walk(bytes, start, end, (f, w, s, e, tagAt) => {
            if (f === 1 && w === 0) dims.push(s);
            else if (f === 8) name = text(bytes, s, e);
            else if (f === 9) raw = { tagAt, s, e };
          });
          if (name !== CACHE || !raw || dims.length !== 4) return;
          const sizes = dims.map((at) => (bytes[at] & 127) + (bytes[at] & 128 ? bytes[at + 1] * 128 : 0));
          if (sizes.some((size, i) => size !== CACHE_DIMS[i]) || raw.e - raw.s !== 4 * CACHE_DIMS.reduce((a, b) => a * b)) return;
          for (let at = raw.s; at < raw.e; at += 1) if (bytes[at] !== 0) return;
          // A 1 x 17 x 0 x 512 tensor holds no data: file its zeros under
          // doc_string (field 12), which the runtime ignores.
          edits.push([dims[2], 0], [raw.tagAt, 12 * 8 + 2]); cache += 1;
        } else if (part === 13) {
          // Shape notes written for a history of 70. They are only hints, which
          // the runtime works out again: file them under the graph's doc_string.
          edits.push([partAt, 10 * 8 + 2]);
        }
      });
    });
  } catch { return false; }
  if (lengths !== LENGTHS.size || cache !== 1) return false;
  for (const [at, value] of edits) bytes[at] = value;
  return true;
}
