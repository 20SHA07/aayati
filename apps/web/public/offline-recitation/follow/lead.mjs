// What to show right now. The follower judges words over several seconds of
// audio, which is slow; this reads only the newest seconds, between those
// updates, to find the word being said. For display: nothing here judges a word,
// and the follower's own place always wins. Only `full` counts for more: the next
// word, read exactly and to its end, is credited if the reciter then stops.
import { align, buildGraph, frameScores, greedyWords } from './ctc-align.mjs';
import { FRAME_SECONDS, soundsLike } from './follow-tracker.mjs';

/** The longer of the two is the other with one letter added. */
function oneLetterApart(a, b) {
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  if (long.length !== short.length + 1) return false;
  let at = 0; while (at < short.length && long[at] === short[at]) at += 1;
  return long.slice(at + 1) === short.slice(at);
}

export class Lead {
  /** @param {{ minFit?: number, back?: number, ahead?: number, reach?: number }} options */
  constructor(vocabulary, skeletons, wordStart, options = {}) {
    this.vocabulary = vocabulary; this.skeletons = skeletons; this.wordStart = wordStart;
    this.minFit = options.minFit ?? -1.5;
    this.back = options.back ?? 10;      // words already said that the window may still hold
    this.ahead = options.ahead ?? 3;     // words past the newest one shown that one look may add
    this.reach = options.reach ?? 8;     // never further than this past the follower
    this.clearFit = options.clearFit ?? -0.5;   // how well one letter, and the word before it, must fit
    this.words = new Map();              // ordinal -> [[audio seconds, share of letters]], words past the follower
    this.full = null;                    // the word after the follower's place, when one look read all of it
    this.graphKey = '';
  }

  reset() { this.words.clear(); this.full = null; this.graphKey = ''; }

  /** The newest word heard, or `position` when nothing past it was. */
  front(position) { let front = position; while (this.words.has(front + 1)) front += 1; return front; }

  /**
   * @param {{ base: number, forms: string[][], position: number, heardUntil: number | null }} follower
   * @returns {{ ordinal: number, marks: number[][] }[]} words past the follower heard so far, in order
   */
  update(follower, logProbs, frames, windowEnd) {
    const { base, forms, position } = follower;
    for (const ordinal of [...this.words.keys()]) if (ordinal <= position || ordinal > position + this.reach) this.words.delete(ordinal);
    if (this.full && this.full.ordinal !== position + 1) this.full = null;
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
    const reading = (item) => (item ? greedyWords(this.vocabulary, scores, this.skeletons, this.wordStart, item.first, item.last).join('') : '');
    const fitOf = (item) => (item.fit - item.bestFit) / (item.last - item.first + 1);
    // The first letter alone is enough to start a word, but only right after a
    // word that is clearly heard in the same audio: on its own, one letter
    // matches almost anything.
    const opens = (ordinal, item, heard, marks) => {
      const before = evidence.get(ordinal - 1 - first);
      const said = reading(before);
      return heard.length === 1 && marks.at(-1)[1] < 1 && fitOf(item) >= this.clearFit && (forms[ordinal - base] ?? []).some((form) => form.startsWith(heard))
        && said.length >= 2 && fitOf(before) >= this.clearFit && soundsLike(said, forms[ordinal - 1 - base] ?? []);
    };
    const clear = (ordinal, letters) => {
      const item = evidence.get(ordinal - first); const heard = reading(item);
      return heard.length >= letters && fitOf(item) >= this.clearFit && soundsLike(heard, forms[ordinal - base] ?? []);
    };
    // One letter too many or too few in a word ("wa-la" for "la") is the model's own
    // slip when the word after it is heard clearly: without this, that one word
    // would hide every word after it until the follower had judged it.
    const slipped = (ordinal, heard) => heard.length > 0 && ordinal + 1 < last && clear(ordinal + 1, 3) && (forms[ordinal - base] ?? []).some((form) => oneLetterApart(heard, form));
    // A held ending runs into the next word's time. When the word before is heard
    // in this same audio, ahead of this one, the audio is not being used twice.
    const follows = (ordinal, item) => ordinal > first && clear(ordinal - 1, 2) && evidence.get(ordinal - 1 - first).last < item.first;
    for (let ordinal = position + 1; ordinal < last; ordinal += 1) {
      const item = evidence.get(ordinal - first);
      const known = this.words.get(ordinal);
      const marks = item ? item.marks.map(([t, share]) => [start + (t + 0.5) * FRAME_SECONDS, share]) : [];
      const heard = marks.length ? reading(item) : '';
      const supported = marks.length > 0 && (marks[0][0] > after || follows(ordinal, item)) && ((heard.length >= 2 && fitOf(item) >= this.minFit && soundsLike(heard, forms[ordinal - base] ?? [])) || opens(ordinal, item, heard, marks) || slipped(ordinal, heard));
      if (ordinal === position + 1 && supported && marks[0][0] > after && marks.at(-1)[1] === 1 && fitOf(item) >= this.clearFit && (forms[ordinal - base] ?? []).includes(heard)) {
        const count = item.last - item.first + 1;
        this.full = { ordinal, time: start + (item.last + 1) * FRAME_SECONDS, fit: fitOf(item), sure: item.bestFit / count, worst: item.worst, heard: [heard] };
      }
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
