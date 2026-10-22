import { getJuzMeta } from 'quran-meta/hafs';
import type { Juz } from 'quran-meta/hafs';
import type { Chapter } from './data';

export type GotoResult =
  | { kind: 'chapter'; chapter: Chapter }
  | { kind: 'verse'; chapter: Chapter; verse: number }
  | { kind: 'page'; page: number }
  | { kind: 'error'; message: string };

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[ؐ-ًؚ-ٰٟۖ-ۭ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[’'\-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseGotoQuery(query: string, chapters: Chapter[]): GotoResult[] {
  const normalized = normalize(query);
  if (!normalized) return [];

  const reference = normalized.match(/^(\d{1,3})\s*[:\s.]\s*(\d{1,3})$/);
  if (reference) {
    const id = Number(reference[1]);
    const verse = Number(reference[2]);
    const chapter = chapters[id - 1];
    if (!chapter || chapter.id !== id || verse < 1 || verse > chapter.total_verses) return [{ kind: 'error', message: 'No such verse' }];
    return [{ kind: 'verse', chapter, verse }];
  }

  const page = normalized.match(/^(?:p|pg|page)\s*(\d{1,3})$/);
  if (page) {
    const target = Number(page[1]);
    if (target < 1 || target > 604) return [{ kind: 'error', message: 'No such page' }];
    return [{ kind: 'page', page: target }];
  }

  const juzMatch = normalized.match(/^(?:j|juz)\s*(\d{1,2})$/);
  if (juzMatch) {
    const number = Number(juzMatch[1]);
    if (number < 1 || number > 30) return [{ kind: 'error', message: 'No such juz' }];
    const [id, verse] = getJuzMeta(number as Juz).first;
    const chapter = chapters[id - 1];
    return chapter ? [{ kind: 'verse', chapter, verse }] : [];
  }

  if (/^\d+$/.test(normalized)) {
    const id = Number(normalized);
    const chapter = chapters[id - 1];
    if (id < 1 || id > 114 || !chapter) return [{ kind: 'error', message: 'No such surah' }];
    return [{ kind: 'chapter', chapter }];
  }

  return chapters
    .filter((chapter) => normalize(`${chapter.transliteration} ${chapter.translation} ${chapter.name} ${chapter.id}`).includes(normalized))
    .slice(0, 8)
    .map((chapter) => ({ kind: 'chapter', chapter }));
}
