import { VERSE_WORD_COUNTS } from './quran-word-index.js';
import type { RecitationReferenceWord } from './recitation-alignment';

const verses: Array<{ chapterId: number; verseId: number; start: number; count: number }> = [];
const starts = new Map<string, number>();
let total = 0;
for (let chapterId = 1; chapterId <= 114; chapterId++) {
  VERSE_WORD_COUNTS[chapterId - 1].forEach((count: number, index: number) => {
    starts.set(`${chapterId}:${index + 1}`, total);
    verses.push({ chapterId, verseId: index + 1, start: total, count }); total += count;
  });
}

export function referenceOrdinal(key: string): number {
  const parts = key.split(':').map(Number);
  const start = starts.get(`${parts[0]}:${parts[1]}`);
  const count = VERSE_WORD_COUNTS[parts[0] - 1]?.[parts[1] - 1];
  if (parts.length !== 3 || start === undefined || !Number.isInteger(parts[2]) || parts[2] < 1 || parts[2] > count) throw new Error('Invalid Quran starting word');
  return start + parts[2] - 1;
}

export function validateRecitationReference(value: unknown): string[] {
  const data = value as { version?: unknown; words?: unknown } | null;
  if (!data || data.version !== 1 || !Array.isArray(data.words) || data.words.length !== total
    || !data.words.every((word) => typeof word === 'string' && word.length > 0 && word.length < 200 && /[\u0621-\u064a]/u.test(word))) throw new Error('The Quran word reference is incomplete. Please retry.');
  return data.words;
}

let pending: Promise<string[]> | null = null;
export function loadRecitationReference(): Promise<string[]> {
  if (!pending) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    pending = fetch('/quran-reference-v1.json', { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error('The Quran word reference could not load. Connect once and retry.');
      return validateRecitationReference(await response.json());
    }).catch((error) => { pending = null; throw error; }).finally(() => clearTimeout(timeout));
  }
  return pending;
}

/** All text is available before capture. Prepare only a bounded lookahead of
 * normalized words: 1024 exceeds the aligner's 240-token/3-word join bound. */
export class RecitationReferenceWindow {
  private offset: number;
  private readonly end: number;
  private readonly text: readonly string[];
  /** Non-production instrumentation: populated only while the conformance
   * recorder flag is set, letting the Dart port replay identical inputs. */
  readonly __ctorArgs?: readonly [readonly string[], string, string?];

  constructor(text: readonly string[], firstKey: string, lastKey?: string) {
    if ((globalThis as { __RECORD_CONFORMANCE__?: boolean }).__RECORD_CONFORMANCE__) this.__ctorArgs = [text, firstKey, lastKey];
    this.text = text; this.offset = referenceOrdinal(firstKey);
    this.end = lastKey ? referenceOrdinal(lastKey) + 1 : text.length;
    if (this.end <= this.offset) throw new Error('Invalid recitation range');
  }
  take(nextKey: string | null): RecitationReferenceWord[] {
    const cursor = nextKey ? referenceOrdinal(nextKey) : this.offset;
    const until = Math.min(this.end, cursor + 1024);
    const result: RecitationReferenceWord[] = [];
    let verseIndex = verses.findIndex((verse) => verse.start + verse.count > this.offset);
    while (this.offset < until) {
      const verse = verses[verseIndex];
      result.push({ id: this.offset + 1, chapterId: verse.chapterId, verseId: verse.verseId, position: this.offset - verse.start + 1, text: this.text[this.offset] });
      this.offset++;
      if (this.offset >= verse.start + verse.count) verseIndex++;
    }
    return result;
  }
}
