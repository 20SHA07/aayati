// Where the reciter probably is right now. A word is only confirmed once the
// model has committed to it, well after it was said, so the highlight runs on
// at the reciter's own pace until the audio catches up. Display only: nothing
// here judges a word.

/** The pace must be this far past a word's likely end before moving off it. */
const STRETCH = 1.4;
const DEFAULT_SECONDS_PER_LETTER = 0.14;

/**
 * Seconds per letter over the last words that were heard.
 * @param {Map<number, number>} done ordinal -> audio time the word was said
 * @param {number} position last confirmed word
 * @param {(ordinal: number) => number} letters
 */
export function pace(done, position, letters) {
  let first = null, last = null;
  for (let i = position; i > position - 10; i -= 1) if (done.has(i)) { last ??= i; first = i; }
  if (first === null || last - first < 2) return DEFAULT_SECONDS_PER_LETTER;
  let count = 0;
  for (let i = first + 1; i <= last; i += 1) count += letters(i);
  return Math.min(0.6, Math.max(0.05, (done.get(last) - done.get(first)) / count));
}

/**
 * @param {object} state
 * @param {Map<number, number>} state.done
 * @param {number} state.position last confirmed word
 * @param {(ordinal: number) => number} state.letters
 * @param {number} state.now audio seconds heard
 * @param {boolean} state.quiet the reciter has paused: do not run on
 * @param {number} state.delay seconds this update took to compute
 * @returns {{ ordinal: number, dueIn: number | null }} the word to highlight,
 *   and in how many seconds to move to the one after it
 */
export function cursorAt({ done, position, letters, now, quiet, delay }) {
  const next = position + 1;
  if (!done.has(position)) return { ordinal: next, dueIn: null };
  const due = done.get(position) + pace(done, position, letters) * STRETCH * letters(next);
  if (due <= now) return { ordinal: next + 1, dueIn: null };
  return { ordinal: next, dueIn: quiet ? null : Math.max(0, due - now - delay) };
}
