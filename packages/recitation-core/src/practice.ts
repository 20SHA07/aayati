import { VERSE_WORD_COUNTS } from './quran-word-index.js';

export type PracticeRange = { chapterId: number; firstVerse: number; lastVerse: number };
export type ListeningPlan = PracticeRange & { verseRepeats: number; rangeRepeats: number; gapSeconds: number };
export type ListeningStep = { chapterId: number; verseId: number; repeat: number; round: number };

export const practiceReciters = [
  { name: 'Mahmoud Husary (Mujawwad)', folder: 'Husary_128kbps_Mujawwad' },
  { name: 'Mahmoud Husary (Murattal)', folder: 'Husary_128kbps' },
  { name: 'Mahmoud Husary (Muallim)', folder: 'Husary_Muallim_128kbps' },
  { name: 'Mishari Al-Afasy', folder: 'Alafasy_128kbps' },
] as const;

/** Settings and playback share this catalog; unsupported saved choices require
 * an explicit replacement rather than silently changing the user's voice. */
export const practiceSpeeds: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 1.75];
export const isPracticeReciter = (name: string): boolean => practiceReciters.some((reciter) => reciter.name === name);
export const isPracticeSpeed = (speed: number): boolean => practiceSpeeds.includes(speed);

export function validPracticeRange(range: PracticeRange): boolean {
  return [range.chapterId, range.firstVerse, range.lastVerse].every(Number.isInteger)
    && range.chapterId >= 1 && range.chapterId <= 114 && range.firstVerse >= 1
    && range.lastVerse >= range.firstVerse
    && range.lastVerse <= VERSE_WORD_COUNTS[range.chapterId - 1].length;
}

export function wordInPracticeRange(word: { chapterId: number; verseId: number }, range: PracticeRange): boolean {
  return word.chapterId === range.chapterId && word.verseId >= range.firstVerse && word.verseId <= range.lastVerse;
}

export function practiceEndWordKey(range: PracticeRange): string {
  if (!validPracticeRange(range)) throw new RangeError('Choose a valid verse range.');
  return `${range.chapterId}:${range.lastVerse}:${VERSE_WORD_COUNTS[range.chapterId - 1][range.lastVerse - 1]}`;
}

export function buildListeningQueue(plan: ListeningPlan): ListeningStep[] {
  if (!validPracticeRange(plan) || ![plan.verseRepeats, plan.rangeRepeats].every((value) => Number.isInteger(value) && value >= 1 && value <= 10)
    || ![0, 2, 5, 10].includes(plan.gapSeconds)) throw new RangeError('Choose valid listening settings.');
  const queue: ListeningStep[] = [];
  for (let round = 1; round <= plan.rangeRepeats; round++) {
    for (let verseId = plan.firstVerse; verseId <= plan.lastVerse; verseId++) {
      for (let repeat = 1; repeat <= plan.verseRepeats; repeat++) queue.push({ chapterId: plan.chapterId, verseId, repeat, round });
    }
  }
  return queue;
}

export function recitationAudioUrl(chapterId: number, verseId: number, reciter: string): string {
  if (!validPracticeRange({ chapterId, firstVerse: verseId, lastVerse: verseId })) throw new RangeError('Choose a valid verse.');
  const source = practiceReciters.find((item) => item.name === reciter);
  if (!source) throw new RangeError('Choose one of the available reciters.');
  return `https://everyayah.com/data/${source.folder}/${String(chapterId).padStart(3, '0')}${String(verseId).padStart(3, '0')}.mp3`;
}

/** A shuffled bag covers the selected range before it repeats a question. */
export function createSpotTestBag(range: PracticeRange, random: () => number = Math.random): number[] {
  if (!validPracticeRange(range)) throw new RangeError('Choose a valid test range.');
  const verses = Array.from({ length: range.lastVerse - range.firstVerse + 1 }, (_, index) => range.firstVerse + index);
  for (let i = verses.length - 1; i > 0; i--) {
    const value = random();
    const j = Math.min(i, Math.max(0, Math.floor((Number.isFinite(value) ? value : 0) * (i + 1))));
    [verses[i], verses[j]] = [verses[j], verses[i]];
  }
  return verses;
}

/** Validate a persisted spot bag: unique in-range integers only. */
export function validSpotBag(bag: unknown, range: PracticeRange): bag is number[] {
  return Array.isArray(bag) && new Set(bag).size === bag.length && bag.every((verse) => Number.isInteger(verse) && verse >= range.firstVerse && verse <= range.lastVerse);
}

/** Hints reveal only unshown words at or after the selected start; never grant reading credit. */
export function nextHintWordKeys(keys: string[], visible: ReadonlySet<string>, startKey: string | null, wholeVerse: boolean): string[] {
  const start = startKey ? Math.max(0, keys.indexOf(startKey)) : 0;
  const next = keys.findIndex((key, index) => index >= start && !visible.has(key));
  if (next < 0) return [];
  if (!wholeVerse) return [keys[next]];
  const verse = keys[next].split(':').slice(0, 2).join(':');
  return keys.slice(next).filter((key) => key.startsWith(`${verse}:`) && !visible.has(key));
}
