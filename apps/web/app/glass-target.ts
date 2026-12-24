export type GlassWord = { active: boolean; waiting: boolean; hidden: boolean; drawing: boolean };

/** How far back from the next word the last revealed one is looked for. */
const LOOK_BACK = 3;
/** Words can appear this far ahead of the confirmed place. */
const LOOK_AHEAD = 12;
/** How long the glass waits for the voice to catch up before it goes back. */
export const SETTLE_MS = 1200;

/**
 * Which word the glass sits on: a word held for a mistake first, then the word
 * whose letters are appearing, then the current word. While the page is hidden
 * the current word is still to come, so the glass stays on the last one shown.
 */
export function glassTarget(words: GlassWord[]): number {
  const waiting = words.findIndex((word) => word.waiting);
  if (waiting >= 0) return waiting;
  const active = words.findIndex((word) => word.active);
  const drawing = words.findLastIndex((word) => word.drawing);
  if (drawing >= 0 && (active < 0 || drawing >= active - LOOK_BACK && drawing <= active + LOOK_AHEAD)) return drawing;
  for (let index = active; index >= 0 && index >= active - LOOK_BACK; index -= 1) if (!words[index].hidden) return index;
  return active;
}

/** Words appear a little ahead of the confirmed place; the glass must not hop back to it between two of them. */
export function staysAhead(words: GlassWord[], at: number, target: number, restedMs: number): boolean {
  return at > target && at - target <= LOOK_AHEAD && !words[target]?.waiting && !words[at]?.hidden && restedMs < SETTLE_MS;
}
