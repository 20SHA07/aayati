// Shows a hidden word letter by letter as it is recited.
//
// The follow engine reports, for each word, when the model committed to each
// part of it (`marks`: audio seconds and the share of the word's letters said
// by then). The clock here is the voice's own: letters whose sound has already
// passed are shown at once, and the rest of a word that is being said follows
// at the reciter's pace. A word with nothing heard of it is never shown.
//
// Pure logic with no DOM or timers: the reader calls `advance` from an
// animation frame and applies the fractions it returns.

/** [audio seconds, share of the word's letters said by then] */
export type LetterMark = [number, number];
export interface LetterWord { ordinal: number; done: boolean; marks: LetterMark[]; letters?: number }
/** `now`: where the voice is when the message arrives; `pace`: the reciter's seconds per letter. */
export interface LetterMessage { end: number; now?: number; pace?: number; words: LetterWord[] }
export interface LetterFrame {
  /** Words whose revealed share grew, with the new share (0..1). */
  changes: Array<{ ordinal: number; fraction: number }>;
  /** Completed words whose letters have all been shown: show them normally now. */
  released: number[];
  /** True while there is more to play, so the caller keeps its animation going. */
  active: boolean;
}

export const LETTER_TUNING = Object.freeze({
  // The letters of one heard part are spread at the reciter's pace, within these limits.
  paceSeconds: 0.14, minPartSeconds: 0.08, maxPartSeconds: 1,
  // Of a word that is only partly heard yet, how much of the rest may follow at that pace.
  ahead: 0.5,
  // That rest is approached ever more slowly, for this many times its usual length.
  stretch: 12,
  // A completed word is never held back longer than this (wall-clock seconds).
  holdSeconds: 5,
});

interface Segment { from: number; to: number; shareFrom: number; shareTo: number; open?: boolean }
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
    const pace = message.pace ?? LETTER_TUNING.paceSeconds;
    const span = (letters: number) => Math.min(LETTER_TUNING.maxPartSeconds, Math.max(LETTER_TUNING.minPartSeconds, letters * pace));
    words.forEach((word, index) => {
      const count = word.letters ?? 4;
      const segments: Segment[] = [];
      let before = 0;
      word.marks.forEach(([time, share], j) => {
        const next = j + 1 < word.marks.length ? word.marks[j + 1][0] : words[index + 1]?.marks[0][0] ?? Number.POSITIVE_INFINITY;
        const to = Math.max(time + 0.05, Math.min(next, time + span((share - before) * count)));
        segments.push({ from: time, to, shareFrom: before, shareTo: share });
        before = share;
      });
      const last = segments[segments.length - 1];
      // A completed word ends with all of its letters.
      if (word.done) last.shareTo = 1;
      else if (before < 1) segments.push({ from: last.to, to: last.to + span((1 - before) * LETTER_TUNING.ahead * count), shareFrom: before, shareTo: before + (1 - before) * LETTER_TUNING.ahead, open: true });
      const known = this.words.get(word.ordinal);
      this.words.set(word.ordinal, { done: word.done || known?.done === true, segments, shown: known?.shown ?? 0, age: known?.age ?? 0 });
      const end = segments[segments.length - 1];
      this.latest = Math.max(this.latest, end.open ? end.from + LETTER_TUNING.stretch * (end.to - end.from) : end.to);
    });
    if (words.length) this.clock = Math.max(this.clock, message.now ?? message.end);
  }

  advance(seconds: number): LetterFrame {
    const frame: LetterFrame = { changes: [], released: [], active: false };
    if (!this.words.size) return frame;
    this.clock += seconds;

    for (const [ordinal, word] of [...this.words]) {
      word.age += seconds;
      let share = 0;
      for (const segment of word.segments) {
        if (this.clock <= segment.from) continue;        // not started: the segment before it holds the share so far
        const passed = (this.clock - segment.from) / (segment.to - segment.from);
        // A stretched word (a long madd) slows down instead of stopping.
        const progress = segment.open ? passed / (1 + passed) : Math.min(1, passed);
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

// followSeconds: how closely the screen trails its target. fullWordSeconds: no
// word sweeps in faster than this, however late it arrives. lead: how much of a
// word must be on screen before the next one starts. maxStepSeconds: a slow
// frame moves the sweep by no more than this, so it never jumps; nor does any
// frame add more than maxStep of a word.
// maxFrameSeconds: the longest frame made up for in full. maxWaiting: words that
// may still be sweeping in; older ones are finished at once.
export const GLIDE_TUNING = Object.freeze({ maxFrameSeconds: 0.5, maxWaiting: 5, followSeconds: 0.06, fullWordSeconds: 0.18, lead: 0.6, maxStepSeconds: 0.034, maxStep: 0.2 });

/**
 * What is really on screen for each word, moving smoothly toward what should
 * be. Words that arrive together sweep in one after another, in reading order.
 */
export class WordGlide {
  private edges = new Map<string, { order: number; shown: number; target: number }>();
  private lastFrame = 0;

  reset(): void { this.edges.clear(); }
  shown(key: string): number | null { return this.edges.get(key)?.shown ?? null; }
  forget(key: string): void { this.edges.delete(key); }
  /** Ask for this share (0..1) of the word's width; it never shrinks. */
  aim(key: string, order: number, share: number): void {
    const edge = this.edges.get(key);
    if (!edge) this.edges.set(key, { order, shown: 0, target: Math.min(1, share) });
    else edge.target = Math.max(edge.target, Math.min(1, share));
  }
  /**
   * One screen frame. A single slow frame must not make a word jump, but on a
   * screen that stays slow (a page out of view may get one frame a second) every
   * frame's full time counts: otherwise the words fall ever further behind.
   */
  step(seconds: number): { changes: Array<{ key: string; shown: number }>; moving: boolean } {
    const steady = Math.min(seconds, this.lastFrame, GLIDE_TUNING.maxFrameSeconds);
    if (seconds > 0) this.lastFrame = seconds;
    const total = Math.max(steady, Math.min(seconds, GLIDE_TUNING.maxStepSeconds));
    const parts = Math.max(1, Math.ceil(total / GLIDE_TUNING.maxStepSeconds - 1e-9));
    const shown = new Map<string, number>();
    const late = [...this.edges].filter(([, edge]) => edge.shown < edge.target).sort((a, b) => a[1].order - b[1].order).slice(0, -GLIDE_TUNING.maxWaiting);
    for (const [key, edge] of late) { edge.shown = edge.target; shown.set(key, edge.shown); }
    let moving = false;
    for (let part = 0; part < parts; part += 1) {
      const result = this.glide(total / parts);
      moving = result.moving;
      for (const change of result.changes) shown.set(change.key, change.shown);
      if (!moving) break;
    }
    return { changes: [...shown].map(([key, value]) => ({ key, shown: value })), moving };
  }
  private glide(dt: number): { changes: Array<{ key: string; shown: number }>; moving: boolean } {
    const waiting = [...this.edges].filter(([, edge]) => edge.shown < edge.target).sort((a, b) => a[1].order - b[1].order);
    // Two or more words behind: catch up faster, still one after another.
    const behind = waiting.reduce((sum, [, edge]) => sum + edge.target - edge.shown, 0);
    const most = Math.min(GLIDE_TUNING.maxStep, (dt / GLIDE_TUNING.fullWordSeconds) * Math.max(1, behind / 2));
    const ease = 1 - Math.exp(-dt / GLIDE_TUNING.followSeconds);
    const changes: Array<{ key: string; shown: number }> = [];
    let moving = false;
    for (const [key, edge] of waiting) {
      edge.shown += Math.min(most, (edge.target - edge.shown) * ease);
      if (edge.target - edge.shown < 0.004) edge.shown = edge.target; else moving = true;
      changes.push({ key, shown: edge.shown });
      if (edge.shown < edge.target && edge.shown < GLIDE_TUNING.lead) break;
    }
    return { changes, moving: moving || waiting.length > changes.length };
  }
}
