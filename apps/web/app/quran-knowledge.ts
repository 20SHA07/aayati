// QUL "knowledge" datasets imported by packages/quran-data
// (scripts/import-qul-knowledge.mjs): surah information, ayah themes, word
// roots/lemmas and topics. Each file is fetched once per session; a missing
// file resolves to null so older asset bundles keep working.

export type SurahInfo = { name: string; short: string; html: string };
export type AyahTheme = { from: number; to: number; theme: string };
export type WordMorphology = { root: string | null; rootCount: number; lemma: string | null; lemmaCount: number };
export type Topic = { id: number; name: string; arabic?: string; parent?: number; about?: string; ayahs: string[] };

type MorphologyChapter = { roots: Record<string, [string, number]>; lemmas: Record<string, [string, number]>; words: Record<string, [number, number]> };

const requests = new Map<string, Promise<unknown>>();
function once<T>(url: string): Promise<T | null> {
  let request = requests.get(url) as Promise<T | null> | undefined;
  if (!request) {
    request = fetch(url)
      .then((response) => (response.ok ? (response.json() as Promise<T>) : null))
      .catch(() => { requests.delete(url); return null; });
    requests.set(url, request);
  }
  return request;
}

export async function fetchSurahInfo(chapterId: number, language = 'en'): Promise<SurahInfo | null> {
  const all = await once<Record<string, SurahInfo>>(`/surah-info/${language}.json`);
  return all?.[chapterId] ?? null;
}

export function themeForVerse(themes: Record<string, [number, number, string][]> | null, chapterId: number, verseId: number): AyahTheme | null {
  const row = themes?.[chapterId]?.find(([from, to]) => verseId >= from && verseId <= to);
  return row ? { from: row[0], to: row[1], theme: row[2] } : null;
}

export async function fetchAyahTheme(chapterId: number, verseId: number): Promise<AyahTheme | null> {
  return themeForVerse(await once<Record<string, [number, number, string][]>>('/ayah-themes-v1.json'), chapterId, verseId);
}

export function morphologyForWord(chapter: MorphologyChapter | null, verseId: number, position: number): WordMorphology | null {
  const ids = chapter?.words[`${verseId}:${position}`];
  if (!chapter || !ids) return null;
  const root = ids[0] ? chapter.roots[ids[0]] : undefined;
  const lemma = ids[1] ? chapter.lemmas[ids[1]] : undefined;
  if (!root && !lemma) return null;
  return { root: root?.[0] ?? null, rootCount: root?.[1] ?? 0, lemma: lemma?.[0] ?? null, lemmaCount: lemma?.[1] ?? 0 };
}

export async function fetchWordMorphology(chapterId: number, verseId: number, position: number): Promise<WordMorphology | null> {
  return morphologyForWord(await once<MorphologyChapter>(`/word-morphology/${chapterId}.json`), verseId, position);
}

export function fetchTopics(): Promise<Topic[] | null> {
  return once<Topic[]>('/topics-v1.json');
}

const fold = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[̀-ًͯ-ٰٟ]/g, '');

// Name matches first (prefix before substring), then description matches.
export function searchTopics(topics: readonly Topic[], query: string, limit = 60): Topic[] {
  const needle = fold(query.trim());
  if (!needle) return [...topics].sort((a, b) => b.ayahs.length - a.ayahs.length).slice(0, limit);
  const ranked: [number, Topic][] = [];
  for (const topic of topics) {
    const name = fold(topic.name);
    const arabic = topic.arabic ? fold(topic.arabic) : '';
    const rank = name === needle || arabic === needle ? 0 : name.startsWith(needle) ? 1 : name.includes(needle) || arabic.includes(needle) ? 2 : topic.about && fold(topic.about).includes(needle) ? 3 : -1;
    if (rank >= 0) ranked.push([rank, topic]);
  }
  return ranked.sort((a, b) => a[0] - b[0] || b[1].ayahs.length - a[1].ayahs.length).slice(0, limit).map(([, topic]) => topic);
}
