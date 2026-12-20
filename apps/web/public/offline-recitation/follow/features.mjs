// Log-mel features matching what the voice pack's encoder was trained on
// (NeMo FastConformer: 25 ms Hann window, 10 ms shift, 512-point FFT, 80
// Slaney mel bins over 0-8 kHz, pre-emphasis 0.97, per-feature
// normalization). Mirrors kaldi-native-fbank with is_librosa=true and
// snip_edges=false, which is what sherpa-onnx feeds the same encoder.
export const SAMPLE_RATE = 16000;
export const MEL_BINS = 80;
const WINDOW = 400, SHIFT = 160, FFT = 512, PREEMPH = 0.97, BINS = FFT / 2 + 1;
const EPSILON = 1.1920928955078125e-7;

const hann = Float32Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1)));

// Slaney mel scale (librosa default, htk=false) with Slaney area normalization.
const hzToMel = (hz) => (hz < 1000 ? hz / (200 / 3) : 15 + Math.log(hz / 1000) / (Math.log(6.4) / 27));
const melToHz = (mel) => (mel < 15 ? mel * (200 / 3) : 1000 * Math.exp((Math.log(6.4) / 27) * (mel - 15)));
const filters = (() => {
  const edges = Array.from({ length: MEL_BINS + 2 }, (_, i) => melToHz((hzToMel(SAMPLE_RATE / 2) * i) / (MEL_BINS + 1)));
  const out = [];
  for (let m = 0; m < MEL_BINS; m += 1) {
    const [lo, mid, hi] = [edges[m], edges[m + 1], edges[m + 2]];
    const norm = 2 / (hi - lo);
    const weights = [];
    let first = -1;
    for (let k = 0; k < BINS; k += 1) {
      const hz = (k * SAMPLE_RATE) / FFT;
      const w = Math.max(0, Math.min((hz - lo) / (mid - lo), (hi - hz) / (hi - mid)));
      if (w > 0) { if (first < 0) first = k; weights.push(w * norm); } else if (first >= 0) break;
    }
    out.push({ first: Math.max(first, 0), weights: Float32Array.from(weights) });
  }
  return out;
})();

// In-place radix-2 FFT.
const cosTable = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / FFT));
const sinTable = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / FFT));
const reversed = Uint16Array.from({ length: FFT }, (_, i) => { let r = 0; for (let b = 0; b < 9; b += 1) r |= ((i >> b) & 1) << (8 - b); return r; });
function fft(re, im) {
  for (let i = 0; i < FFT; i += 1) { const j = reversed[i]; if (j > i) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
  for (let size = 2; size <= FFT; size *= 2) {
    const half = size / 2, step = FFT / size;
    for (let start = 0; start < FFT; start += size) {
      for (let k = 0; k < half; k += 1) {
        const c = cosTable[k * step], s = -sinTable[k * step];
        const a = start + k, b = a + half;
        const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
}

// Raw log-mel frames, row-major [frames][80]. Frame count is
// round(samples / 160), frames centred with reflected edges.
export function logMel(samples) {
  const n = samples.length;
  const frames = Math.floor((n + SHIFT / 2) / SHIFT);
  const out = new Float32Array(frames * MEL_BINS);
  const re = new Float64Array(FFT), im = new Float64Array(FFT);
  const at = (i) => { while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - 1 - i; return samples[i]; };
  for (let f = 0; f < frames; f += 1) {
    const start = f * SHIFT + SHIFT / 2 - WINDOW / 2;
    re.fill(0); im.fill(0);
    const inside = start >= 0 && start + WINDOW <= n;
    for (let i = 0; i < WINDOW; i += 1) re[i] = inside ? samples[start + i] : at(start + i);
    for (let i = WINDOW - 1; i > 0; i -= 1) re[i] -= PREEMPH * re[i - 1];
    re[0] -= PREEMPH * re[0];
    for (let i = 0; i < WINDOW; i += 1) re[i] *= hann[i];
    fft(re, im);
    for (let m = 0; m < MEL_BINS; m += 1) {
      const { first, weights } = filters[m];
      let energy = 0;
      for (let k = 0; k < weights.length; k += 1) { const b = first + k; energy += weights[k] * (re[b] * re[b] + im[b] * im[b]); }
      out[f * MEL_BINS + m] = Math.log(Math.max(energy, EPSILON));
    }
  }
  return { data: out, frames };
}

// Per-feature normalization over the window, laid out [80][frames] for the encoder.
export function encoderInput(samples) {
  const { data, frames } = logMel(samples);
  const out = new Float32Array(MEL_BINS * frames);
  for (let m = 0; m < MEL_BINS; m += 1) {
    let mean = 0;
    for (let f = 0; f < frames; f += 1) mean += data[f * MEL_BINS + m];
    mean /= frames;
    let variance = 0;
    for (let f = 0; f < frames; f += 1) { const d = data[f * MEL_BINS + m] - mean; variance += d * d; }
    const std = Math.sqrt(variance / Math.max(1, frames - 1)) + 1e-5;
    for (let f = 0; f < frames; f += 1) out[m * frames + f] = (data[f * MEL_BINS + m] - mean) / std;
  }
  return { data: out, frames };
}

/**
 * How many samples of quiet to leave out at the front. Silence before the first
 * word garbles the model's reading of it ("حية" for "بسم الله الرحمن" after
 * 1.4 s), so audio is handed over from just before the voice starts.
 */
export function leadingQuiet(samples, { share = 0.06, keepSeconds = 0.08, leaveSeconds = 0.4 } = {}) {
  const block = SAMPLE_RATE / 50;
  const levels = [];
  for (let from = 0; from + block <= samples.length; from += block) {
    let sum = 0;
    for (let i = from; i < from + block; i += 1) sum += samples[i] * samples[i];
    levels.push(Math.sqrt(sum / block));
  }
  const loudest = levels.reduce((a, b) => Math.max(a, b), 0);
  // Two blocks running, so a click does not count as the voice.
  const onset = loudest > 0 ? levels.findIndex((level, i) => level > loudest * share && levels[i + 1] > loudest * share) : -1;
  if (onset <= 0) return 0;
  return Math.max(0, Math.min(onset * block - Math.round(keepSeconds * SAMPLE_RATE), samples.length - Math.round(leaveSeconds * SAMPLE_RATE)));
}
