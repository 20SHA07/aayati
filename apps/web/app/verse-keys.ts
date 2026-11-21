// Word numbers (0-based, whole Quran) to chapter:verse:word references, and the
// plain-language note shown when a reciter jumps ahead.
import { VERSE_WORD_COUNTS } from '@hifz/recitation-core';

/** "chapter:verse:word" (1-based) for a word's ordinal, or null when out of range. */
export function wordKeyAt(ordinal: number): string | null {
  if (!Number.isInteger(ordinal) || ordinal < 0) return null;
  let rest = ordinal;
  for (let chapter = 0; chapter < VERSE_WORD_COUNTS.length; chapter += 1) {
    const verses = VERSE_WORD_COUNTS[chapter];
    for (let verse = 0; verse < verses.length; verse += 1) {
      if (rest < verses[verse]) return `${chapter + 1}:${verse + 1}:${rest + 1}`;
      rest -= verses[verse];
    }
  }
  return null;
}

/** What to tell the reciter when audio belongs `start` while the reader expected `here`. */
export function jumpNote(here: number, start: number): string | null {
  const from = wordKeyAt(here), to = wordKeyAt(start);
  if (!from || !to || start <= here) return null;
  const words = start - here;
  const [fromChapter, fromVerse] = from.split(':'), [toChapter, toVerse] = to.split(':');
  const where = fromChapter === toChapter && fromVerse === toVerse ? `${toChapter}:${toVerse}` : `${fromChapter}:${fromVerse} to ${toChapter}:${toVerse}`;
  return `You jumped ahead: ${words} word${words === 1 ? '' : 's'} (${where}) were not recited. Go back to continue from there.`;
}
