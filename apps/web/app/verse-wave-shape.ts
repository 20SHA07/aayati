export type WaveState = 'ahead' | 'said' | 'now' | 'review';
export type WaveWord = { text: string; state: WaveState };
export type WaveBar = { height: number; state: WaveState };

export const WAVE_BARS = 24;

/** How long a word is to say: its letters, with room for a long vowel written above the line and for a madd. */
export function wordLength(text: string): number {
  const letters = text.match(/[\u0621-\u064a\u0671]/g)?.length ?? 0;
  const drawnOut = text.match(/[\u0653\u0670]/g)?.length ?? 0;
  return Math.max(1, letters + drawnOut);
}

/** Splits a verse's text into its words; pause signs standing alone are not words. */
export function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter((part) => /[\u0621-\u064a\u0671]/.test(part));
}

/**
 * One bar for each word. A verse longer than the wave shares its words out
 * evenly, and a bar then counts as said only when all of its words are.
 */
export function verseWave(words: WaveWord[], most = WAVE_BARS): WaveBar[] {
  const count = Math.min(words.length, most);
  const groups = Array.from({ length: count }, (_, index) => words.slice(Math.floor(index * words.length / count), Math.floor((index + 1) * words.length / count)));
  const lengths = groups.map((group) => group.reduce((sum, word) => sum + wordLength(word.text), 0) / group.length);
  const longest = Math.max(...lengths);
  const shortest = Math.min(...lengths);
  return groups.map((group, index) => ({
    height: longest === shortest ? 0.7 : 0.3 + 0.7 * (lengths[index] - shortest) / (longest - shortest),
    state: group.some((word) => word.state === 'review') ? 'review'
      : group.some((word) => word.state === 'now') ? 'now'
        : group.every((word) => word.state === 'said') ? 'said' : 'ahead',
  }));
}
