import { normalizeArabic, orthographicForms } from './recitation-alignment.ts';
import type { TranscriptUpdate } from './recitation-alignment';
import { VERSE_WORD_COUNTS } from './quran-word-index.js';

export type RecitationLocation = {
  wordKey: string;
  endWordKey: string;
  wordCount: number;
  /** One final containing only the heard tokens that exactly located this passage
   * (for a provisional lock: a final for the phrases already finished, then the partial).
   * Consolidation preserves words split by an ASR endpoint. No Quran text is added. */
  replay: TranscriptUpdate[];
  /** Includes rejected attempts, so late packets cannot reopen them after locking. */
  consumedUtteranceIds: string[];
  /** True when the lock came from a partial transcript: its utterance is not
   * consumed, so its own final still reaches the aligner afterward. */
  provisional?: boolean;
};
export type RecitationLocatorSnapshot = {
  status: 'listening' | 'ambiguous' | 'not-found' | 'located';
  match?: RecitationLocation;
};
type PreparedCorpus = { forms: ReadonlySet<string>[]; keys: string[]; firstForms: Map<string, number[]>; chapterStarts: Set<number>; maxFormLength: number };
type Candidate = { start: number; end: number; tokens: string[] };
const prepared = new WeakMap<readonly string[], PreparedCorpus>();
const MIN_WORDS = 3;
// A partial may lock the position only on this many exactly matched words —
// far above any ambiguous common phrase.
const PARTIAL_MIN_WORDS = 5;
const MAX_TOKENS = 240;
// Retain all accepted IDs rather than evicting old ones and allowing a replay.
// An extraordinary four-thousand-final search requires a new microphone start.
const MAX_FINALS = 4096;
const ISTIATHA = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'];
const BASMALA = ['بسم', 'الله', 'الرحمن', 'الرحيم'];

function tokenize(text: string): string[] {
  return text.normalize('NFKC').split(/[^\u0621-\u063a\u0640-\u065f\u0670-\u06d3\u06d6-\u06ed\u06fa-\u06fc]+/u)
    .map(normalizeArabic).filter(Boolean);
}

function prepare(corpus: readonly string[]): PreparedCorpus {
  const existing = prepared.get(corpus);
  if (existing) return existing;
  const keys: string[] = [];
  const chapterStarts = new Set<number>();
  VERSE_WORD_COUNTS.forEach((verses: number[], chapter: number) => {
    if (chapter > 0 && chapter !== 8) chapterStarts.add(keys.length);
    verses.forEach((count: number, verse: number) => {
      for (let position = 1; position <= count; position++) keys.push(`${chapter + 1}:${verse + 1}:${position}`);
    });
  });
  if (corpus.length !== keys.length) throw new Error('Starting-position search requires the complete Quran word reference');
  const firstForms = new Map<string, number[]>();
  let maxFormLength = 0;
  const forms = corpus.map((text, ordinal) => {
    if (typeof text !== 'string') throw new TypeError('Quran reference words must contain Arabic text');
    const wordForms = orthographicForms(text);
    if (!wordForms.size) throw new TypeError('Quran reference words must contain Arabic text');
    for (const form of wordForms) {
      maxFormLength = Math.max(maxFormLength, form.length);
      const starts = firstForms.get(form);
      if (starts) starts.push(ordinal); else firstForms.set(form, [ordinal]);
    }
    return wordForms;
  });
  const result = { keys, forms, firstForms, chapterStarts, maxFormLength };
  prepared.set(corpus, result);
  return result;
}

function joinedForms(forms: readonly ReadonlySet<string>[], start: number, count: number): Set<string> {
  let values = new Set(['']);
  for (let index = start; index < start + count; index++) {
    const word = forms[index];
    if (!word) return new Set();
    const next = new Set<string>();
    for (const prefix of values) for (const form of word) next.add(prefix + form);
    values = next;
  }
  return values;
}

/** Same exact split/join allowance as the local aligner. No edit distance,
 * substring recovery, dropped consonants, or omitted Quran words. */
function steps(forms: readonly ReadonlySet<string>[], reference: number, tokens: readonly string[], token: number) {
  const result: Array<{ words: number; tokens: number }> = [];
  for (let total = 2; total <= 6; total++) {
    for (let words = 1; words <= 3; words++) {
      const consumed = total - words;
      if (consumed < 1 || consumed > 3 || token + consumed > tokens.length || reference + words > forms.length) continue;
      if (joinedForms(forms, reference, words).has(tokens.slice(token, token + consumed).join(''))) result.push({ words, tokens: consumed });
    }
  }
  return result;
}

/** This is never a general token skip. The complete path before this position
 * has matched every canonical word, placing it at an adjacent chapter's start.
 * Keep the same literal four tokens and two-word anchor as the local aligner. */
function boundaryOpener(corpus: PreparedCorpus, start: number, reference: number, tokens: readonly string[], token: number): number | null {
  if (reference <= start || !corpus.chapterStarts.has(reference) || !BASMALA.every((word, index) => tokens[token + index] === word)) return null;
  const after = token + BASMALA.length;
  let nextReference = reference; let nextToken = after;
  while (nextToken < tokens.length && nextReference - reference < 2) {
    const step = steps(corpus.forms, nextReference, tokens, nextToken)[0];
    if (!step) return null;
    nextReference += step.words; nextToken += step.tokens;
  }
  return nextReference - reference >= 2 ? after : null;
}

function completeEnds(corpus: PreparedCorpus, start: number, tokens: readonly string[]): Set<number> {
  const ends = new Set<number>();
  const stack = [{ reference: start, token: 0 }];
  const seen = new Set<string>();
  while (stack.length) {
    const state = stack.pop()!;
    const key = `${state.reference}:${state.token}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (state.token === tokens.length) { ends.add(state.reference); continue; }
    const matches = steps(corpus.forms, state.reference, tokens, state.token);
    for (const step of matches) {
      stack.push({ reference: state.reference + step.words, token: state.token + step.tokens });
    }
    if (!matches.length) {
      const after = boundaryOpener(corpus, start, state.reference, tokens, state.token);
      if (after !== null) stack.push({ reference: state.reference, token: after });
    }
  }
  return ends;
}

function greedyEnd(corpus: PreparedCorpus, start: number, tokens: readonly string[]): number | null {
  let reference = start; let token = 0;
  while (token < tokens.length) {
    const step = steps(corpus.forms, reference, tokens, token)[0];
    if (!step) {
      const after = boundaryOpener(corpus, start, reference, tokens, token);
      if (after === null) return null;
      token = after; continue;
    }
    reference += step.words; token += step.tokens;
  }
  return reference;
}

/** Whole standard openers only. Their partial spelling remains unlocated;
 * arbitrary speech before a Quran phrase is never silently discarded. */
function phraseOptions(tokens: string[]): { options: string[][]; openerOnly: boolean } {
  let remaining = tokens;
  const original = tokens;
  for (const opener of [ISTIATHA, BASMALA]) {
    const joined = remaining.join('');
    const expected = opener.join('');
    if (joined && expected.startsWith(joined)) return { options: [], openerOnly: true };
    let consumed = 0; let prefix = '';
    for (const token of remaining) {
      prefix += token; consumed++;
      if (prefix === expected) { remaining = remaining.slice(consumed); break; }
      if (!expected.startsWith(prefix)) break;
    }
  }
  if (remaining === original) return { options: [original], openerOnly: false };
  // Preserve canonical Basmala credit when the complete heard phrase matches
  // Al-Fatiha or An-Naml. An istiatha can never be canonical reference text.
  const options = [remaining];
  let withoutIstiatha = original;
  let consumed = 0; let prefix = '';
  for (const token of original) {
    prefix += token; consumed++;
    if (prefix === ISTIATHA.join('')) { withoutIstiatha = original.slice(consumed); break; }
    if (!ISTIATHA.join('').startsWith(prefix)) break;
  }
  if (withoutIstiatha !== remaining) options.unshift(withoutIstiatha);
  return { options, openerOnly: remaining.length === 0 };
}

/** Used only until a new recitation finds its first exact, unique phrase.
 * The object never relocates after locking; create another for a new session.
 * Partials are intentionally not remembered: a corrected final replaces them. */
export class QuranRecitationLocator {
  private readonly corpus: PreparedCorpus;
  private readonly accepted = new Set<string>();
  private buffer: string[] = [];
  private snapshot: RecitationLocatorSnapshot = { status: 'listening' };

  /** Non-production instrumentation: populated only while the conformance
   * recorder flag is set, letting the Dart port replay identical inputs. */
  readonly __ctorArgs?: readonly [readonly string[]];

  constructor(corpus: readonly string[]) {
    if ((globalThis as { __RECORD_CONFORMANCE__?: boolean }).__RECORD_CONFORMANCE__) this.__ctorArgs = [corpus];
    this.corpus = prepare(corpus);
  }

  getSnapshot(): RecitationLocatorSnapshot {
    const match = this.snapshot.match;
    return { status: this.snapshot.status, ...(match ? { match: { ...match, replay: match.replay.map((item) => ({ ...item })), consumedUtteranceIds: [...match.consumedUtteranceIds] } } : {}) };
  }

  accept(update: TranscriptUpdate): RecitationLocatorSnapshot {
    if (!update.utteranceId || typeof update.utteranceId !== 'string' || typeof update.text !== 'string' || typeof update.isFinal !== 'boolean') throw new TypeError('A stable utterance ID, text, and final status are required');
    if (this.snapshot.status === 'located' || this.accepted.has(update.utteranceId)) return this.getSnapshot();
    if (!update.isFinal) {
      // A partial may lock early so the highlight does not wait for a phrase
      // final. It only looks at complete tokens — the last one is often
      // clipped mid-word — and only a strong unique match locks; anything
      // weaker simply leaves the listening snapshot untouched.
      if (this.snapshot.status !== 'listening' && this.snapshot.status !== 'ambiguous') return this.getSnapshot();
      if (update.text.length > MAX_TOKENS * 200 || /\p{L}/u.test(update.text.normalize('NFKC').replace(/\p{Script=Arabic}|\u0640/gu, ''))) return this.getSnapshot();
      const tokens = tokenize(update.text);
      if (tokens.length > MAX_TOKENS) return this.getSnapshot();
      tokens.pop();
      if (!tokens.length) return this.getSnapshot();
      const attempt = this.locate([...this.buffer, ...tokens], update.utteranceId);
      if (attempt.status === 'located' && attempt.match && attempt.match.wordCount >= PARTIAL_MIN_WORDS) {
        this.snapshot = { status: 'located', match: { ...attempt.match, replay: this.provisionalReplay(attempt.match, tokens.length, update.utteranceId), consumedUtteranceIds: [...this.accepted], provisional: true } };
      }
      return this.getSnapshot();
    }
    if (this.accepted.size >= MAX_FINALS) { this.snapshot = { status: 'not-found' }; return this.getSnapshot(); }
    this.accepted.add(update.utteranceId);
    if (update.text.length > MAX_TOKENS * 200 || /\p{L}/u.test(update.text.normalize('NFKC').replace(/\p{Script=Arabic}|\u0640/gu, ''))) {
      this.buffer = []; this.snapshot = { status: 'not-found' }; return this.getSnapshot();
    }
    const tokens = tokenize(update.text);
    if (!tokens.length) return this.getSnapshot();
    if (tokens.length > MAX_TOKENS) { this.buffer = []; this.snapshot = { status: 'not-found' }; return this.getSnapshot(); }
    const previous = this.buffer;
    this.buffer = previous.length + tokens.length <= MAX_TOKENS ? [...previous, ...tokens] : tokens;
    this.snapshot = this.locate(this.buffer, update.utteranceId);
    if (this.snapshot.status === 'not-found' && previous.length && this.buffer !== tokens) {
      // A later completed utterance may restart a failed attempt. Never slice
      // within an utterance to turn unrelated surrounding speech into a match.
      this.buffer = tokens;
      this.snapshot = this.locate(tokens, update.utteranceId);
    }
    return this.getSnapshot();
  }

  /** Phrases that were already final stay final. Folding them into the partial
   * would lose them: its own final, which follows, repeats only its own words. */
  private provisionalReplay(match: RecitationLocation, partialTokens: number, utteranceId: string): TranscriptUpdate[] {
    const tokens = match.replay[0].text.split(' ');
    const earlier = tokens.slice(0, Math.max(0, tokens.length - partialTokens));
    const finalId = [...this.accepted].at(-1);
    const whole = { utteranceId, text: match.replay[0].text, isFinal: false };
    // A word split between the two can only be read from the joined text.
    if (!earlier.length || !finalId || greedyEnd(this.corpus, this.corpus.keys.indexOf(match.wordKey), earlier) === null) return [whole];
    return [{ utteranceId: finalId, text: earlier.join(' '), isFinal: true }, { utteranceId, text: tokens.slice(earlier.length).join(' '), isFinal: false }];
  }

  private locate(tokens: string[], utteranceId: string): RecitationLocatorSnapshot {
    const { options, openerOnly } = phraseOptions(tokens);
    if (openerOnly) return { status: 'listening' };
    const candidates: Candidate[] = [];
    for (const option of options) {
      const starts = new Set<number>();
      const prefix = option.slice(0, 3).join('');
      const strippedBasmala = tokens.slice(0, tokens.length - option.length).join('').endsWith(BASMALA.join(''));
      for (let length = 1; length <= Math.min(prefix.length, this.corpus.maxFormLength); length++) {
        for (const ordinal of this.corpus.firstForms.get(prefix.slice(0, length)) ?? []) starts.add(ordinal);
      }
      for (const start of starts) {
        if (this.corpus.keys[start] === '9:1:1' && strippedBasmala) continue;
        for (const end of completeEnds(this.corpus, start, option)) {
          candidates.push({ start, end, tokens: option });
        }
      }
    }
    // Stripped and canonical opener interpretations ending at the same word
    // identify the same passage. Prefer the earliest fully heard canonical word.
    const passages = new Map<string, Candidate>();
    for (const candidate of candidates) {
      passages.set(`${candidate.start}:${candidate.end}`, candidate);
    }
    for (const candidate of options.length > 1 ? passages.values() : []) {
      for (const earlier of passages.values()) {
        if (earlier.end !== candidate.end || earlier.start >= candidate.start || earlier.tokens.length <= candidate.tokens.length) continue;
        const prefixLength = earlier.tokens.length - candidate.tokens.length;
        if (earlier.tokens.slice(0, prefixLength).join('') === BASMALA.join('')
          && earlier.tokens.slice(prefixLength).join(' ') === candidate.tokens.join(' ')) {
          passages.delete(`${candidate.start}:${candidate.end}`);
          break;
        }
      }
    }
    if (!passages.size) return { status: 'not-found' };
    if ([...passages.values()].every((candidate) => candidate.end - candidate.start < MIN_WORDS)) return { status: 'listening' };
    if (passages.size > 1) return { status: 'ambiguous' };
    const candidate = [...passages.values()][0];
    // A globally exact alternative tokenization must also replay under the
    // local aligner's deterministic preference before any words are credited.
    if (greedyEnd(this.corpus, candidate.start, candidate.tokens) !== candidate.end) return { status: 'not-found' };
    return { status: 'located', match: {
      wordKey: this.corpus.keys[candidate.start], endWordKey: this.corpus.keys[candidate.end - 1], wordCount: candidate.end - candidate.start,
      replay: [{ utteranceId, text: candidate.tokens.join(' '), isFinal: true }], consumedUtteranceIds: [...this.accepted],
    } };
  }
}
