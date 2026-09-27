// Translations and tafsirs imported from TarteelAI/quran-assets into
// packages/quran-data/assets (see scripts/fetch-tarteel-assets.mjs) and
// mirrored to /translations and /tafsir on this origin. Catalogs are fetched
// once per session; absent catalogs resolve to empty lists so older asset
// bundles keep working.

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

export const fetchTranslationCatalog = memoizedOnce(async (): Promise<TranslationCatalog> => (await fetchJson('/translations/catalog.json')) ?? emptyTranslations);
export const fetchTafsirCatalog = memoizedOnce(async (): Promise<TafsirCatalog> => (await fetchJson('/tafsir/catalog.json')) ?? emptyTafsirs);

export const fetchTranslation = memoized((id: string) => fetchJson<TranslationData>(`/translations/${encodeURIComponent(id)}.json`));

/** chapter → revelation order (1 = first revealed). From Tanzil
 * metadata/revelation-data.csv; generated as assets/revelation-order-v1.json. */
export const fetchRevelationOrder = memoizedOnce(async () => (await fetchJson<Record<string, number>>('/revelation-order-v1.json')) ?? {});

export const fetchTafsirChapter = memoized((key: string) => {
  const [id, chapter] = key.split('::');
  return fetchJson<TafsirChapter>(`/tafsir/${encodeURIComponent(id)}/${encodeURIComponent(chapter)}.json`);
});

/** Display label for the active translation; `quran-en` is the bundled
 * Saheeh International path (assets/quran-en/<c>.json), not a catalog file. */
export function translationLabel(catalog: TranslationCatalog | null, id: string) {
  if (id === 'quran-en') return 'Saheeh International';
  return catalog?.translations.find((entry) => entry.id === id)?.name ?? id;
}
