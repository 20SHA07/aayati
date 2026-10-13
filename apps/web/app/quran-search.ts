/** Literal Quran text discovery. This performs no semantic or tajweed analysis. */
export type VerseReference = { chapterId: number; verseId: number };
export type TextRange = { start: number; end: number };
export type QuranSearchRow = [number, number, string, string?];
type Token = TextRange & { value: string; forms: Set<string> };
export type IndexedVerse = VerseReference & { text: string; translation: string; tokens: Token[]; englishTokens: Token[] };
export type QuranSearchIndex = { verses: IndexedVerse[]; byReference: Map<string, IndexedVerse>; phrases: Map<string, Set<number>> };
export type QuranTextMatch = { verse: IndexedVerse; ranges: TextRange[]; language: 'ar' | 'en' };
export type SimilarPhraseMatch = QuranTextMatch & { sharedWords: number; sourceRange: TextRange };

function normalizeArabicWord(value: string) {
  // High yeh/noon are lexical miniature letters, not disposable vowel signs.
  return value.replace(/\u06e7/g, 'ي').replace(/\u06e8/g, 'ن').normalize('NFKC').replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/g, '')
    .replace(/ـ/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/ک/g, 'ك')
    .replace(/ءا/g, 'ا')
    .replace(/[^\u0621-\u063a\u0641-\u064a\u066e-\u066f\u0671-\u06d3\u06fa-\u06fc]/g, '');
}

function wordForms(value: string) {
  // Uthmani dagger alif can be present where everyday spelling writes alif.
  // Retain both forms; never drop all lexical alifs or merge ta marbuta with ha.
  // Small waw/yeh may supply lexical letters (داوۥد / يستحيۦ), but those
  // following pronoun heh are elongation signs (لهۥ / بهۦ), not consonants.
  const expanded = value.replace(/(ه[\u0640\u064b-\u065f]*)([\u06e5\u06e6])/g, '$1')
    .replace(/\u06e5/g, 'و').replace(/\u06e6/g, 'ي');
  const forms = new Set<string>();
  for (const source of [value, expanded]) {
    const modernWaw = source.replace(/و[\u064b-\u065f]*\u0670/g, 'ا');
    for (const variant of [source, modernWaw, source.replace(/\u0670/g, 'ا'), modernWaw.replace(/\u0670/g, 'ا')]) forms.add(normalizeArabicWord(variant));
  }
  forms.delete('');
  return forms;
}

function arabicTokens(text: string): Token[] {
  return Array.from(text.matchAll(/[\u0621-\u063a\u0640-\u065f\u0670-\u06d3\u06d6-\u06ed\u06fa-\u06fc]+/gu)).flatMap((match) => {
    const value = normalizeArabicWord(match[0]);
    return value ? [{ start: match.index!, end: match.index! + match[0].length, value, forms: wordForms(match[0]) }] : [];
  });
}

function englishTokens(text: string): Token[] {
  return Array.from(text.matchAll(/[A-Za-zÀ-ž0-9]+(?:['’][A-Za-z]+)*/g)).map((match) => {
    const value = match[0].normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’]/g, '').toLowerCase();
    return { start: match.index!, end: match.index! + match[0].length, value, forms: new Set([value]) };
  });
}

export function isArabicSearch(query: string) { return /[\u0621-\u063a\u0641-\u064a\u0671]/u.test(query); }
export function normalizeQuranSearch(query: string) { return (isArabicSearch(query) ? arabicTokens(query) : englishTokens(query)).map((token) => token.value).join(' '); }
function referenceKey(reference: VerseReference) { return `${reference.chapterId}:${reference.verseId}`; }

export function createQuranSearchIndex(rows: QuranSearchRow[]): QuranSearchIndex {
  const byReference = new Map<string, IndexedVerse>();
  const phrases = new Map<string, Set<number>>();
  const verses = rows.map((row, index) => {
    if (!Array.isArray(row) || !Number.isInteger(row[0]) || row[0] < 1 || row[0] > 114 || !Number.isInteger(row[1]) || row[1] < 1 || typeof row[2] !== 'string' || !row[2].trim() || (row[3] !== undefined && typeof row[3] !== 'string')) throw new Error('Quran search text is incomplete.');
    const verse: IndexedVerse = { chapterId: row[0], verseId: row[1], text: row[2], translation: row[3] ?? '', tokens: arabicTokens(row[2]), englishTokens: englishTokens(row[3] ?? '') };
    const key = referenceKey(verse);
    if (byReference.has(key) || !verse.tokens.length) throw new Error('Quran search text is incomplete.');
    byReference.set(key, verse);
    for (let start = 0; start <= verse.tokens.length - 3; start += 1) {
      const phrase = verse.tokens.slice(start, start + 3).map((token) => token.value).join(' ');
      const candidates = phrases.get(phrase) ?? new Set<number>();
      candidates.add(index);
      phrases.set(phrase, candidates);
    }
    return verse;
  });
  return { verses, byReference, phrases };
}

function resultLimit(limit: number) { return Number.isFinite(limit) ? Math.max(1, Math.min(20, Math.floor(limit))) : 20; }
function tokenMatches(actual: Token, expected: Token) { return [...expected.forms].some((form) => actual.forms.has(form)); }

export function searchQuranText(index: QuranSearchIndex, query: string, limit = 20): { matches: QuranTextMatch[]; total: number } {
  const language = isArabicSearch(query) ? 'ar' : 'en';
  const requested = language === 'ar' ? arabicTokens(query) : englishTokens(query);
  if (!requested.length || requested.length > 80 || (language === 'en' && requested.every((token) => /^\d+$/.test(token.value)))) return { matches: [], total: 0 };
  const matches: QuranTextMatch[] = [];
  let total = 0;
  for (const verse of index.verses) {
    const tokens = language === 'ar' ? verse.tokens : verse.englishTokens;
    const ranges: TextRange[] = [];
    for (let start = 0; start <= tokens.length - requested.length; start += 1) {
      if (requested.every((token, offset) => tokenMatches(tokens[start + offset], token))) {
        ranges.push({ start: tokens[start].start, end: tokens[start + requested.length - 1].end });
        start += requested.length - 1;
      }
    }
    if (ranges.length) {
      total += 1;
      if (matches.length < resultLimit(limit)) matches.push({ verse, ranges, language });
    }
  }
  return { matches, total };
}

export function findSimilarQuranPhrases(index: QuranSearchIndex, reference: VerseReference, limit = 20): SimilarPhraseMatch[] {
  const source = index.byReference.get(referenceKey(reference));
  if (!source || source.tokens.length < 3) return [];
  const candidates = new Set<number>();
  for (let start = 0; start <= source.tokens.length - 3; start += 1) {
    const phrase = source.tokens.slice(start, start + 3).map((token) => token.value).join(' ');
    for (const candidate of index.phrases.get(phrase) ?? []) candidates.add(candidate);
  }
  const results: SimilarPhraseMatch[] = [];
  for (const candidate of candidates) {
    const verse = index.verses[candidate];
    if (referenceKey(verse) === referenceKey(source)) continue;
    let previous = new Uint16Array(verse.tokens.length + 1);
    let best = 0;
    let sourceEnd = 0;
    let targetEnd = 0;
    for (let a = 1; a <= source.tokens.length; a += 1) {
      const current = new Uint16Array(verse.tokens.length + 1);
      for (let b = 1; b <= verse.tokens.length; b += 1) {
        if (source.tokens[a - 1].value === verse.tokens[b - 1].value) {
          current[b] = previous[b - 1] + 1;
          if (current[b] > best) { best = current[b]; sourceEnd = a; targetEnd = b; }
        }
      }
      previous = current;
    }
    if (best >= 3) results.push({ verse, language: 'ar', sharedWords: best, ranges: [{ start: verse.tokens[targetEnd - best].start, end: verse.tokens[targetEnd - 1].end }], sourceRange: { start: source.tokens[sourceEnd - best].start, end: source.tokens[sourceEnd - 1].end } });
  }
  return results.sort((a, b) => b.sharedWords - a.sharedWords || a.verse.chapterId - b.verse.chapterId || a.verse.verseId - b.verse.verseId).slice(0, resultLimit(limit));
}

/** Safe render segments retain every original character and never create HTML. */
export function splitHighlightedText(text: string, ranges: TextRange[]): Array<{ text: string; highlighted: boolean }> {
  const merged: TextRange[] = [];
  for (const range of [...ranges].filter((range) => Number.isInteger(range.start) && Number.isInteger(range.end) && range.start >= 0 && range.end > range.start && range.end <= text.length).sort((a, b) => a.start - b.start)) {
    const prior = merged[merged.length - 1];
    if (prior && prior.end >= range.start) prior.end = Math.max(prior.end, range.end);
    else merged.push({ ...range });
  }
  const parts: Array<{ text: string; highlighted: boolean }> = [];
  let start = 0;
  for (const range of merged) {
    if (start < range.start) parts.push({ text: text.slice(start, range.start), highlighted: false });
    parts.push({ text: text.slice(range.start, range.end), highlighted: true });
    start = range.end;
  }
  if (start < text.length) parts.push({ text: text.slice(start), highlighted: false });
  return parts;
}

export function createQuranIndexLoader(fetcher: typeof fetch = fetch) {
  let pending: Promise<QuranSearchIndex> | null = null;
  return function loadIndex() {
    if (pending) return pending;
    pending = fetcher('/quran-search-index-v1.json').then(async (response) => {
      if (!response.ok) throw new Error('Quran search text could not be loaded.');
      const payload = await response.json() as { version?: number; verses?: QuranSearchRow[] };
      if (payload.version !== 1 || !Array.isArray(payload.verses) || payload.verses.length !== 6236) throw new Error('Quran search text is incomplete.');
      const index = createQuranSearchIndex(payload.verses);
      for (let chapterId = 1; chapterId <= 114; chapterId += 1) {
        const chapter = index.verses.filter((verse) => verse.chapterId === chapterId);
        if (!chapter.length || chapter.some((verse, position) => verse.verseId !== position + 1)) throw new Error('Quran search text is incomplete.');
      }
      return index;
    }).catch((error: unknown) => { pending = null; throw error; });
    return pending;
  };
}

export const loadQuranSearchIndex = createQuranIndexLoader();

// --- Curated phrase data (QUL mutashabihat / similar-ayah) -----------------
// assets/mutashabihat-v1.json and assets/similar-ayah-v1.json are produced by
// scripts/import-qul-mutashabihat.mjs. Both are optional: the files are absent
// until the owner imports them, so fetchers resolve to null on failure.

export type MutashabihatPhrase = {
  count: number;
  surahs: number;
  ayahs: number;
  source: { key: string; from: number; to: number };
  ayah: Record<string, Array<[number, number]>>;
};
export type MutashabihatData = {
  version: number;
  source: { qul: string | null; importedAt: string };
  phrases: Record<string, MutashabihatPhrase>;
  byVerse: Record<string, number[]>;
};
export type SimilarAyahData = {
  version: number;
  source: { qul: string | null; importedAt: string };
  byVerse: Record<string, Array<{ key: string; words: number; coverage: number; score: number; ranges: Array<[number, number]> }>>;
};

let mutashabihatRequest: Promise<MutashabihatData | null> | undefined;
export function fetchMutashabihat(): Promise<MutashabihatData | null> {
  return (mutashabihatRequest ??= fetch('/mutashabihat-v1.json')
    .then(async (response) => (response.ok ? (await response.json()) as MutashabihatData : null))
    .catch(() => null));
}

let similarAyahRequest: Promise<SimilarAyahData | null> | undefined;
export function fetchSimilarAyahs(): Promise<SimilarAyahData | null> {
  return (similarAyahRequest ??= fetch('/similar-ayah-v1.json')
    .then(async (response) => (response.ok ? (await response.json()) as SimilarAyahData : null))
    .catch(() => null));
}

export type CuratedPhrase = {
  id: string;
  /** Words of the phrase inside this verse (requires the indexed verse). */
  phrase: string;
  count: number;
  surahs: number;
  ayahs: number;
  /** Word ranges inside THIS verse, from the phrase's ayah map. */
  sourceRange: Array<[number, number]>;
  /** Every verse key the phrase appears in (including this verse). */
  occurrences: Array<{ key: string; ranges: Array<[number, number]> }>;
};

/** 1-based word ranges → character ranges inside a verse's text. Tokens are
 * ordered word matches, so position n maps to tokens[n - 1]. */
export function wordRangesToTextRanges(verse: IndexedVerse | undefined, ranges: Array<[number, number]>): TextRange[] {
  if (!verse) return [];
  const out: TextRange[] = [];
  for (const [from, to] of ranges) {
    const first = verse.tokens[from - 1];
    const last = verse.tokens[to - 1];
    if (first && last) out.push({ start: first.start, end: last.end });
  }
  return out;
}

/** Text of the given word ranges joined by a space. */
export function wordRangesText(verse: IndexedVerse | undefined, ranges: Array<[number, number]>): string {
  if (!verse) return '';
  return wordRangesToTextRanges(verse, ranges).map((range) => verse.text.slice(range.start, range.end)).join(' ');
}

/** Phrases from the curated mutashabihat data that include `key` ("s:a"),
 * sorted by phrase count descending (already the byVerse order — kept). */
export function curatedPhrasesForVerse(data: MutashabihatData | null, key: string, verse?: IndexedVerse): CuratedPhrase[] {
  const out: CuratedPhrase[] = [];
  for (const id of data?.byVerse[key] ?? []) {
    const phrase = data!.phrases[String(id)];
    if (!phrase) continue;
    const sourceRange = phrase.ayah[key] ?? [];
    if (!sourceRange.length) continue;
    out.push({
      id: String(id),
      phrase: wordRangesText(verse, sourceRange),
      count: phrase.count,
      surahs: phrase.surahs,
      ayahs: phrase.ayahs,
      sourceRange,
      occurrences: Object.entries(phrase.ayah).map(([occurrenceKey, ranges]) => ({ key: occurrenceKey, ranges })),
    });
  }
  return out;
}
