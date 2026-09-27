import chapterIndex from 'quran-json/dist/chapters/en/index.json';
import alMulk from 'quran-json/dist/chapters/en/67.json';
import arabicAlFatihah from 'quran-json/dist/chapters/1.json';

export type Verse = {
  id: number;
  text: string;
  translation: string;
  transliteration: string;
};

export type Chapter = {
  id: number;
  name: string;
  transliteration: string;
  translation: string;
  type: 'meccan' | 'medinan';
  total_verses: number;
  link: string;
};

export type ChapterContent = Omit<Chapter, 'link'> & { verses: Verse[] };

export type ArabicChapter = {
  id: number;
  name: string;
  transliteration: string;
  type: 'meccan' | 'medinan';
  total_verses: number;
  verses: Array<{ id: number; text: string }>;
};

export const chapters = chapterIndex as Chapter[];
export const initialChapter = alMulk as ChapterContent;
export const initialArabicChapter = arabicAlFatihah as ArabicChapter;

export const practicePlan = [
  { id: 'sabaq', lane: 'Sabaq', title: 'Al-Mulk · 1–5', note: 'New memorization', time: '8 min', tone: 'mint', progress: 20 },
  { id: 'sabqi', lane: 'Sabqi', title: 'Al-Mulk · 6–14', note: 'Recent review', time: '6 min', tone: 'sand', progress: 62 },
  { id: 'manzil', lane: 'Manzil', title: 'Juz 30 · 4 pages', note: 'Long-term review', time: '12 min', tone: 'lilac', progress: 0 },
];

export const defaultGoals = [
  { id: 1, title: 'Memorize Surah Al-Mulk', kind: 'Memorize', range: 'Al-Mulk · 1–30', schedule: '5 ayahs · Sun–Thu', progress: 47, next: 'Ayahs 15–19', tone: 'jade' },
  { id: 2, title: 'Friday Al-Kahf', kind: 'Recite', range: 'Al-Kahf · 1–110', schedule: 'Every Friday', progress: 72, next: 'Continue from ayah 78', tone: 'amber' },
  { id: 3, title: 'Juz 30 Manzil', kind: 'Review', range: 'An-Naba → An-Nas', schedule: '4 pages daily', progress: 31, next: 'Pages 585–588', tone: 'violet' },
];

export const recentSessions = [
  { id: 1, title: 'Al-Mulk · 1–10', mode: 'Recitation', when: 'Today, 6:18 AM', duration: '7:42', accuracy: '96%', mistakes: 2 },
  { id: 2, title: 'An-Naba · 1–20', mode: 'Test', when: 'Yesterday', duration: '5:09', accuracy: '91%', mistakes: 4 },
  { id: 3, title: 'Al-Ikhlas → An-Nas', mode: 'Manzil', when: 'Friday', duration: '11:26', accuracy: '98%', mistakes: 1 },
  { id: 4, title: 'Al-Kahf · 1–25', mode: 'Reading', when: 'Last Friday', duration: '14:02', accuracy: '—', mistakes: 0 },
];

export const mistakeClusters = [
  { verse: 'Al-Mulk · 12', kind: 'Word order', count: 3, last: 'Today', severity: 'high' },
  { verse: 'Al-Kahf · 4', kind: 'Peeked word', count: 2, last: 'Friday', severity: 'medium' },
  { verse: 'An-Naba · 31', kind: 'Skipped word', count: 2, last: '3 days ago', severity: 'medium' },
  { verse: 'Al-Fajr · 15', kind: 'Uncertain', count: 1, last: '1 week ago', severity: 'low' },
];

export const wordStudy = [
  { arabic: 'تَبَارَكَ', meaning: 'Blessed / Exalted', root: 'ب ر ك', form: 'Perfect verb' },
  { arabic: 'بِيَدِهِ', meaning: 'In His hand', root: 'ي د ي', form: 'Noun + pronoun' },
  { arabic: 'الْمُلْكُ', meaning: 'The dominion', root: 'م ل ك', form: 'Nominative noun' },
  { arabic: 'قَدِيرٌ', meaning: 'All-Powerful', root: 'ق د ر', form: 'Adjective' },
];

export const weeklyBars = [42, 68, 34, 81, 58, 93, 64, 74, 48, 88, 67, 95];
export const heatLevels = Array.from({ length: 56 }, (_, index) => (index * 11 + Math.floor(index / 7) * 3) % 5);

export const audioUrlFor = (chapter: number, verse: number) =>
  `https://everyayah.com/data/Alafasy_128kbps/${String(chapter).padStart(3, '0')}${String(verse).padStart(3, '0')}.mp3`;
