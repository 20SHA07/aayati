// Tajweed colouring for the Unicode reading layouts. Data is the generated
// assets/tajweed-v1.json (see packages/quran-data/docs for provenance): words
// keyed "c:v:p" with `[rule:text]` tokens. Loaded lazily once per session.
// The parser, palette and legend live in @hifz/recitation-core so the mobile
// port shares them.
import { parseTajweed, type TajweedSpan } from '@hifz/recitation-core';

export { parseTajweed, TAJWEED_COLORS, TAJWEED_LEGEND } from '@hifz/recitation-core';
export type { TajweedSpan } from '@hifz/recitation-core';

type TajweedFile = { version: number; words: Record<string, string> };

let request: Promise<Record<string, string>> | null = null;
/** Fetches /tajweed-v1.json once; resolves to {} when unavailable. */
export function loadTajweedWords(): Promise<Record<string, string>> {
  request ??= fetch('/tajweed-v1.json')
    .then(async (response) => {
      if (!response.ok) return {};
      const data = (await response.json()) as TajweedFile;
      return data && typeof data === 'object' && data.words && typeof data.words === 'object' ? data.words : {};
    })
    .catch(() => ({}));
  return request;
}

export function tajweedSpans(words: Record<string, string> | null, wordKey: string, plain: string): TajweedSpan[] {
  const marked = wordKey ? words?.[wordKey] : undefined;
  return marked ? parseTajweed(marked) : [{ rule: null, text: plain }];
}
