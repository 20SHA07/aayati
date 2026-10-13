// Translations and tafsirs imported from TarteelAI/quran-assets into
// packages/quran-data/assets (see scripts/fetch-tarteel-assets.mjs) and
// served at /translations and /tafsir (hifz-quran-resources dev plugin; in
// production NEXT_PUBLIC_QURAN_RESOURCES_BASE points at a CDN copy).
// Catalogs are fetched once per session; absent catalogs resolve to empty
// lists so older asset bundles keep working.

export type TranslationEntry = {
  id: string;
  name: string;
  language: string;
  languageName: string;
  source: 'tanzil' | 'quranenc';
  license: string;
  file: string;
};
export type TranslationCatalog = { version: number; translations: TranslationEntry[] };

export type TafsirEntry = {
  id: string;
  name: string;
  language: string;
  languageName: string;
  license: string;
  path: string;
};
export type TafsirCatalog = { version: number; tafsirs: TafsirEntry[] };

export type TranslationData = { id: string; chapters: string[][] };
export type TafsirChapter = { id: string; chapter: number; ayahs: string[] };

export type WordTranslationEntry = {
  id: string;
  name: string;
  language: string;
  languageName: string;
  license: string | null;
  path: string;
};
export type WordTranslationCatalog = { version: number; wordTranslations: WordTranslationEntry[] };
export type WordTranslationChapter = { id: string; chapter: number; verses: Record<string, string[]> };

async function fetchJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  return (await response.json()) as T;
}

function memoized<K, V>(load: (key: K) => Promise<V>) {
  const cache = new Map<K, Promise<V>>();
  return (key: K) => {
    let request = cache.get(key);
    if (!request) {
      request = load(key).catch((error) => { cache.delete(key); throw error; });
      cache.set(key, request);
    }
    return request;
  };
}

function memoizedOnce<V>(load: () => Promise<V>) {
  let request: Promise<V> | undefined;
  return () => (request ??= load().catch((error) => { request = undefined; throw error; }));
}

const emptyTranslations: TranslationCatalog = { version: 1, translations: [] };
const emptyTafsirs: TafsirCatalog = { version: 1, tafsirs: [] };
const emptyWordTranslations: WordTranslationCatalog = { version: 1, wordTranslations: [] };

const RESOURCES_BASE = (process.env.NEXT_PUBLIC_QURAN_RESOURCES_BASE ?? '').replace(/\/+$/, '');

export const fetchTranslationCatalog = memoizedOnce(async (): Promise<TranslationCatalog> => (await fetchJson(`${RESOURCES_BASE}/translations/catalog.json`)) ?? emptyTranslations);
export const fetchTafsirCatalog = memoizedOnce(async (): Promise<TafsirCatalog> => (await fetchJson(`${RESOURCES_BASE}/tafsir/catalog.json`)) ?? emptyTafsirs);

export const fetchTranslation = memoized((id: string) => fetchJson<TranslationData>(`${RESOURCES_BASE}/translations/${encodeURIComponent(id)}.json`));

/** chapter → revelation order (1 = first revealed). From Tanzil
 * metadata/revelation-data.csv; generated as assets/revelation-order-v1.json. */
export const fetchRevelationOrder = memoizedOnce(async () => (await fetchJson<Record<string, number>>('/revelation-order-v1.json')) ?? {});

export const fetchTafsirChapter = memoized((key: string) => {
  const [id, chapter] = key.split('::');
  return fetchJson<TafsirChapter>(`${RESOURCES_BASE}/tafsir/${encodeURIComponent(id)}/${encodeURIComponent(chapter)}.json`);
});

// Word-by-word translations imported from QUL (scripts/import-qul-word-translation.mjs);
// absent catalogs resolve to an empty list like translations/tafsir.
export const fetchWordTranslationCatalog = memoizedOnce(async (): Promise<WordTranslationCatalog> => (await fetchJson(`${RESOURCES_BASE}/word-translations/catalog.json`)) ?? emptyWordTranslations);

export const fetchWordTranslationChapter = memoized((key: string) => {
  const [id, chapter] = key.split('::');
  return fetchJson<WordTranslationChapter>(`${RESOURCES_BASE}/word-translations/${encodeURIComponent(id)}/${encodeURIComponent(chapter)}.json`);
});

/** 1-based word-position gloss for a verse, or null when the entry is absent. */
export function wordGloss(chapter: WordTranslationChapter | null, verseId: number, position: number): string | null {
  return chapter?.verses[String(verseId)]?.[position - 1] || null;
}

/** Display label for the active translation; `quran-en` is the bundled
 * Saheeh International path (assets/quran-en/<c>.json), not a catalog file. */
export function translationLabel(catalog: TranslationCatalog | null, id: string) {
  if (id === 'quran-en') return 'Saheeh International';
  return catalog?.translations.find((entry) => entry.id === id)?.name ?? id;
}
