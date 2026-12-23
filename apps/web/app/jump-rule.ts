/** Words that must be heard at the new place before the reader moves there unasked. */
const MIN_WORDS = 3;
/** The search can miss the first word or two of a verse. */
const VERSE_START_WORDS = 3;

/**
 * Whether to follow a reciter to a new place without asking. Only when they
 * plainly began something else: a verse, from its start, in another surah.
 * Words skipped within a surah, and drifting mid-verse into a similar verse
 * elsewhere, are the mistakes a memorizer wants to hear about, so those ask.
 */
export function movesByItself(jump: { hereKey: string | null; heardKey: string; words: number; practicing: boolean }): boolean {
  if (jump.practicing || !jump.hereKey || jump.words < MIN_WORDS) return false;
  const [chapter, , word] = jump.heardKey.split(':').map(Number);
  return chapter !== Number(jump.hereKey.split(':')[0]) && word <= VERSE_START_WORDS;
}
