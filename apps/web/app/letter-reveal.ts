// Shows a hidden word letter by letter as it is recited.
//
// The follow engine reports, for each word, when the model committed to each
// part of it (`marks`: audio seconds and the share of the word's letters said
// by then). That arrives about a second after the sound and in bursts, so it
// is replayed here on a clock of its own: at the reciter's pace, catching up
// when it falls behind, and never ahead of what the engine has heard.
//
// Pure logic with no DOM or timers: the reader calls `advance` from an
// animation frame and applies the fractions it returns.

/** [audio seconds, share of the word's letters said by then] */
export type LetterMark = [number, number];
export interface LetterWord { ordinal: number; done: boolean; marks: LetterMark[] }
export interface LetterMessage { end: number; words: LetterWord[] }
export interface LetterFrame {
  /** Words whose revealed share grew, with the new share (0..1). */
  changes: Array<{ ordinal: number; fraction: number }>;
  /** Completed words whose letters have all been shown: show them normally now. */
  released: number[];
  /** True while there is more to play, so the caller keeps its animation going. */
  active: boolean;
}

export const LETTER_TUNING = Object.freeze({
  // A token's letters are spread from when it began to when the next began, at most this long.
  tokenSeconds: 0.8,
  // ...or this long when nothing after it is known yet.
  lastTokenSeconds: 0.45,
  // Behind by more than this, play faster (up to maxRate) to catch up.
  catchUpSeconds: 0.8, catchUpGain: 1.5, maxRate: 4,
  // A completed word is never held back longer than this (wall-clock seconds).
  holdSeconds: 5,
  // Silent stretches are skipped once the next sound is this close.
  gapSeconds: 0.06,
});

interface Segment { from: number; to: number; shareFrom: number; shareTo: number }
interface Tracked { done: boolean; segments: Segment[]; shown: number; age: number }

export class LetterReveal {
  private words = new Map<number, Tracked>();
  private finished = new Set<number>();
  private clock = Number.NEGATIVE_INFINITY;
  private latest = Number.NEGATIVE_INFINITY;

  reset(): void { this.words.clear(); this.finished.clear(); this.clock = Number.NEGATIVE_INFINITY; this.latest = Number.NEGATIVE_INFINITY; }

  /** A completed word still showing its letters: the reader keeps it hidden. */
  holds(ordinal: number): boolean {
    const word = this.words.get(ordinal);
    return word !== undefined && word.done;
  }
  /** The share of a word's letters to show right now, or null if it is not tracked. */
  shown(ordinal: number): number | null { return this.words.get(ordinal)?.shown ?? null; }
  get active(): boolean { return this.words.size > 0; }

  accept(message: LetterMessage): void {
    const words = [...message.words].filter((word) => word.marks.length > 0 && !this.finished.has(word.ordinal)).sort((a, b) => a.ordinal - b.ordinal);
    const caughtUp = this.clock >= this.latest;
    let earliest = Number.POSITIVE_INFINITY;
    words.forEach((word, index) => {
      const segments: Segment[] = [];
      let before = 0;
      word.marks.forEach(([time, share], j) => {
        const next = j + 1 < word.marks.length ? word.marks[j + 1][0] : words.slice(index + 1).find((other) => other.marks.length)?.marks[0][0];
        const to = next === undefined ? time + LETTER_TUNING.lastTokenSeconds : Math.min(next, time + LETTER_TUNING.tokenSeconds);
        segments.push({ from: time, to: Math.max(to, time + 0.05), shareFrom: before, shareTo: share });
        before = share;
      });
      // A completed word ends with all of its letters.
      if (word.done) segments[segments.length - 1].shareTo = 1;
      const known = this.words.get(word.ordinal);
      this.words.set(word.ordinal, { done: word.done || known?.done === true, segments, shown: known?.shown ?? 0, age: known?.age ?? 0 });
      earliest = Math.min(earliest, segments[0].from);
      this.latest = Math.max(this.latest, segments[segments.length - 1].to);
    });
    // Idle until now: start at this speech rather than replaying the quiet before it.
    if (words.length && (caughtUp || this.clock === Number.NEGATIVE_INFINITY)) this.clock = Math.max(this.clock === Number.NEGATIVE_INFINITY ? earliest - 0.05 : this.clock, earliest - 0.05);
  }

  advance(seconds: number): LetterFrame {
    const frame: LetterFrame = { changes: [], released: [], active: false };
    if (!this.words.size) return frame;
    const backlog = this.latest - this.clock;
    const rate = Math.min(LETTER_TUNING.maxRate, 1 + Math.max(0, backlog - LETTER_TUNING.catchUpSeconds) * LETTER_TUNING.catchUpGain);
    this.clock = Math.min(this.latest, this.clock + seconds * rate);
    // Skip a silent stretch: jump to just before the next sound.
    let activeNow = false, nextFrom = Number.POSITIVE_INFINITY;
    for (const word of this.words.values()) for (const segment of word.segments) {
      if (segment.from <= this.clock && this.clock < segment.to) activeNow = true;
      else if (segment.from > this.clock && segment.from < nextFrom) nextFrom = segment.from;
    }
    if (!activeNow && nextFrom <= this.latest && nextFrom - this.clock > LETTER_TUNING.gapSeconds) this.clock = nextFrom - LETTER_TUNING.gapSeconds;

    for (const [ordinal, word] of [...this.words]) {
      word.age += seconds;
      let share = 0;
      for (const segment of word.segments) {
        if (this.clock <= segment.from) continue;        // not started: the segment before it holds the share so far
        const progress = Math.min(1, (this.clock - segment.from) / (segment.to - segment.from));
        share = Math.max(share, segment.shareFrom + (segment.shareTo - segment.shareFrom) * progress);
      }
      if (word.done && word.age >= LETTER_TUNING.holdSeconds) share = 1;
      if (share > word.shown + 1e-4) { word.shown = Math.min(1, share); frame.changes.push({ ordinal, fraction: word.shown }); }
      if (word.done && word.shown >= 0.9995) {
        this.words.delete(ordinal); this.finished.add(ordinal); frame.released.push(ordinal);
        if (this.finished.size > 400) this.finished.delete(this.finished.values().next().value as number);
      }
    }
    // Keep going while there is speech left to play or a completed word waiting to be released.
    frame.active = this.clock < this.latest || [...this.words.values()].some((word) => word.done);
    return frame;
  }
}

// Rough widths of Arabic letters in a Quran font, so that a share of the
// letters becomes a share of the word's width.
const NARROW = new Set([...'اأإآٱءل']);
const SHORT = new Set([...'دذرزو']);
const WIDE = new Set([...'سشصض']);
const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;
const letterWeight = (letter: string) => (NARROW.has(letter) ? 0.45 : SHORT.has(letter) ? 0.6 : WIDE.has(letter) ? 1.5 : 1);

/** Width share (0..1, measured from the start of the word) after `share` of its letters. */
export function letterEdge(text: string, share: number): number {
  const letters = [...text.replace(MARKS, '')];
  if (!letters.length) return share <= 0 ? 0 : 1;
  const clamped = Math.min(1, Math.max(0, share));
  const weights = letters.map(letterWeight);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const position = clamped * letters.length;
  const whole = Math.min(letters.length, Math.floor(position));
  let edge = 0;
  for (let i = 0; i < whole; i += 1) edge += weights[i];
  if (whole < letters.length) edge += (position - whole) * weights[whole];
  return Math.min(1, edge / total);
}
