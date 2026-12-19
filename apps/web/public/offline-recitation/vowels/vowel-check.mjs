// Vowel check: does the audio fit the Quran text better, or the same text with
// one vowel changed? Two small models answer separately and a word is flagged
// only when both object. Nothing is transcribed, so a model's habit of writing
// the verse it expects cannot hide a mistake.
//
// letters.onnx writes ordinary vowelled spelling; sounds.onnx writes a phonetic
// script, prepared per word in phonetic.json (joined | stopped | started).
// Measured in research/voice-improvement/hf-models.
export const SAMPLE_RATE = 16000;
export const MAX_SECONDS = 28;            // both models stop at 30 s
export const VOWEL_TUNING = Object.freeze({
  lettersMargin: 0, soundsMargin: -10, // log-likelihood lead a changed vowel needs (see browser-results.txt)
  outsideCost: 0.2,                       // per frame of audio that belongs to no checked word
  maxMisfit: 1.2,                         // per frame: above this the words are not what was said, so nothing is claimed
});

// --- Whisper log-mel, 80 bins, 10 ms hop (same numbers as the models' own code) ---
const FFT = 400, HOP = 160, BINS = 201, MELS = 80;
const hann = Float64Array.from({ length: FFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT));
const cosine = Float64Array.from({ length: FFT }, (_, i) => Math.cos((2 * Math.PI * i) / FFT));
const melToHz = (m) => (m < 15 ? (200 * m) / 3 : 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15)));
const filters = (() => {
  const top = 15 + (Math.log(8) * 27) / Math.log(6.4);
  const edges = Array.from({ length: MELS + 2 }, (_, i) => melToHz((top * i) / (MELS + 1)));
  return Array.from({ length: MELS }, (_, m) => {
    const [lo, mid, hi] = [edges[m], edges[m + 1], edges[m + 2]], weights = []; let first = -1;
    for (let k = 0; k < BINS; k += 1) {
      const w = Math.max(0, Math.min((k * 40 - lo) / (mid - lo), (hi - k * 40) / (hi - mid)));
      if (w > 0) { if (first < 0) first = k; weights.push((w * 2) / (hi - lo)); }
    }
    return { first: Math.max(0, first), weights };
  });
})();
export function logMel(samples) {
  const n = samples.length, frames = Math.floor(n / HOP), out = new Float32Array(MELS * frames);
  const at = (i) => samples[i < 0 ? -i : i >= n ? 2 * n - 2 - i : i] ?? 0;
  const even = new Float64Array(FFT / 2 + 1), odd = new Float64Array(FFT / 2 + 1), power = new Float64Array(BINS);
  let peak = -Infinity;
  for (let f = 0; f < frames; f += 1) {
    const start = f * HOP - FFT / 2;
    const x = (i) => at(start + i) * hann[i];
    // A real signal folds in half: cosine terms see the even part, sine terms the odd part.
    even[0] = x(0); even[200] = x(200); odd[0] = odd[200] = 0;
    for (let i = 1; i < 200; i += 1) { const a = x(i), b = x(FFT - i); even[i] = a + b; odd[i] = a - b; }
    for (let k = 0; k < BINS; k += 1) {
      let re = 0, im = 0;
      for (let i = 0, p = 0; i <= 200; i += 1, p = (p + k) % FFT) { re += even[i] * cosine[p]; im += odd[i] * cosine[(p + 300) % FFT]; }
      power[k] = re * re + im * im;
    }
    for (let m = 0; m < MELS; m += 1) {
      const { first, weights } = filters[m]; let sum = 0;
      for (let k = 0; k < weights.length; k += 1) sum += weights[k] * power[first + k];
      const value = Math.log10(Math.max(sum, 1e-10)); out[m * frames + f] = value; if (value > peak) peak = value;
    }
  }
  for (let i = 0; i < out.length; i += 1) out[i] = (Math.max(out[i], peak - 8) + 4) / 4;
  return { data: out, frames };
}

/**
 * Where to start listening for a phrase: the pause before it. A cut in the
 * middle of a word upsets how the models hear the words after it.
 * @param {Float32Array} samples audio from a little before the previous phrase ended
 * @param {number} within look for the pause in this many first samples
 * @returns {number} first sample to use; 0 when there is no clear pause
 */
export function pauseStart(samples, within) {
  const block = 320, span = 5, rms = []; // 20 ms blocks, 100 ms pause
  for (let i = 0; i + block <= samples.length; i += block) { let sum = 0; for (let k = i; k < i + block; k += 1) sum += samples[k] * samples[k]; rms.push(Math.sqrt(sum / block)); }
  const loud = [...rms].sort((a, b) => a - b)[Math.floor(rms.length * 0.8)] ?? 0;
  let at = -1, quietest = loud * 0.1;
  for (let i = 0; i + span <= Math.min(rms.length, Math.floor(within / block)); i += 1) {
    const level = Math.max(...rms.slice(i, i + span));
    if (level <= quietest) { quietest = level; at = i; }
  }
  return at < 0 ? 0 : at * block;
}

// --- Text ---
const A = '\u064e', I = '\u0650', U = '\u064f', SHADDA = '\u0651', SUKUN = '\u0652';
const SHORT = A + I + U, TANWEEN = '\u064b\u064d\u064c';
const LETTER_VOCAB = [...'\0 ءابةتثجحخدذرزسشصضطظعغفقكلمنهوي', A, I, U, SUKUN, SHADDA, '\u064b', '\u064d', '\u064c'];
const SOUND_VOCAB = [...'\0ءبتثجحخدذرزسشصضطظعغفقكلمنهوياۦۥ', A, U, I, '\u06ea', 'ـ', 'ٲ', 'ڇ', 'ں', '۾', '\u06dc', '\u0619'];
const letterIds = new Map(LETTER_VOCAB.map((c, i) => [c, i])), soundIds = new Map(SOUND_VOCAB.map((c, i) => [c, i]));
const encode = (text, ids) => { const out = []; for (const c of text) { const id = ids.get(c); if (id) out.push(id); } return out; };
const replaceLastVowel = new RegExp(`[${SHORT}${TANWEEN}]$`);

/** Uthmani marks to ordinary spelling; the dagger alif stays as U+0670. */
function plain(word) {
  return word.replace(/ـ/g, '').replace(/\u0656/g, '\u064d').replace(/\u0657/g, '\u064b').replace(/\u065e/g, '\u064c').replace(/\u06e1/g, SUKUN)
    .replace(/ٱ/g, 'ا').replace(/ى\u0670/g, 'ى').replace(/و\u0670/g, 'ا').replace(/ءَا/g, 'آ')
    .replace(/[^\u0621-\u0652\u0670]/g, '')
    .replace(new RegExp(`^(.)${SHADDA}`), '$1')                         // joined from the word before
    .replace(new RegExp(`([${SHORT}${TANWEEN}])${SHADDA}`, 'g'), `${SHADDA}$1`);
}
/** Spellings letters.onnx may use for a correctly said word, stopped on or not. */
export function letterSpellings(word) {
  const base = plain(word), out = new Set(), tails = /[\u06e5\u06e6]$/.test(word) || /ه[ُِ]$/.test(base) ? ['', 'و', 'ي'] : [''];
  for (const dagger of ['', 'ا']) for (const tail of tails) for (const stop of [false, true]) {
    let s = base.replace(/\u0670/g, dagger);
    if (stop) s = s.replace(replaceLastVowel, '');
    s = (s + tail).replace(/آ/g, `ء${A}ا`).replace(/[أإ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ى/g, tail ? 'ي' : 'ا');
    if (encode(s, letterIds).length) out.add(s);
  }
  return [...out];
}
/** Phonetic forms of a correctly said word from its `joined|stopped|started` entry. */
export function soundSpellings(entry) {
  const [joined, stopped, started] = entry.split('|'), out = new Set();
  for (const s of [joined, started, stopped]) if (s) { out.add(s); out.add(s.replace(replaceLastVowel, '')); }
  return [...out].filter(Boolean);
}
/** Every audible change of one short vowel or tanween. Vowels that a long vowel prolongs are left alone. */
export function vowelChanges(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    const group = SHORT.includes(text[i]) ? SHORT : TANWEEN.includes(text[i]) ? TANWEEN : null;
    if (!group) continue;
    let j = i + 1; while (text[j] === SHADDA) j += 1;
    const next = text[j], after = text[j + 1];
    if (next && 'اويىۥۦ'.includes(next) && (after === undefined || 'ۥۦ'.includes(next) || !(SHORT + TANWEEN + SHADDA + SUKUN).includes(after))) continue;
    for (const v of group) if (v !== text[i]) out.push(text.slice(0, i) + v + text.slice(i + 1));
  }
  return out;
}

// --- Scoring ---
const LOW = -1e30;
const add = (a, b) => { if (a < b) { const t = a; a = b; b = t; } return b - a < -30 ? a : a + Math.log1p(Math.exp(b - a)); };
/** CTC log-likelihood of `ids` over frames [from, to). Blank is 0. */
export function ctcScore(lp, size, from, to, ids) {
  const n = ids.length * 2 + 1; let now = new Float64Array(n).fill(LOW), next = new Float64Array(n);
  now[0] = lp[from * size]; if (n > 1) now[1] = lp[from * size + ids[0]];
  for (let t = from + 1; t < to; t += 1) {
    const row = t * size;
    for (let s = 0; s < n; s += 1) {
      let v = now[s]; if (s > 0) v = add(v, now[s - 1]);
      if (s & 1) { const id = ids[s >> 1]; if (s > 2 && id !== ids[(s >> 1) - 1]) v = add(v, now[s - 2]); next[s] = v + lp[row + id]; }
      else next[s] = v + lp[row];
    }
    [now, next] = [next, now];
  }
  return n > 1 ? add(now[n - 1], now[n - 2]) : now[0];
}
/** Best placement of the words in the audio; speech before and after them is allowed. */
function placeWords(lp, size, frames, words, separator, best) {
  const ids = [], owner = [];
  words.forEach((word, k) => { if (k && separator) { ids.push(separator); owner.push(-1); } for (const id of word) { ids.push(id); owner.push(k); } });
  const n = ids.length * 2 + 3; // outside, blank, token, blank, ..., outside
  if (frames < ids.length) return null;
  let now = new Float64Array(n).fill(LOW), next = new Float64Array(n); const back = new Uint8Array(frames * n);
  const cost = VOWEL_TUNING.outsideCost;
  const emit = (t, s) => (s === 0 || s === n - 1 ? best[t] - cost : lp[t * size + (s & 1 ? 0 : ids[(s >> 1) - 1])]);
  now[0] = emit(0, 0); now[1] = emit(0, 1); now[2] = emit(0, 2);
  for (let t = 1; t < frames; t += 1) {
    for (let s = 0; s < n; s += 1) {
      let v = now[s], step = 0;
      if (s > 0 && now[s - 1] > v) { v = now[s - 1]; step = 1; }
      // Skip the blank: between different tokens, and beside the outside states.
      if (s > 1 && !(s & 1) && (s === 2 || s === n - 1 || ids[(s >> 1) - 1] !== ids[(s >> 1) - 2]) && now[s - 2] > v) { v = now[s - 2]; step = 2; }
      next[s] = v + emit(t, s); back[t * n + s] = step;
    }
    [now, next] = [next, now];
  }
  let s = n - 1; for (const e of [n - 2, n - 3]) if (now[e] > now[s]) s = e;
  if (now[s] < LOW / 2) return null;
  const spans = words.map(() => null); let misfit = 0, used = 0;
  for (let t = frames - 1; t >= 0; t -= 1) {
    if (s > 0 && s < n - 1) { misfit += best[t] - emit(t, s); used += 1; }
    if (s > 0 && s < n - 1 && !(s & 1)) { const k = owner[(s >> 1) - 1]; if (k >= 0) { spans[k] ??= [t, t + 1]; spans[k][0] = t; } }
    s -= back[t * n + s];
  }
  return spans.some((x) => !x) ? null : { spans, misfit: misfit / Math.max(1, used) };
}
/**
 * For each word, the lead of its best one-vowel change over the Quran text.
 * @param {Float32Array} lp [frames * size] log-probabilities
 * @param {(string[]|null)[]} options accepted spellings per word
 * @returns {null | { margin: number, heard: string }[]}
 */
export function scoreWords(lp, size, options, kind) {
  const ids = kind === 'letters' ? letterIds : soundIds, separator = kind === 'letters' ? ids.get(' ') : 0;
  const frames = lp.length / size, best = new Float64Array(frames);
  for (let t = 0; t < frames; t += 1) { let m = LOW; for (let v = 0; v < size; v += 1) if (lp[t * size + v] > m) m = lp[t * size + v]; best[t] = m; }
  const texts = options.map((o) => o[0]); let tokens = texts.map((x) => encode(x, ids));
  let place = placeWords(lp, size, frames, tokens, separator, best);
  if (!place) return null;
  // Each word is judged with its neighbours, over just their stretch of audio.
  const scorer = (k) => {
    const a = k ? place.spans[k - 1][0] : Math.max(0, place.spans[k][0] - 3);
    const b = k + 1 < tokens.length ? place.spans[k + 1][1] : Math.min(frames, place.spans[k][1] + 3);
    return (text) => {
      const seq = []; if (k) { seq.push(...tokens[k - 1]); if (separator) seq.push(separator); }
      seq.push(...encode(text, ids)); if (k + 1 < tokens.length) { if (separator) seq.push(separator); seq.push(...tokens[k + 1]); }
      return ctcScore(lp, size, a, b, seq);
    };
  };
  for (let round = 0; round < 2; round += 1) {
    let changed = false;
    for (let k = 0; k < options.length; k += 1) {
      if (options[k].length < 2) continue;
      const score = scorer(k); let top = score(texts[k]);
      for (const o of options[k]) if (o !== texts[k]) { const v = score(o); if (v > top + 1e-6) { top = v; texts[k] = o; changed = true; } }
      tokens[k] = encode(texts[k], ids);
    }
    if (!changed) break;
    const again = placeWords(lp, size, frames, tokens, separator, best); if (!again) return null; place = again;
  }
  if (place.misfit > VOWEL_TUNING.maxMisfit) return null;
  return texts.map((text, k) => {
    const score = scorer(k), expected = score(text); let margin = -99, heard = '';
    // If the stopped-on spelling fitted, still try changes to the vowel it dropped.
    const bases = [text, ...options[k].filter((o) => o.slice(0, -1) === text && replaceLastVowel.test(o))];
    for (const change of new Set(bases.flatMap(vowelChanges))) { const v = score(change) - expected; if (v > margin) { margin = v; heard = change; } }
    return { margin, heard };
  });
}

const logSoftmax = (x, size) => {
  const out = new Float32Array(x.length);
  for (let r = 0; r < x.length; r += size) {
    let m = -Infinity, sum = 0; for (let v = 0; v < size; v += 1) if (x[r + v] > m) m = x[r + v];
    for (let v = 0; v < size; v += 1) sum += Math.exp(x[r + v] - m);
    const norm = m + Math.log(sum); for (let v = 0; v < size; v += 1) out[r + v] = x[r + v] - norm;
  }
  return out;
};

/**
 * Checks the runs in the latest phrase. The reader can confirm words one phrase
 * late (it does while finding the starting place), so a run that is not in this
 * phrase is looked for once more in `earlier`, audio that also has the one before.
 */
export async function checkPhrase(checker, audio, earlier, runs) {
  const reports = await checker.check(audio, runs);
  const late = earlier ? runs.filter((run) => run.length > 1 && !reports.some((r) => r.ordinal === run[0].ordinal)) : [];
  return late.length ? [...reports, ...await checker.check(earlier, late)] : reports;
}

/** `letters` and `sounds` fetch their model when it is needed, so a phone never holds both files at once.
 * @param {{ ort: any, letters: () => Promise<Uint8Array>, sounds: () => Promise<Uint8Array>, phonetic: { table: string[], index: number[] } }} deps */
export async function createVowelChecker({ ort, letters, sounds, phonetic }) {
  const options = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  const letterModel = await ort.InferenceSession.create(await letters(), options), soundModel = await ort.InferenceSession.create(await sounds(), options);
  const tensor = (mel) => new ort.Tensor('float32', mel.data, [1, MELS, mel.frames]);
  async function letterFrames(samples) {
    const mel = logMel(samples);
    const out = await letterModel.run({ log_mel: tensor(mel), mel_mask: new ort.Tensor('int64', new BigInt64Array(mel.frames).fill(1n), [1, mel.frames]) });
    return logSoftmax(out.harakat_logits.data, LETTER_VOCAB.length);
  }
  async function soundFrames(samples) {
    const padded = new Float32Array(samples.length + 12800); padded.set(samples, 6400); // trained with silence at both ends
    const mel = logMel(padded.subarray(0, Math.floor(padded.length / 320) * 320));
    return (await soundModel.run({ mel: tensor(mel), riwaya: new ort.Tensor('int64', new BigInt64Array(1), [1]) })).logprobs.data;
  }
  return {
    /**
     * Checks runs of consecutive Quran words against audio that contains them.
     * @param {Float32Array} samples 16 kHz mono, at most 28 s
     * @param {{ ordinal: number, text: string }[][]} runs
     * @returns {Promise<{ ordinal: number, letters: number, sounds: number, heard: string, flagged: boolean }[]>}
     */
    async check(samples, runs) {
      if (samples.length < SAMPLE_RATE * 0.4 || samples.length > SAMPLE_RATE * MAX_SECONDS) return [];
      const ready = runs.map((words) => ({ words, spelled: words.map((w) => letterSpellings(w.text)), sounded: words.map((w) => soundSpellings(phonetic.table[phonetic.index[w.ordinal]] ?? '')) }))
        .filter((r) => r.words.length && ![...r.spelled, ...r.sounded].some((o) => !o.length));
      if (!ready.length) return [];
      const letterAudio = await letterFrames(samples), soundAudio = await soundFrames(samples);
      return ready.flatMap(({ words, spelled, sounded }) => {
        const a = scoreWords(letterAudio, LETTER_VOCAB.length, spelled, 'letters'); if (!a) return [];
        const b = scoreWords(soundAudio, SOUND_VOCAB.length, sounded, 'sounds'); if (!b) return [];
        return words.map((w, k) => ({ ordinal: w.ordinal, letters: a[k].margin, sounds: b[k].margin, heard: a[k].heard, flagged: a[k].margin > VOWEL_TUNING.lettersMargin && b[k].margin > VOWEL_TUNING.soundsMargin }));
      });
    },
  };
}
