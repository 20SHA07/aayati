// What to show right now. The follower judges words over several seconds of
// audio, which is slow; this reads only the newest seconds, between those
// updates, to find the word being said. Display only: nothing here credits or
// judges a word, and the follower's own place always wins.
import { align, buildGraph, frameScores, greedyWords } from './ctc-align.mjs';
import { FRAME_SECONDS, soundsLike } from './follow-tracker.mjs';

export class Lead {
  /** @param {{ minFit?: number, back?: number, ahead?: number, reach?: number }} options */
  constructor(vocabulary, skeletons, wordStart, options = {}) {
    this.vocabulary = vocabulary; this.skeletons = skeletons; this.wordStart = wordStart;
    this.minFit = options.minFit ?? -1.5;
    this.back = options.back ?? 10;      // words already said that the window may still hold
    this.ahead = options.ahead ?? 3;     // words past the newest one shown that one look may add
    this.reach = options.reach ?? 8;     // never further than this past the follower
    this.words = new Map();              // ordinal -> [[audio seconds, share of letters]], words past the follower
    this.graphKey = '';
  }

  reset() { this.words.clear(); this.graphKey = ''; }

  /** The newest word heard, or `position` when nothing past it was. */
  front(position) { let front = position; while (this.words.has(front + 1)) front += 1; return front; }

  /**
   * @param {{ base: number, forms: string[][], position: number, heardUntil: number | null }} follower
   * @returns {{ ordinal: number, marks: number[][] }[]} words past the follower heard so far, in order
   */
  update(follower, logProbs, frames, windowEnd) {
    const { base, forms, position } = follower;
    for (const ordinal of [...this.words.keys()]) if (ordinal <= position || ordinal > position + this.reach) this.words.delete(ordinal);
    const front = this.front(position);
    const first = Math.max(base, position + 1 - this.back);
    const last = Math.min(base + forms.length, position + 1 + this.reach, front + 1 + this.ahead);
    if (last <= position + 1) return [];
    const key = `${base}:${first}:${last}`;
    if (key !== this.graphKey) { this.graph = buildGraph(this.vocabulary, forms.slice(first - base, last - base)); this.graphKey = key; }
    const scores = frameScores(this.vocabulary, logProbs, frames);
    const { evidence } = align(this.vocabulary, this.graph, scores, { prefer: front + 1 - first, pull: 0.02 });
    const start = windowEnd - frames * FRAME_SECONDS;
    // Audio that was already credited to an earlier word cannot be a new one.
    let after = follower.heardUntil === null ? -Infinity : follower.heardUntil - 0.25;
    for (let ordinal = position + 1; ordinal < last; ordinal += 1) {
      const item = evidence.get(ordinal - first);
      const known = this.words.get(ordinal);
      const marks = item ? item.marks.map(([t, share]) => [start + (t + 0.5) * FRAME_SECONDS, share]) : [];
      const heard = item && marks.length ? greedyWords(this.vocabulary, scores, this.skeletons, this.wordStart, item.first, item.last).join('') : '';
      const supported = heard.length >= 2 && marks[0][0] > after && (item.fit - item.bestFit) / (item.last - item.first + 1) >= this.minFit && soundsLike(heard, forms[ordinal - base] ?? []);
      if (supported) {
        // The window can open in the middle of a word: keep the fuller reading.
        if (!known || (marks.at(-1)[1] >= known.at(-1)[1] && marks[0][0] <= known[0][0] + 0.2)) this.words.set(ordinal, marks);
      } else if (!known) break;              // only an unbroken run of words that were heard
      after = this.words.get(ordinal)[0][0];
    }
    return this.said(position);
  }

  said(position) {
    const out = [];
    for (let ordinal = position + 1; this.words.has(ordinal); ordinal += 1) out.push({ ordinal, marks: this.words.get(ordinal) });
    return out;
  }
}
