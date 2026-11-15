// Position logic on top of ctc-align: keeps "the last word the reciter
// finished" as audio windows arrive, and reports each newly reached word with
// how well the audio fitted it.
import { align, buildGraph, frameScores, greedyWords } from './ctc-align.mjs';

export const FRAME_SECONDS = 0.08;

export class Follower {
  /**
   * @param vocabulary from createVocabulary
   * @param {string[]} skeletons bare-letter text per token id
   * @param {boolean[]} wordStart token begins a word
   */
  constructor(vocabulary, skeletons, wordStart, options = {}) {
    this.vocabulary = vocabulary;
    this.skeletons = skeletons;
    this.wordStart = wordStart;
    this.back = options.back ?? 28;
    this.ahead = options.ahead ?? 14;
    this.voicedShare = options.voicedShare ?? 0.08;
    this.base = 0;                 // absolute ordinal of forms[0]
    this.forms = [];
    this.position = -1;            // absolute ordinal of the last finished word
    this.backVotes = 0;
    this.backTarget = null;
    this.graphKey = '';
    this.graph = null;
  }

  /** Accepted spellings for a run of words starting at absolute ordinal `base`. */
  setWords(base, forms) { this.base = base; this.forms = forms; this.graphKey = ''; }
  /** The reciter is about to say the word after `ordinal`. */
  setPosition(ordinal) { this.position = ordinal; this.backVotes = 0; this.backTarget = null; }
  get loadedEnd() { return this.base + this.forms.length; }

  /**
   * @param {Float32Array} logProbs [frames * vocabularySize] for one window
   * @param {number} frames
   * @param {number} windowEnd seconds of audio heard so far
   * @returns {{ reached: {ordinal:number, time:number, fit:number, emitted:number, heard:string[]}[], position:number, inside:number|null, insideFraction:number, voiced:boolean, wentBack:boolean }}
   */
  update(logProbs, frames, windowEnd) {
    const scores = frameScores(this.vocabulary, logProbs, frames);
    // Follow only while someone is speaking: a silent tail carries no evidence.
    const recent = Math.min(frames, Math.round(1 / FRAME_SECONDS));
    let spoken = 0;
    for (let t = frames - recent; t < frames; t += 1) if (this.vocabulary.tokenSkeleton[scores.bestToken[t]] >= 0) spoken += 1;
    const voiced = recent > 0 && spoken / recent > this.voicedShare;
    const idle = { reached: [], position: this.position, inside: null, insideFraction: 0, voiced, wentBack: false };
    if (!voiced || !this.forms.length) return idle;

    const first = Math.max(this.base, this.position + 1 - this.back);
    const last = Math.min(this.loadedEnd, this.position + 1 + this.ahead);
    if (last <= first) return idle;
    const key = `${first}:${last}`;
    if (key !== this.graphKey) { this.graph = buildGraph(this.vocabulary, this.forms.slice(first - this.base, last - this.base)); this.graphKey = key; }
    const result = align(this.vocabulary, this.graph, scores, { prefer: this.position + 1 - first, pull: 0.02 });
    const done = first + result.completed;       // absolute ordinal of the last finished word
    const windowStart = windowEnd - frames * FRAME_SECONDS;
    const describe = (ordinal) => {
      const item = result.evidence.get(ordinal - first);
      if (!item) return { ordinal, time: windowEnd, fit: 0, emitted: 0, heard: [] };
      const count = item.last - item.first + 1;
      return {
        ordinal,
        time: windowStart + (item.last + 1) * FRAME_SECONDS,
        // 0 = the expected word is exactly what the model heard; more negative = worse.
        fit: (item.fit - item.bestFit) / count,
        emitted: item.emitted,
        heard: greedyWords(this.vocabulary, scores, this.skeletons, this.wordStart, item.first, item.last),
      };
    };
    const out = { reached: [], position: this.position, inside: result.insideWord == null ? null : first + result.insideWord, insideFraction: result.insideFraction, voiced, wentBack: false,
      evidence: (ordinal) => (result.evidence.has(ordinal - first) ? describe(ordinal) : null) };
    if (done > this.position) {
      for (let ordinal = this.position + 1; ordinal <= done; ordinal += 1) out.reached.push(describe(ordinal));
      this.position = done; this.backVotes = 0; this.backTarget = null;
    } else if (done < this.position - 1) {
      // Going back (a re-read) must be seen twice running before it is believed.
      this.backVotes = this.backTarget !== null && Math.abs(this.backTarget - done) <= 2 ? this.backVotes + 1 : 1;
      this.backTarget = done;
      if (this.backVotes >= 2) {
        out.reached.push(describe(done)); out.wentBack = true;
        this.position = done; this.backVotes = 0; this.backTarget = null;
      }
    } else { this.backVotes = 0; this.backTarget = null; }
    out.position = this.position;
    return out;
  }
}

// Same letters-only reduction the reader applies to Quran words
// (normalizeArabic in @hifz/recitation-core); a test keeps the two equal.
const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const NOT_LETTERS = /[^ء-غف-يٮ-ٯٱ-ۓۺ-ۼ]/g;
export function bareLetters(text) {
  return text.replace(/ۧ/g, 'ي').replace(/ۨ/g, 'ن').normalize('NFKC')
    .replace(MARKS, '').replace(/ـ/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ی/g, 'ي').replace(/ک/g, 'ك')
    .replace(/ءا/g, 'ا').replace(NOT_LETTERS, '');
}

/** tokens.txt ("token<TAB or space>id" per line, blank last) -> skeleton vocabulary inputs. */
export function parseTokens(text) {
  const tokens = text.split(/\r?\n/).filter(Boolean).map((line) => line.replace(/[\t ]\d+$/, ''));
  const blank = tokens.length - 1;
  return {
    skeletons: tokens.map((token, id) => (id === blank ? '' : bareLetters(token.replace(/▁/g, '')))),
    wordStart: tokens.map((token) => token.startsWith('▁')),
  };
}

/**
 * Turns the follower's word-by-word findings into the partial/final
 * transcripts the reader already understands. A word the audio fits is
 * reported as the expected word; a word it does not fit is reported as what
 * the model actually heard there (possibly nothing, for a skipped word), so
 * the reader's existing rules decide whether to stop the reciter.
 */
export class FollowSession {
  constructor(follower, options = {}) {
    this.follower = follower;
    this.settleSeconds = options.settleSeconds ?? 0.9;   // a word is judged once this much audio follows it
    this.fitThreshold = options.fitThreshold ?? -2.2;    // below this the audio does not say the expected word
    this.finalWords = options.finalWords ?? 5;
    this.pauseUpdates = options.pauseUpdates ?? 2;
    this.utterance = 0;
    this.words = [];              // current utterance: { ordinal, time, fit, heard, settled }
    this.lastText = null;
    this.quiet = 0;
    this.freeText = '';
  }

  canonical(ordinal) { return this.follower.forms[ordinal - this.follower.base]?.[0] ?? ''; }
  wordText(word) { return word.settled && word.fit < this.fitThreshold ? word.heard.join(' ') : this.canonical(word.ordinal); }
  text(words) { return words.map((word) => this.wordText(word)).filter(Boolean).join(' '); }

  emit(results, words, isFinal) {
    const text = this.text(words);
    if (isFinal) {
      if (words.length) results.push({ text, isFinal: true, utteranceId: this.utterance, words: words.map((word) => ({ ordinal: word.ordinal, fit: Number(word.fit.toFixed(2)) })) });
      this.utterance += 1; this.lastText = null;
    } else if (text !== this.lastText) { results.push({ text, isFinal: false, utteranceId: this.utterance }); this.lastText = text; }
  }

  /** One audio window. Returns transcripts to deliver, oldest first. */
  update(logProbs, frames, windowEnd) {
    const results = [];
    if (!this.follower.forms.length) return { results, update: null };
    const update = this.follower.update(logProbs, frames, windowEnd);
    if (update.wentBack && this.words.length) {
      // A re-read starts a new phrase; what was heard so far stands.
      for (const word of this.words) word.settled = true;
      this.emit(results, this.words, true); this.words = [];
    }
    for (const item of update.reached) this.words.push({ ...item, settled: false });
    // Re-judge words that are still inside the window with the newest alignment.
    for (const word of this.words) {
      if (word.settled) continue;
      const fresh = update.evidence?.(word.ordinal);
      if (fresh) { word.fit = fresh.fit; word.heard = fresh.heard; word.time = fresh.time; }
      if (windowEnd - word.time >= this.settleSeconds || !fresh) word.settled = true;
    }
    this.quiet = update.voiced ? 0 : this.quiet + 1;
    const paused = this.quiet >= this.pauseUpdates;
    if (paused) for (const word of this.words) word.settled = true;
    const settled = this.words.findIndex((word) => !word.settled);
    const ready = settled < 0 ? this.words.length : settled;
    if (ready && (paused || ready >= this.finalWords)) {
      this.emit(results, this.words.slice(0, ready), true);
      this.words = this.words.slice(ready);
    }
    if (this.words.length) this.emit(results, this.words, false);
    return { results, update };
  }

  /** Recitation stopped: everything heard so far is final. */
  finish() {
    const results = [];
    for (const word of this.words) word.settled = true;
    this.emit(results, this.words, true); this.words = [];
    return results;
  }
}
