// Melody comparison for the tajweed drill: the pitch shape of the learner's
// recorded word against the qari's clip of the same word.
//
// Pitch comes from a YIN estimator on 10 ms hops, converted to semitones
// around each speaker's own median so a different voice register (or octave)
// does not shift the line. Each contour is stretched over the same width, so
// a slower or faster word still lines up end to end.
//
// Deliberately no score. Measured on the benchmark fixtures (2026-11-22), two
// expert qaris' contours for the same ayah are as far apart as unrelated
// ayahs (shape correlation about 0): murattal melody is each qari's own
// style, so a similarity number would mark a perfect Husary-style recitation
// as "wrong" against Alafasy. The overlay only shows the shape to copy for
// the chosen qari. It says nothing about pronunciation or tajweed rules.
//
// Everything runs on audio already in memory: the learner's recording never
// leaves the device, and the qari's clip is the same file "Play word" streams.

export type MelodyOverlay = {
  /** Both contours resampled to the same number of points for drawing, in
   * semitones around each speaker's median; null where no pitch was heard. */
  qari: (number | null)[];
  learner: (number | null)[];
};

const TARGET_RATE = 16000;
const HOP_SECONDS = 0.01;
const FRAME_SECONDS = 0.04;
const MIN_HZ = 70;
const MAX_HZ = 500;
const YIN_THRESHOLD = 0.15;
/** Frames quieter than this share of the loudest frame are treated as silence. */
const ENERGY_GATE = 0.1;
/** At least this many voiced 10 ms frames are needed to draw a shape. */
const MIN_VOICED_FRAMES = 15;
const DRAW_POINTS = 100;

function downsample(samples: Float32Array, sampleRate: number): { data: Float32Array; rate: number } {
  const factor = Math.max(1, Math.floor(sampleRate / TARGET_RATE));
  if (factor === 1) return { data: samples, rate: sampleRate };
  const data = new Float32Array(Math.floor(samples.length / factor));
  for (let i = 0; i < data.length; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) sum += samples[i * factor + j];
    data[i] = sum / factor;
  }
  return { data, rate: sampleRate / factor };
}

/** Fundamental frequency in Hz per 10 ms hop, or null where the frame is
 * silent or has no clear periodicity. */
export function pitchTrack(samples: Float32Array, sampleRate: number): (number | null)[] {
  const { data, rate } = downsample(samples, sampleRate);
  const hop = Math.max(1, Math.round(rate * HOP_SECONDS));
  const width = Math.round(rate * FRAME_SECONDS);
  const tauMin = Math.max(2, Math.floor(rate / MAX_HZ));
  const tauMax = Math.ceil(rate / MIN_HZ);
  const starts: number[] = [];
  for (let start = 0; start + width + tauMax <= data.length; start += hop) starts.push(start);
  const energy = starts.map((start) => {
    let sum = 0;
    for (let i = start; i < start + width; i++) sum += data[i] * data[i];
    return Math.sqrt(sum / width);
  });
  const loudest = Math.max(0, ...energy);
  const diff = new Float64Array(tauMax + 1);
  return starts.map((start, frame) => {
    if (!(energy[frame] >= loudest * ENERGY_GATE && energy[frame] > 1e-3)) return null;
    diff.fill(0);
    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      for (let i = start; i < start + width; i++) {
        const d = data[i] - data[i + tau];
        sum += d * d;
      }
      diff[tau] = sum;
    }
    // Cumulative mean normalised difference (YIN step 3).
    let running = 0;
    const cmnd = new Float64Array(tauMax + 1);
    cmnd[0] = 1;
    for (let tau = 1; tau <= tauMax; tau++) {
      running += diff[tau];
      cmnd[tau] = running > 0 ? diff[tau] * tau / running : 1;
    }
    for (let tau = tauMin; tau < tauMax; tau++) {
      if (cmnd[tau] < YIN_THRESHOLD) {
        while (tau + 1 < tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
        const a = cmnd[tau - 1], b = cmnd[tau], c = cmnd[tau + 1];
        const denominator = a - 2 * b + c;
        const shift = denominator !== 0 ? Math.max(-1, Math.min(1, (a - c) / (2 * denominator))) : 0;
        return rate / (tau + shift);
      }
    }
    return null;
  });
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Semitones around the speaker's median, with single-frame octave slips
 * folded back and a 5-frame median smooth. Leading/trailing silence trimmed. */
export function semitoneContour(hz: (number | null)[]): (number | null)[] {
  const voiced = hz.filter((value): value is number => value != null);
  if (!voiced.length) return [];
  const reference = median(voiced);
  const raw = hz.map((value) => (value == null ? null : 12 * Math.log2(value / reference)));
  const smoothed = raw.map((value, index) => {
    if (value == null) return null;
    const near = raw.slice(Math.max(0, index - 2), index + 3).filter((v): v is number => v != null);
    const local = median(near);
    const folded = Math.abs(value - local) > 9 ? value - 12 * Math.round((value - local) / 12) : value;
    return folded;
  });
  const out = smoothed.map((value, index) => {
    if (value == null) return null;
    return median(smoothed.slice(Math.max(0, index - 2), index + 3).filter((v): v is number => v != null));
  });
  let first = 0, last = out.length - 1;
  while (first <= last && out[first] == null) first++;
  while (last >= first && out[last] == null) last--;
  return out.slice(first, last + 1);
}

function resample(values: (number | null)[], points: number): (number | null)[] {
  if (!values.length) return [];
  return Array.from({ length: points }, (_, i) => values[Math.min(values.length - 1, Math.round(i * (values.length - 1) / Math.max(1, points - 1)))]);
}

/** Contours ready to overlay; null when either has too little pitched
 * audio to show a shape. */
export function overlayContours(qari: (number | null)[], learner: (number | null)[]): MelodyOverlay | null {
  const voiced = (values: (number | null)[]) => values.filter((v) => v != null).length;
  if (voiced(qari) < MIN_VOICED_FRAMES || voiced(learner) < MIN_VOICED_FRAMES) return null;
  return { qari: resample(qari, DRAW_POINTS), learner: resample(learner, DRAW_POINTS) };
}

export function melodyOverlay(qari: { samples: Float32Array; sampleRate: number }, learner: { samples: Float32Array; sampleRate: number }): MelodyOverlay | null {
  return overlayContours(semitoneContour(pitchTrack(qari.samples, qari.sampleRate)), semitoneContour(pitchTrack(learner.samples, learner.sampleRate)));
}

async function decode(bytes: ArrayBuffer): Promise<{ samples: Float32Array; sampleRate: number }> {
  const context = new OfflineAudioContext(1, 1, 44100);
  const buffer = await context.decodeAudioData(bytes);
  const samples = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) samples[i] += data[i] / buffer.numberOfChannels;
  }
  return { samples, sampleRate: buffer.sampleRate };
}

/** Browser glue: decodes the learner's in-memory recording and the qari's
 * clip of the word (`window` in seconds inside the qari file) and returns
 * both pitch contours. Null when either has no clear pitch. */
export async function wordMelodyOverlay({ learnerUrl, qariUrl, window }: {
  learnerUrl: string;
  qariUrl: string;
  window: { startSeconds: number; endSeconds: number };
}): Promise<MelodyOverlay | null> {
  const [learnerBytes, qariBytes] = await Promise.all([
    fetch(learnerUrl).then((response) => response.arrayBuffer()),
    fetch(qariUrl, { mode: 'cors' }).then((response) => {
      if (!response.ok) throw new Error(`qari audio ${response.status}`);
      return response.arrayBuffer();
    }),
  ]);
  const [learner, qariFull] = await Promise.all([decode(learnerBytes), decode(qariBytes)]);
  const from = Math.max(0, Math.floor(window.startSeconds * qariFull.sampleRate));
  const to = Math.min(qariFull.samples.length, Math.ceil(window.endSeconds * qariFull.sampleRate));
  return melodyOverlay({ samples: qariFull.samples.subarray(from, to), sampleRate: qariFull.sampleRate }, learner);
}
