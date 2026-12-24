// The numbers behind the home screen's week strip and juz map.
import { findAyahIdBySurah, getJuzMeta } from 'quran-meta/hafs';
import type { AyahNo, Juz, Surah } from 'quran-meta/hafs';

const pad = (value: number) => String(value).padStart(2, '0');
const dayKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export type WeekDay = { key: string; letter: string; active: boolean; today: boolean; future: boolean };

/** Sunday to Saturday of the week `now` falls in. */
export function weekOf(now: Date, activeDays: readonly string[]): WeekDay[] {
  const active = new Set(activeDays);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay() + index);
    const key = dayKey(day);
    return { key, letter: 'SMTWTFS'[index], active: active.has(key), today: index === now.getDay(), future: index > now.getDay() };
  });
}

let juzEnds: Array<{ last: number; verses: number }> | null = null;

/** The share (0 to 1) of each juz whose verses have been recited in full. */
export function juzProgress(verseKeys: readonly string[]): number[] {
  juzEnds ??= Array.from({ length: 30 }, (_, index) => {
    const { firstAyahId, lastAyahId } = getJuzMeta((index + 1) as Juz);
    return { last: lastAyahId, verses: lastAyahId - firstAyahId + 1 };
  });
  const counts = new Array<number>(30).fill(0);
  for (const key of new Set(verseKeys)) {
    const [chapter, verse] = key.split(':').map(Number);
    const id = findAyahIdBySurah(chapter as Surah, verse as AyahNo);
    counts[juzEnds.findIndex((juz) => id <= juz.last)] += 1;
  }
  return counts.map((count, index) => count / juzEnds![index].verses);
}
