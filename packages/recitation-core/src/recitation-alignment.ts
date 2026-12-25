/** Conservative text alignment, not pronunciation or recitation assessment.
 * Supply Quran words in reading order, beginning at the selected verse. Extend
 * the reference with the adjacent page before it is needed. Each ASR utterance
 * must retain one stable ID across cumulative partials and its single final.
 * Partials are replaceable; only final transcripts confirm canonical words.
 * A hypothesis stops at its first unresolved word. Later words must be heard
 * again after a correction; omitted words are never crossed or filled in.
 * A long word anchored by a neighbouring exact match may be accepted with a
 * bounded spelling difference; everything else still requires exact forms.
 * One clipped or spurious token at the very start of an utterance may be
 * stepped over when the following words re-anchor exactly.
 * A repeated phrase may re-anchor farther back than a single repeated word
 * when several consecutive exact words prove the restart. Partial matches
 * remain replaceable, but a word heard in a partial of this or the previous
 * utterance is never reported skipped or different by a final that the
 * recognizer's forced commit truncated.
 */
export type RecitationReferenceWord = {
  id: number;
  chapterId: number;
  verseId: number;
  position: number;
  text: string;
};

export type TranscriptUpdate = {
  utteranceId: string; text: string; isFinal: boolean;
  /** This final was ended by a forced cut that can land inside a word, so its
   * last word may be clipped or garbled. A single unexplained trailing token
   * is then never reported; the word it stood for is treated as cut. */
  hardCut?: boolean;
};
/** Describes a transcript difference, not a pronunciation or tajweed judgment. */
export type RecitationIssue = {
  kind: 'skipped' | 'different' | 'extra';
  wordKey: string;
  heardText: string;
};
export type AlignmentOptions = {
  /** Lookahead used to identify an omitted word, never to cross it. Default: 3.
   * Zero disables omission classification; progression is always sequential. */
  maxSkipWords?: number;
  /** Nearby previously read words available for repetition/correction. Default: 8. */
  maxBacktrackWords?: number;
  /** How many clipped or spurious tokens an utterance may open with before the
   * re-anchoring words, still never a search past unknown leading text.
   * Skips beyond the first require every skipped token to be a non-reference
   * word and a stronger anchor of minSkipEvidenceWords + 1 exact words.
   * Default: 3. */
  maxLeadingSkipTokens?: number;
  /** Farther-back previously read words available for a repeat that is anchored
   * by at least minSkipEvidenceWords consecutive exact words. Default: 40. */
  maxPhraseBacktrackWords?: number;
  /** In continuePastIssues mode only, how far ahead of the cursor an utterance
   * may re-anchor when the recognizer skipped past unrecited words entirely.
   * The jump needs minSkipEvidenceWords + 1 consecutive exact words at the
   * landing position and reports every crossed word as skipped on a final.
   * Default: 24. Zero disables. */
  maxFollowJumpWords?: number;
  /** At least this many exact later words are needed to identify an omission. Default: 2. */
  minSkipEvidenceWords?: number;
  /** Reject unusually large utterances rather than silently truncate them. Default: 240. */
  maxTranscriptTokens?: number;
  /** Normalized forms of every canonical word. When provided, a near-match may
   * also be accepted when the token's distance from the reference form is made
   * entirely of substitutions between acoustically confused letter classes and
   * the token is not itself a canonical word — the recognizer confuses these
   * letters but a reciter's genuine substitution is almost always a real word.
   * Absent, behaviour is unchanged. */
  knownWords?: ReadonlySet<string>;
  /** Accept a token that differs from the expected word by at most this many
   * edits when anchored by a neighbouring exact match. 0 disables. Default: 2. */
  maxNearMatchEdits?: number;
  /** When false (default) a likely omission or substitution holds the position
   * until the word is heard; when true the word is reported as an issue and
   * alignment continues with the later exact words. */
  continuePastIssues?: boolean;
  /** Settle a word before its phrase ends: a word that stayed matched through
   * this many consecutive distinct partial transcripts of one utterance is
   * reported in stableWordKeys. Credit is still the final's job; this only lets
   * a caller show and count words sooner. 0 (default) disables. */
  stablePartialUpdates?: number;
  /** Words at the end of the matched run that cannot settle yet, because the
   * newest words are the ones a later partial is most likely to revise.
   * Default: 1. */
  stableHoldBackWords?: number;
};

export type AlignmentSnapshot = {
  utteranceId: string | null;
  /** All words confirmed by completed utterances in this aligner session. */
  confirmedWordKeys: string[];
  /** Replaceable exact matches from the current partial, excluding confirmed words. */
  tentativeWordKeys: string[];
  /** Exact matches from the current utterance, including repeated words. */
  matchedWordKeys: string[];
  /** Latest match, unfinished prefix, or expected word when held at an uncertainty.
   * May move back for a repeat; an unresolved omission always takes priority. */
  activeWordKey: string | null;
  partialWordKey: string | null;
  /** Next expected position, including an earlier repeated word needing repair. */
  nextWordKey: string | null;
  /** Earliest likely omitted word. Partial evidence is replaceable; a final
   * omission remains blocked until this word is matched in new evidence. */
  blockedWordKey: string | null;
  /** Compatibility list containing only blockedWordKey, when present. */
  skippedWordKeys: string[];
  ignoredTokenCount: number;
  uncertain: boolean;
  /** Actionable evidence from a final transcript. New partial uncertainty never
   * creates an issue. A final issue remains until its held word is heard. */
  issue?: RecitationIssue | null;
  /** All final issues of the current or last utterance in reference order. */
  issues: RecitationIssue[];
  /** True when this aligner continues past issues instead of holding. */
  continuesPastIssues: boolean;
  /** Words of the open utterance that stayed matched across stablePartialUpdates
   * partials, excluding confirmed words. Empty when disabled or after a final. */
  stableWordKeys: string[];
};

type PreparedWord = { word: RecitationReferenceWord; key: string; forms: Set<string> };
type ExactMatch = { referenceCount: number; tokenCount: number };
type AlignmentAttempt = {
  matches: Set<number>;
  blockedIndex: number | null;
  activeIndex: number | null;
  partialIndex: number | null;
  nextCursor: number;
  ignoredTokens: number;
  issue: RecitationIssue | null;
  issues: RecitationIssue[];
  /** Reference position where a final stopped with tokens left unexplained. */
  stopIndex: number | null;
  /** A final re-anchored later in its tokens before any ordinary match. */
  leadingReanchor: boolean;
  /** Reference position whose word a final left cut off: only a prefix of at
   * least three letters was heard before the phrase ended. */
  cutIndex: number | null;
};

const ARABIC_MARKS = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/g;
const ARABIC_LETTERS = /[^\u0621-\u063a\u0641-\u064a\u066e-\u066f\u0671-\u06d3\u06fa-\u06fc]/g;
const ISTIATHA = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'];
const BASMALA = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
const RECITATION_PREAMBLES = [ISTIATHA, [...ISTIATHA, ...BASMALA], BASMALA];

/** Removes vocalization and presentation differences without deleting lexical
 * consonants. In particular, ta marbuta and ha remain distinct. */
export function normalizeArabic(text: string): string {
  // These miniature Quran letters are lexical, unlike ordinary vowel/stop
  // signs: dropping the high yeh turns إبراهيم into إبراهم. Keep their
  // consonants before removing the remaining recitation annotations.
  return text.replace(/\u06e7/g, 'ي').replace(/\u06e8/g, 'ن').normalize('NFKC')
    .replace(ARABIC_MARKS, '')
    .replace(/ـ/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ی/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/ءا/g, 'ا')
    .replace(ARABIC_LETTERS, '');
}

/** Key independent of page boundaries and ASR tokenization. */
export function referenceWordKey(word: Pick<RecitationReferenceWord, 'chapterId' | 'verseId' | 'position'>): string {
  return `${word.chapterId}:${word.verseId}:${word.position}`;
}

export function orthographicForms(text: string): Set<string> {
  // Uthmani spelling sometimes omits a written alif (العٰلمين), but other
  // dagger alifs retain the modern spelling without expansion (الرحمٰن).
  // Keep both narrowly derived forms instead of deleting all alifs globally.
  // Small waw/yeh after pronoun heh are elongation signs (لهۥ / بهۦ),
  // not extra consonants. Elsewhere their full spelling may be lexical,
  // e.g. داوۥد / يستحيۦ. Derive only forms justified by the actual glyphs;
  // never use edit distance or erase arbitrary waw/yeh from heard text.
  // A final hamza seated on waw before a silent alif is written as a plain
  // hamza in modern spelling: after a dagger alif ـٰٓؤُاْ is ـاء (ٱلضُّعَفَٰٓؤُاْ /
  // الضعفاء), after a fatha ـَؤُاْ is ـأ (ٱلۡمَلَؤُاْ / الملأ). A damma before it
  // keeps the waw seat (ٱمۡرُؤٌاْ / امرؤ), so that ending is not rewritten.
  const expanded = text.replace(/(ه[\u0640\u064b-\u065f]*)([\u06e5\u06e6])/g, '$1')
    .replace(/\u06e5/g, 'و').replace(/\u06e6/g, 'ي');
  // Most of the variants below are the same text: normalize each different one once.
  const variants = new Set<string>();
  // A dagger alif over a final alif maqsura (ىٰ) only marks how the ى is read;
  // it is never a written alif. Words that also carry a real one earlier
  // (سُكَٰرَىٰ / سكارى, تَعَٰلَىٰ / تعالى) need that one expanded and this one not.
  const maqsura = (value: string) => value.replace(/(ى[ً-ٟ]*)ٰ/g, '$1');
  // Inside a word the same pair is read as a long alif and written as one in
  // modern spelling (هَدَىٰنَا / هدانا, مَوۡلَىٰنَا / مولانا).
  const medial = (value: string) => value.replace(/ى[\u064b-\u065f]*\u0670[\u064b-\u065f\u06d6-\u06ed]*(?=[\u0621-\u063a\u0641-\u064a\u0671])/g, 'ا');
  for (const source of [text, expanded, maqsura(text), maqsura(expanded), medial(text), medial(expanded)]) {
    const modernWaw = source.replace(/و[\u064b-\u065f]*\u0670/g, 'ا');
    const modernHamza = source.replace(/\u0670\u0653?\u0624[\u064b-\u065f]*\u0627[\u06df\u0652]?$/u, 'اء')
      .replace(/\u064e\u0624[\u064b-\u065f]*\u0627[\u06df\u0652]?$/u, '\u064eأ');
    for (const variant of [source, modernWaw, source.replace(/\u0670/g, 'ا'), modernWaw.replace(/\u0670/g, 'ا'), modernHamza, modernHamza.replace(/\u0670/g, 'ا')]) variants.add(variant);
  }
  const forms = new Set<string>();
  for (const variant of variants) forms.add(normalizeArabic(variant));
  // A marked final alif after a fatha is silent when reading on (لَّٰكِنَّا۠ هُوَ,
  // ثَمُودَاْ), so the word is right without it. Not أَنَا۠: that is always
  // spelled with its alif, and the rest of it (ان) is a different common word.
  if (/\u064e\u0627[\u06e0\u0652\u06df][\u06d6-\u06dc]*$/u.test(text)) {
    for (const form of [...forms]) if (form.length > 3 && form.endsWith('ا') && !/^[وف]?انا$/u.test(form)) forms.add(form.slice(0, -1));
  }
  forms.delete('');
  return forms;
}

function transcriptTokens(text: string): string[] {
  // Punctuation and foreign text separate words, never glue their neighbors.
  return text.normalize('NFKC').split(/[^\u0621-\u063a\u0640-\u065f\u0670-\u06d3\u06d6-\u06ed\u06fa-\u06fc]+/u)
    .map(normalizeArabic).filter(Boolean);
}

function boundedOption(value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < minimum || value > maximum) throw new RangeError(`Alignment option must be an integer between ${minimum} and ${maximum}`);
  return value;
}

/** Optimal-string-alignment edit distance: Levenshtein plus one adjacent
 * transposition. Early exits once the answer provably exceeds the budget. */
function editDistance(a: string, b: string, budget: number): number {
  if (Math.abs(a.length - b.length) > budget) return budget + 1;
  let previous: number[] | null = null;
  let current = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      let cost = current[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      cost = Math.min(cost, current[j] + 1, row[j - 1] + 1);
      if (previous !== null && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, previous[j - 2] + 1);
      row.push(cost);
      rowMin = Math.min(rowMin, cost);
    }
    if (rowMin > budget) return budget + 1;
    previous = current;
    current = row;
  }
  return current[b.length];
}

/** Letter classes the acoustic model confuses; a substitution inside a class
 * costs half an edit. Alef/hamza and yeh variants are already folded by
 * normalizeArabic, so they need no class. */
const CONFUSION_GROUPS = ['قكغخ', 'تط', 'دض', 'ذزظ', 'ثسص', 'حه', 'عء', 'رل'];
const CONFUSION_CLASS = new Map<string, number>();
for (const [index, group] of CONFUSION_GROUPS.entries()) for (const letter of group) {
  const existing = CONFUSION_CLASS.get(letter);
  if (existing !== undefined && existing !== index) throw new Error(`Overlapping confusion class: ${letter}`);
  CONFUSION_CLASS.set(letter, index);
}

/** Levenshtein in half-units: insertion/deletion cost 2, substitution costs 1
 * when both letters share a confusion class and 2 otherwise. Budgets and the
 * early-exit bound are in the same half-units. */
function confusionDistance(a: string, b: string, budget: number): number {
  if (Math.abs(a.length - b.length) * 2 > budget) return budget + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j * 2);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i * 2];
    let rowMin = i * 2;
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1];
      const sub = same ? 0 : CONFUSION_CLASS.get(a[i - 1]) !== undefined && CONFUSION_CLASS.get(a[i - 1]) === CONFUSION_CLASS.get(b[j - 1]) ? 1 : 2;
      const cost = Math.min(previous[j - 1] + sub, previous[j] + 2, row[j - 1] + 2);
      row.push(cost);
      rowMin = Math.min(rowMin, cost);
    }
    if (rowMin > budget) return budget + 1;
    previous = row;
  }
  return previous[b.length];
}

function compareWords(a: RecitationReferenceWord, b: RecitationReferenceWord): number {
  return a.chapterId - b.chapterId || a.verseId - b.verseId || a.position - b.position;
}

export class QuranTranscriptAligner {
  private words: PreparedWord[] = [];
  private keys = new Map<string, number>();
  private formOwners = new Map<string, Set<number>>();
  private confirmed = new Set<number>();
  private blockedIndex: number | null = null;
  private committedIssue: RecitationIssue | null = null;
  /** Word the last committed final cut off mid-word; valid for the next utterance only. */
  private cutIndex: number | null = null;
  private retiredIds = new Set<string>();
  private cursor = 0;
  private committedActiveIndex: number | null = null;
  private current: { id: string; baseCursor: number; signature: string; final: boolean } | null = null;
  private attempt: AlignmentAttempt | null = null;
  private partialMatches = new Set<number>();
  private previousPartialMatches = new Set<number>();
  private partialStreaks = new Map<number, number>();
  private stableMatches = new Set<number>();
  private readonly stableUpdates: number;
  private readonly stableHoldBack: number;
  private readonly maxSkip: number;
  private readonly maxBacktrack: number;
  private readonly maxLeadingSkip: number;
  private readonly maxPhraseBacktrack: number;
  private readonly maxFollowJump: number;
  private readonly minSkipEvidence: number;
  private readonly maxTokens: number;
  private readonly maxNearEdits: number;
  private readonly continuePast: boolean;
  private readonly knownWords: ReadonlySet<string> | null;

  /** Non-production instrumentation: populated only while the conformance
   * recorder flag is set, letting the Dart port replay identical inputs. */
  readonly __ctorArgs?: readonly [readonly RecitationReferenceWord[], AlignmentOptions];

  constructor(referenceWords: readonly RecitationReferenceWord[], options: AlignmentOptions = {}) {
    if ((globalThis as { __RECORD_CONFORMANCE__?: boolean }).__RECORD_CONFORMANCE__) this.__ctorArgs = [referenceWords, options];
    this.stableUpdates = boundedOption(options.stablePartialUpdates, 0, 0, 6);
    this.stableHoldBack = boundedOption(options.stableHoldBackWords, 1, 0, 6);
    this.maxSkip = boundedOption(options.maxSkipWords, 3, 0, 8);
    this.maxBacktrack = boundedOption(options.maxBacktrackWords, 8, 0, 24);
    this.maxLeadingSkip = boundedOption(options.maxLeadingSkipTokens, 3, 0, 8);
    this.maxPhraseBacktrack = boundedOption(options.maxPhraseBacktrackWords, 40, 0, 120);
    this.maxFollowJump = boundedOption(options.maxFollowJumpWords, 24, 0, 60);
    this.minSkipEvidence = boundedOption(options.minSkipEvidenceWords, 2, 2, 6);
    this.maxTokens = boundedOption(options.maxTranscriptTokens, 240, 8, 1000);
    this.maxNearEdits = boundedOption(options.maxNearMatchEdits, 2, 0, 2);
    this.continuePast = options.continuePastIssues === true;
    this.knownWords = options.knownWords ?? null;
    this.addReferenceWords(referenceWords);
  }

  /** Append ordered adjacent-page words; overlapping canonical keys deduplicate.
   * Adding references never itself confirms or advances a recited word. */
  addReferenceWords(referenceWords: readonly RecitationReferenceWord[]): void {
    // Validate the complete extension before committing it. A malformed page
    // must not leave the reference half-appended if its caller retries.
    const prepared = [...this.words];
    const keys = new Map(this.keys);
    for (const supplied of referenceWords) {
      if (![supplied.id, supplied.chapterId, supplied.verseId, supplied.position].every(Number.isInteger)
        || supplied.chapterId < 1 || supplied.chapterId > 114 || supplied.verseId < 1 || supplied.position < 1) {
        throw new TypeError('Reference words require integer IDs and valid canonical positions');
      }
      const word = { ...supplied };
      const key = referenceWordKey(word);
      const existing = keys.get(key);
      if (existing !== undefined) {
        if (prepared[existing].word.text !== word.text) throw new Error(`Conflicting reference text for ${key}`);
        continue;
      }
      const previous = prepared[prepared.length - 1]?.word;
      if (previous && compareWords(previous, word) >= 0) throw new Error('Reference extensions must remain in Quran reading order');
      const forms = orthographicForms(word.text);
      if (!forms.size) throw new TypeError(`Reference ${key} contains no Arabic word`);
      keys.set(key, prepared.length);
      prepared.push({ word, key, forms });
    }
    const formOwners = new Map<string, Set<number>>();
    for (let index = 0; index < prepared.length; index += 1) {
      for (const form of prepared[index].forms) {
        let owners = formOwners.get(form);
        if (!owners) formOwners.set(form, owners = new Set());
        owners.add(index);
      }
    }
    this.keys = keys;
    this.words = prepared;
    this.formOwners = formOwners;
  }

  update(update: TranscriptUpdate): AlignmentSnapshot {
    if (!update.utteranceId || typeof update.utteranceId !== 'string') throw new TypeError('A stable utteranceId is required');
    if (typeof update.text !== 'string' || typeof update.isFinal !== 'boolean') throw new TypeError('Transcript text and isFinal are required');
    // A final is immutable. Late packets from a retired utterance must not
    // replace newer partials, reopen old text, or confirm it a second time.
    if (this.retiredIds.has(update.utteranceId)) return this.getSnapshot();
    if (this.current?.id !== update.utteranceId) {
      if (this.current) this.retiredIds.add(this.current.id);
      const issueIndex = this.committedIssue && !this.continuePast ? this.keys.get(this.committedIssue.wordKey) : undefined;
      const baseCursor = Math.min(this.cursor, this.blockedIndex ?? this.cursor, issueIndex ?? this.cursor);
      this.current = { id: update.utteranceId, baseCursor, signature: '', final: false };
      this.attempt = null;
      this.previousPartialMatches = this.partialMatches;
      this.partialMatches = new Set();
      this.partialStreaks = new Map();
      this.stableMatches = new Set();
    }
    const tokens = transcriptTokens(update.text);
    const signature = JSON.stringify([tokens, update.isFinal]);
    if (signature === this.current.signature) return this.getSnapshot();
    this.current.signature = signature;
    this.current.final = update.isFinal;
    // Refuse excessive input as uncertain; truncation could hide a correction
    // at the end and falsely confirm the beginning of a revised transcript.
    this.attempt = tokens.length > this.maxTokens
      ? { matches: new Set(), blockedIndex: this.blockedIndex, activeIndex: null, partialIndex: null, nextCursor: this.cursor, ignoredTokens: tokens.length, issue: this.committedIssue, issues: [], stopIndex: null, leadingReanchor: false, cutIndex: null }
      : this.align(tokens, this.current.baseCursor, update.isFinal, update.isFinal && update.hardCut === true);
    if (update.isFinal) {
      if (this.continuePast) {
        // A forced-commit final can drop words its own partials already heard.
        // Rescued words were heard, so they confirm instead of reporting.
        const heard = new Set([...this.partialMatches, ...this.previousPartialMatches]);
        const remaining = this.attempt.issues.filter((item) => {
          if (item.kind === 'extra') return true;
          const index = this.keys.get(item.wordKey);
          return index === undefined || !heard.has(index);
        });
        if (remaining.length !== this.attempt.issues.length) {
          for (const item of this.attempt.issues) {
            if (item.kind === 'extra') continue;
            const index = this.keys.get(item.wordKey);
            if (index !== undefined && heard.has(index)) this.attempt.matches.add(index);
          }
          this.attempt.issues = remaining;
        }
        // A junk prefix can make the final match nothing at all while this
        // utterance's own partials already anchored cleanly. Retry the final
        // from the earliest token that exact-matches the lowest partial-matched
        // word so ordinary rules handle what follows — a near-match inside the
        // phrase can still confirm and a genuine issue is still reported. If
        // no such token exists or the retry still matches nothing, adopt the
        // partial matches — never a word the final itself flagged — as
        // confirmed evidence, the same rescue as a truncated final above.
        // A final that only re-anchored later in its tokens prefers the same
        // partial-anchored retry, which keeps more of its own words.
        if (this.attempt.matches.size === 0 || this.attempt.leadingReanchor) {
          const partialIndices = [...this.partialMatches].filter((index) => index >= this.current!.baseCursor);
          if (partialIndices.length >= this.minSkipEvidence) {
            const lowest = Math.min(...partialIndices);
            let retried: AlignmentAttempt | null = null;
            let dropped = 0;
            for (let s = 1; s <= tokens.length - this.minSkipEvidence && !retried; s += 1) {
              if (this.exactMatch(lowest, s, tokens)) { retried = this.align(tokens.slice(s), this.current!.baseCursor, true); dropped = s; }
            }
            if (retried && retried.matches.size > 0) {
              retried.ignoredTokens += dropped;
              this.attempt = retried;
            } else if (this.attempt.matches.size === 0) {
              const flagged = new Set(this.attempt.issues.map((item) => this.keys.get(item.wordKey)).filter((index) => index !== undefined));
              const adopted = partialIndices.filter((index) => !flagged.has(index));
              if (adopted.length >= this.minSkipEvidence) {
                for (const index of adopted) this.attempt.matches.add(index);
                this.attempt.nextCursor = Math.max(this.attempt.nextCursor, Math.max(...adopted) + 1);
              }
            }
          }
        }
        // A final that stopped early can still have heard, in this
        // utterance's partials, the words right where it stopped. Adopt the
        // unbroken run of them — never a word the final flagged — when at
        // least minSkipEvidence agree. A word after a gap is left for the
        // overlapping next utterance; the cursor never passes an unheard word.
        const stop = this.attempt.stopIndex;
        if (stop !== null && this.attempt.matches.size > 0) {
          const flagged = new Set(this.attempt.issues.map((item) => this.keys.get(item.wordKey)).filter((index) => index !== undefined));
          let end = stop;
          while (this.partialMatches.has(end) && !flagged.has(end)) end += 1;
          if (end - stop >= this.minSkipEvidence) {
            for (let index = stop; index < end; index += 1) this.attempt.matches.add(index);
            this.attempt.nextCursor = Math.max(this.attempt.nextCursor, end);
          }
        }
        this.attempt.issue = this.attempt.issues[0] ?? null;
      }
      for (const index of this.attempt.matches) this.confirmed.add(index);
      this.blockedIndex = this.attempt.blockedIndex;
      this.committedIssue = this.attempt.issue;
      this.cutIndex = this.attempt.cutIndex;
      this.cursor = Math.max(this.cursor, this.attempt.nextCursor);
      if (this.attempt.activeIndex !== null && this.attempt.partialIndex === null) this.committedActiveIndex = this.attempt.activeIndex;
      this.retiredIds.add(update.utteranceId);
    } else {
      for (const index of this.attempt.matches) this.partialMatches.add(index);
      if (this.stableUpdates > 0) this.trackStableWords([...this.attempt.matches].sort((a, b) => a - b));
    }
    return this.getSnapshot();
  }

  /** A recogniser that follows the known text heard something else in the
   * expected word's place. A lone unmatched word is ignored in a transcript
   * (it may be a clipped sound), so it is reported here. Only the word the
   * reciter is due to say can be marked. */
  reportWrongWord(wordKey: string, heardText: string): AlignmentSnapshot {
    const index = this.keys.get(wordKey);
    if (index === undefined || this.getSnapshot().nextWordKey !== wordKey) return this.getSnapshot();
    const issue: RecitationIssue = { kind: 'different', wordKey, heardText };
    this.attempt = { matches: new Set(), blockedIndex: this.continuePast ? null : index, activeIndex: index, partialIndex: null, nextCursor: this.cursor, ignoredTokens: 0, issue, issues: [issue], stopIndex: null, leadingReanchor: false, cutIndex: null };
    this.blockedIndex = this.attempt.blockedIndex;
    this.committedIssue = issue;
    this.committedActiveIndex = index;
    return this.getSnapshot();
  }

  /** The reciter chose to reveal the held word and move on. Release the hold
   * without crediting that word: the position moves past it, later speech is
   * followed again from the next word, and any review flag the journal already
   * holds for it stays. Does nothing when nothing is held. */
  skipHeldWord(): AlignmentSnapshot {
    const issueIndex = this.committedIssue && !this.continuePast ? this.keys.get(this.committedIssue.wordKey) : undefined;
    const held = this.attempt?.blockedIndex ?? this.blockedIndex ?? issueIndex ?? null;
    if (held === null) return this.getSnapshot();
    this.blockedIndex = null;
    this.committedIssue = null;
    this.cursor = Math.max(this.cursor, held + 1);
    this.committedActiveIndex = held;
    this.attempt = null;
    if (this.current && !this.current.final) {
      // The open utterance keeps going: re-align its cumulative text from the next word.
      this.current.baseCursor = this.cursor;
      this.current.signature = '';
      this.partialMatches = new Set();
      this.partialStreaks = new Map();
      this.stableMatches = new Set();
    }
    return this.getSnapshot();
  }

  /** One distinct partial: extend the run of each matched word, drop words the
   * partial no longer matches, and settle those held long enough and early
   * enough in the matched run. Once settled a word stays until the final. */
  private trackStableWords(matched: readonly number[]): void {
    const present = new Set(matched);
    for (const index of [...this.partialStreaks.keys()]) if (!present.has(index)) this.partialStreaks.delete(index);
    matched.forEach((index, position) => {
      const streak = (this.partialStreaks.get(index) ?? 0) + 1;
      this.partialStreaks.set(index, streak);
      if (streak >= this.stableUpdates && matched.length - 1 - position >= this.stableHoldBack) this.stableMatches.add(index);
    });
  }

  getSnapshot(): AlignmentSnapshot {
    const attempt = this.attempt;
    const tentative = this.current?.final ? new Set<number>() : new Set([...(attempt?.matches ?? [])].filter((index) => !this.confirmed.has(index)));
    const blockedIndex = attempt ? attempt.blockedIndex : this.blockedIndex;
    const issue = attempt ? attempt.issue : this.committedIssue;
    const keys = (indices: Iterable<number>) => [...indices].sort((a, b) => a - b).map((index) => this.words[index].key);
    const issues = this.continuePast ? (attempt?.issues ?? []) : (issue ? [issue] : []);
    // In continue-past-issues mode a reported word is informational only: it
    // never rewinds the active position or the next expected word.
    const issueIndex = issue && !this.continuePast ? this.keys.get(issue.wordKey) : undefined;
    const activeIndex = blockedIndex ?? issueIndex ?? attempt?.partialIndex ?? attempt?.activeIndex ?? this.committedActiveIndex;
    const forwardCursor = Math.max(this.cursor, attempt?.nextCursor ?? this.cursor);
    const nextCursor = Math.min(forwardCursor, blockedIndex ?? forwardCursor, issueIndex ?? forwardCursor);
    return {
      utteranceId: this.current?.id ?? null,
      confirmedWordKeys: keys(this.confirmed),
      tentativeWordKeys: keys(tentative),
      matchedWordKeys: keys(attempt?.matches ?? []),
      activeWordKey: activeIndex === null ? null : this.words[activeIndex]?.key ?? null,
      partialWordKey: attempt?.partialIndex == null ? null : this.words[attempt.partialIndex]?.key ?? null,
      nextWordKey: this.words[nextCursor]?.key ?? null,
      blockedWordKey: blockedIndex === null ? null : this.words[blockedIndex]?.key ?? null,
      skippedWordKeys: this.continuePast
        ? issues.filter((item) => item.kind === 'skipped').map((item) => item.wordKey)
        : blockedIndex === null ? [] : keys([blockedIndex]),
      ignoredTokenCount: attempt?.ignoredTokens ?? 0,
      uncertain: issue !== null || blockedIndex !== null || (attempt?.ignoredTokens ?? 0) > 0 || attempt?.partialIndex != null,
      issue: issues[0] ? { ...issues[0] } : null,
      issues: issues.map((item) => ({ ...item })),
      continuesPastIssues: this.continuePast,
      stableWordKeys: this.current?.final ? [] : keys([...this.stableMatches].filter((index) => !this.confirmed.has(index))),
    };
  }

  private joinedReferenceForms(start: number, count: number): Set<string> {
    let forms = new Set(['']);
    for (let index = start; index < start + count; index += 1) {
      if (!this.words[index]) return new Set();
      const next = new Set<string>();
      for (const prefix of forms) for (const form of this.words[index].forms) next.add(prefix + form);
      forms = next;
    }
    return forms;
  }

  private exactMatch(referenceIndex: number, tokenIndex: number, tokens: readonly string[]): ExactMatch | null {
    // Prefer ordinary boundaries, but tolerate ASR splitting a clitic or
    // merging up to three adjacent canonical words. Never edit consonants.
    for (let total = 2; total <= 6; total += 1) {
      for (let referenceCount = 1; referenceCount <= 3; referenceCount += 1) {
        const tokenCount = total - referenceCount;
        if (tokenCount < 1 || tokenCount > 3 || tokenIndex + tokenCount > tokens.length || referenceIndex + referenceCount > this.words.length) continue;
        if (this.joinedReferenceForms(referenceIndex, referenceCount).has(tokens.slice(tokenIndex, tokenIndex + tokenCount).join(''))) return { referenceCount, tokenCount };
      }
    }
    return null;
  }

  private anchorLength(referenceIndex: number, tokenIndex: number, tokens: readonly string[]): number {
    let matched = 0;
    let r = referenceIndex;
    let t = tokenIndex;
    while (t < tokens.length && matched < this.minSkipEvidence) {
      const match = this.exactMatch(r, t, tokens);
      if (!match) break;
      matched += match.referenceCount;
      r += match.referenceCount;
      t += match.tokenCount;
    }
    return matched;
  }

  private consecutiveMatch(referenceIndex: number, tokenIndex: number, tokens: readonly string[]): ExactMatch {
    let r = referenceIndex;
    let t = tokenIndex;
    while (t < tokens.length) {
      const match = this.exactMatch(r, t, tokens);
      if (!match) break;
      r += match.referenceCount;
      t += match.tokenCount;
    }
    return { referenceCount: r - referenceIndex, tokenCount: t - tokenIndex };
  }

  // A correctly recited long word can still arrive with a slightly wrong
  // spelling. Accept a small edit only when the word is anchored — the
  // previous reference word already matched, or the next word matches exactly
  // — and the token is not itself a different canonical word in the
  // reference. Near matches never feed omission or backtrack evidence.
  private nearMatch(referenceIndex: number, tokenIndex: number, tokens: readonly string[], result: AlignmentAttempt): ExactMatch | null {
    if (this.maxNearEdits === 0) return null;
    const word = this.words[referenceIndex];
    const token = tokens[tokenIndex];
    if (!word || token === undefined) return null;
    const anchored = (referenceIndex > 0 && (this.confirmed.has(referenceIndex - 1) || result.matches.has(referenceIndex - 1)))
      || this.exactMatch(referenceIndex + 1, tokenIndex + 1, tokens) !== null;
    if (!anchored) return null;
    const owners = this.formOwners.get(token);
    if (owners && [...owners].some((index) => index !== referenceIndex)) return null;
    for (const form of word.forms) {
      if (token.length < 4 || form.length < 4) continue;
      const budget = Math.min(this.maxNearEdits, Math.max(form.length, token.length) >= 7 ? 2 : 1);
      if (editDistance(form, token, budget) <= budget) return { referenceCount: 1, tokenCount: 1 };
      // Recognizer confusions inside letter classes are cheaper than real
      // mistakes, but only non-words may use the discount: a token that is
      // itself a canonical word is treated as a genuine substitution.
      if (this.knownWords !== null && !this.knownWords.has(token)
          && confusionDistance(form, token, budget * 2) <= budget * 2) return { referenceCount: 1, tokenCount: 1 };
    }
    return null;
  }

  private omissionGap(referenceIndex: number, tokenIndex: number, tokens: readonly string[], beforeIndex = this.words.length): { offset: number; evidencePosition: number } | null {
    const evidencePositions = [tokenIndex];
    if (tokenIndex + 1 < tokens.length && !this.exactMatch(referenceIndex, tokenIndex + 1, tokens)) evidencePositions.push(tokenIndex + 1);
    for (const evidencePosition of evidencePositions) {
      for (let offset = 1; offset <= this.maxSkip && referenceIndex + offset < beforeIndex; offset += 1) {
        if (this.anchorLength(referenceIndex + offset, evidencePosition, tokens) >= this.minSkipEvidence) return { offset, evidencePosition };
      }
    }
    return null;
  }

  private laterAnchor(referenceIndex: number, tokenIndex: number, tokens: readonly string[]): { position: number; token: number } | null {
    const needed = this.minSkipEvidence + 1;
    const limit = Math.min(this.words.length, referenceIndex + this.maxFollowJump + 1);
    for (let token = tokenIndex + 1; token + needed <= tokens.length; token += 1) {
      for (let position = referenceIndex; position < limit; position += 1) {
        if (this.consecutiveMatch(position, token, tokens).referenceCount >= needed) return { position, token };
      }
    }
    return null;
  }

  private omissionEvidence(referenceIndex: number, tokenIndex: number, tokens: readonly string[], beforeIndex = this.words.length): number | null {
    return this.omissionGap(referenceIndex, tokenIndex, tokens, beforeIndex)?.evidencePosition ?? null;
  }

  private align(tokens: readonly string[], baseCursor: number, isFinal: boolean, hardCut = false): AlignmentAttempt {
    // The forward frontier never loses existing credit. A repair may begin
    // behind it, but cannot consume new words before the held word is heard.
    const result: AlignmentAttempt = { matches: new Set(), blockedIndex: this.blockedIndex, activeIndex: null, partialIndex: null, nextCursor: this.cursor, ignoredTokens: 0, issue: this.continuePast ? null : this.committedIssue, issues: [], stopIndex: null, leadingReanchor: false, cutIndex: null };
    let r = baseCursor;
    let t = 0;
    while (t < tokens.length) {
      let match = this.exactMatch(r, t, tokens);
      const expected = this.words[r]?.word;
      const chapterStart = expected?.verseId === 1 && expected.position === 1;
      const initialOpening = t === 0 && baseCursor === 0 && this.confirmed.size === 0 && result.matches.size === 0;
      const chapterBoundary = chapterStart && expected.chapterId !== 9 && r > 0 && r === result.nextCursor
        && this.words[r - 1].word.chapterId + 1 === expected.chapterId
        && (this.confirmed.has(r - 1) || result.matches.has(r - 1));
      if (!match && (initialOpening || chapterBoundary) && result.blockedIndex === null && !result.issue) {
        // Recognized recitation openers are not words of the selected verse.
        // Accept only these complete literal phrases, and only when followed
        // by two exact words at the current position. A selected basmala takes
        // the ordinary match above; after istiatha it likewise earns credit.
        // This must never become a general search past unknown leading text.
        // At an actual chapter transition only its basmala is an opener; it
        // cannot be used within a verse or to bypass an outstanding repair.
        // Chapter 9 has no basmala opener. Al-Fatihah's canonical basmala is
        // handled by ordinary exact matches and keeps its normal word credit.
        const preambles = initialOpening ? RECITATION_PREAMBLES : [BASMALA];
        for (const preamble of preambles) {
          if (chapterStart && expected.chapterId === 9 && preamble !== ISTIATHA) continue;
          if (!preamble.every((token, index) => tokens[t + index] === token)) continue;
          if (this.anchorLength(r, t + preamble.length, tokens) < 2) continue;
          t += preamble.length;
          match = this.exactMatch(r, t, tokens);
          break;
        }
      }
      if (match && r > 0 && this.maxBacktrack > 0) {
        // The next word can also occur in a recently recited phrase. Prefer a
        // known backward phrase only when its exact continuation explains more
        // of this transcript than the forward match. A tie still reads forward;
        // a single repeated word cannot establish this stronger context.
        let best = this.consecutiveMatch(r, t, tokens);
        let bestIndex = r;
        if (best.tokenCount < tokens.length - t) {
          for (let previous = r - 1; previous >= Math.max(0, r - Math.max(this.maxBacktrack, this.maxPhraseBacktrack)); previous -= 1) {
            const known = this.confirmed.has(previous) || result.matches.has(previous);
            if (!known) continue;
            const backward = this.consecutiveMatch(previous, t, tokens);
            if (backward.referenceCount >= this.minSkipEvidence && backward.tokenCount > best.tokenCount) { best = backward; bestIndex = previous; }
          }
        }
        if (bestIndex !== r) { r = bestIndex; match = this.exactMatch(r, t, tokens); }
      }
      if (!match) {
        // Repeated/corrected nearby phrases take priority over jumping ahead.
        // A single already-seen word can repeat without consuming a new word.
        for (let previous = r - 1; previous >= Math.max(0, r - Math.max(this.maxBacktrack, this.maxPhraseBacktrack)); previous -= 1) {
          const repeated = this.exactMatch(previous, t, tokens);
          if (!repeated) continue;
          const known = this.confirmed.has(previous) || result.matches.has(previous);
          // Past the near range a repeat needs a known phrase anchored by
          // consecutive exact words; a lone far word is not trusted.
          if (previous < r - this.maxBacktrack) {
            if (known && this.anchorLength(previous, t, tokens) >= this.minSkipEvidence) { r = previous; match = repeated; break; }
            continue;
          }
          if (known || this.anchorLength(previous, t, tokens) >= this.minSkipEvidence) { r = previous; match = repeated; break; }
        }
      }
      if (!match) {
        // A repeat can stop before its old endpoint and resume new speech.
        // Move forward only when that speech actually matches, no repair is
        // pending, and the tokens do not establish an error inside the repeat.
        // An unknown word must retain the repeated position for classification.
        if (r < result.nextCursor && result.blockedIndex === null && !result.issue) {
          const forward = this.exactMatch(result.nextCursor, t, tokens);
          if (forward && this.omissionEvidence(r, t, tokens, result.nextCursor) === null
            && this.anchorLength(r, t + 1, tokens) < this.minSkipEvidence) {
            r = result.nextCursor;
            match = forward;
          }
        }
      }
      if (!match) match = this.nearMatch(r, t, tokens, result);
      if (!match && t === 0 && tokens.length > 1 && result.matches.size === 0 && this.maxLeadingSkip > 0) {
        // A phrase the recognizer cut mid-speech (forced commit plus its carried
        // overlap) can open with clipped or spurious tokens. Step over up to
        // maxLeadingSkip of them — smallest k first — only when the words after
        // clearly re-anchor. For k = 1: at least minSkipEvidence exact words
        // re-reading recently confirmed text, or — for a token that is not
        // itself any reference word — the expected position, possibly as a
        // near match whose follower is exact. Farther back than maxBacktrack
        // the re-read needs one more exact word of evidence, matching the
        // phrase-backtrack rule above. For k >= 2 every skipped token must be
        // non-reference and the anchor needs minSkipEvidence + 1 exact words,
        // at the cursor or at a confirmed position behind. This stays a bounded
        // prefix skip, never a search past unknown leading text.
        let skip = 0;
        const limit = Math.min(this.maxLeadingSkip, tokens.length - 1);
        const anchoredAt = (index: number, k: number, needed: number) => this.consecutiveMatch(index, k, tokens).referenceCount >= needed;
        for (let k = 1; k <= limit && skip === 0; k += 1) {
          if (k > 1) {
            let clean = true;
            for (let i = 0; i < k && clean; i += 1) if (this.formOwners.has(tokens[i])) clean = false;
            if (!clean) break;
          }
          const needed = k === 1 ? this.minSkipEvidence : this.minSkipEvidence + 1;
          let behind = false;
          for (let previous = r - 1; previous >= Math.max(0, r - Math.max(this.maxBacktrack, this.maxPhraseBacktrack)) && !behind; previous -= 1) {
            const threshold = previous >= r - this.maxBacktrack ? needed : Math.max(needed, this.minSkipEvidence + 1);
            if (this.confirmed.has(previous) && anchoredAt(previous, k, threshold)) behind = true;
          }
          if (behind) { skip = k; break; }
          if (k === 1) {
            // A clipped expected word may also re-anchor as a near match, but
            // only when the token after it is the next word exactly — a
            // confirmed predecessor alone must not let leading text slide in.
            const nearAnchored = this.nearMatch(r, 1, tokens, result) !== null && this.exactMatch(r + 1, 2, tokens) !== null;
            if (!this.formOwners.has(tokens[0]) && (anchoredAt(r, 1, this.minSkipEvidence) || nearAnchored)) skip = 1;
            // The carried overlap is often a real word — the one before the
            // cut. Step over it too when the expected position then reads on
            // for minSkipEvidence + 1 exact words.
            else if (anchoredAt(r, 1, this.minSkipEvidence + 1)) skip = 1;
          } else if (anchoredAt(r, k, needed)) {
            skip = k;
          }
        }
        if (skip > 0) { t = skip; continue; }
      }
      if (!match && t === 0 && r === this.cutIndex && result.matches.size === 0 && !result.issue && result.blockedIndex === null) {
        // The previous final was cut inside this word. The new phrase either
        // opens on the words right after it, or opens on the word's leftover
        // pieces (one or two tokens, "ويرجى الأرض" for "والأرض") and then
        // carries on. That is the recognizer's cut, not an omission — count
        // the word. Leftover pieces need one more exact word of proof.
        let remnant = -1;
        for (let k = 0; k <= 2 && remnant < 0; k += 1) {
          const proven = k === 0
            ? this.anchorLength(r + 1, 0, tokens) >= this.minSkipEvidence
            : this.consecutiveMatch(r + 1, k, tokens).referenceCount >= this.minSkipEvidence + 1;
          if (proven) remnant = k;
        }
        if (remnant >= 0) {
          result.matches.add(r);
          result.activeIndex = r;
          result.ignoredTokens += remnant;
          t = remnant;
          r += 1;
          result.nextCursor = Math.max(result.nextCursor, r);
          continue;
        }
      }
      if (!match && this.continuePast) {
        // The same omission evidence that would hold the position instead
        // reports the word and resumes at the anchor: a wrongly flagged or
        // genuinely missed word stays reviewable while the reciter continues.
        const gap = this.omissionGap(r, t, tokens);
        if (gap) {
          if (isFinal) {
            result.issues.push({
              kind: gap.evidencePosition === t ? 'skipped' : 'different',
              wordKey: this.words[r].key,
              heardText: tokens[t],
            });
            for (let crossed = r + 1; crossed < r + gap.offset; crossed += 1) {
              result.issues.push({ kind: 'skipped', wordKey: this.words[crossed].key, heardText: tokens[t] });
            }
            result.issue = result.issues[0] ?? null;
          }
          r += gap.offset;
          t = gap.evidencePosition;
          continue;
        }
        // One unexpected token before two exact expected words is an added
        // word; in this mode it costs the token, not the following words.
        if (this.anchorLength(r, t + 1, tokens) >= this.minSkipEvidence) {
          if (isFinal) {
            result.issues.push({ kind: 'extra', wordKey: this.words[r].key, heardText: tokens[t] });
            result.issue = result.issues[0] ?? null;
          }
          t += 1;
          continue;
        }
        // The recognizer can jump past unrecited words entirely — farther than
        // the omission lookahead reaches — leaving the cursor permanently
        // behind in keep-following mode. Re-anchor at the nearest position
        // ahead proven by minSkipEvidence + 1 consecutive exact words, and on
        // a final report every crossed word as skipped so it stays reviewable.
        if (this.maxFollowJump > 0) {
          let jumped = false;
          const limit = Math.min(this.words.length, r + this.maxFollowJump + 1);
          for (let position = r + this.maxSkip + 1; position < limit; position += 1) {
            if (this.consecutiveMatch(position, t, tokens).referenceCount < this.minSkipEvidence + 1) continue;
            if (isFinal) {
              for (let crossed = r; crossed < position; crossed += 1) {
                result.issues.push({ kind: 'skipped', wordKey: this.words[crossed].key, heardText: tokens[t] });
              }
              result.issue = result.issues[0] ?? null;
            }
            r = position;
            jumped = true;
            break;
          }
          if (jumped) continue;
        }
        // A long forced-commit final can garble adjacent words and then read
        // on cleanly. Rather than discard the rest, step over unexplained
        // tokens to the nearest later token that opens minSkipEvidence + 1
        // consecutive exact words, at or ahead of the cursor within the
        // follow-jump bound. Crossed words are reported; an insertion that
        // crosses no word is an added word, except before any match, where it
        // is usually audio carried over from the previous forced commit.
        if (isFinal && this.maxFollowJump > 0) {
          const landing = this.laterAnchor(r, t, tokens);
          if (landing) {
            if (landing.position === r) {
              if (result.matches.size > 0) result.issues.push({ kind: 'extra', wordKey: this.words[r].key, heardText: tokens[t] });
            } else {
              for (let crossed = r; crossed < landing.position; crossed += 1) {
                result.issues.push({ kind: crossed === r ? 'different' : 'skipped', wordKey: this.words[crossed].key, heardText: tokens[t] });
              }
            }
            result.issue = result.issues[0] ?? null;
            if (result.matches.size === 0) result.leadingReanchor = true;
            result.ignoredTokens += landing.token - t;
            r = landing.position;
            t = landing.token;
            continue;
          }
        }
      }
      if (!match && !this.continuePast) {
        // Exact later context can establish a likely omission, but cannot
        // advance over it. End this hypothesis at the first unresolved word:
        // a later occurrence of the same word must not masquerade as a repair.
        // A cumulative revision is re-aligned from baseCursor; a new utterance
        // can explicitly supply the missing word without replaying later text.
        // ASR can substitute one unknown token for the missing word. Look
        // exactly one token beyond that substitution for the same strong
        // later anchor. Never look past a correctly heard expected word: that
        // could be an insertion, not evidence that the user omitted the word.
        const evidencePosition = this.omissionEvidence(r, t, tokens);
        // A pending final issue owns this repair attempt. A different failed
        // restart must not give its compatibility blocker another position.
        if (evidencePosition !== null && !result.issue) {
          result.blockedIndex = r;
          // Keep the historical blocker fields for older consumers, but
          // distinguish a substituted word from a directly skipped word.
          if (isFinal) result.issue = {
            kind: evidencePosition === t ? 'skipped' : 'different',
            wordKey: this.words[r].key,
            heardText: tokens[t],
          };
        }
        // One unexpected token before two exact expected words is an added
        // word. Those later words provide context only; none earn credit until
        // a fresh retry supplies the held word without the extra token.
        if (isFinal && !result.issue && this.anchorLength(r, t + 1, tokens) >= this.minSkipEvidence) result.issue = {
          kind: 'extra', wordKey: this.words[r].key, heardText: tokens[t],
        };
        // Beyond the single-word lookahead the position would otherwise stay
        // behind in silence while the reciter reads on. Two cases still prove
        // the held word was missed: several words replaced one for one before
        // the text resumes exactly, or the speech reading on from a later
        // position for minSkipEvidence + 1 consecutive exact words. Either
        // holds here with a report; nothing ahead is credited.
        if (isFinal && !result.issue && result.blockedIndex === null && this.words[r]) {
          let kind: RecitationIssue['kind'] | null = null;
          for (let k = 2; k <= this.maxSkip && kind === null; k += 1) {
            if (this.anchorLength(r + k, t + k, tokens) >= this.minSkipEvidence) kind = 'different';
          }
          if (kind === null && this.maxFollowJump > 0) {
            const limit = Math.min(this.words.length, r + this.maxFollowJump + 1);
            for (let position = r + 1; position < limit && kind === null; position += 1) {
              if (this.consecutiveMatch(position, t, tokens).referenceCount >= this.minSkipEvidence + 1) kind = 'skipped';
            }
            if (kind === null) {
              const landing = this.laterAnchor(r, t, tokens);
              if (landing && landing.position > r) kind = 'different';
            }
          }
          if (kind !== null) {
            result.blockedIndex = r;
            result.issue = { kind, wordKey: this.words[r].key, heardText: tokens[t] };
          }
        }
      }
      if (match) {
        for (let index = r; index < r + match.referenceCount; index += 1) result.matches.add(index);
        result.activeIndex = r + match.referenceCount - 1;
        r += match.referenceCount;
        t += match.tokenCount;
        result.nextCursor = Math.max(result.nextCursor, r);
        if (result.blockedIndex !== null && result.matches.has(result.blockedIndex)) {
          result.blockedIndex = null;
        }
        if (this.continuePast) {
          // Hearing the flagged word repairs a skipped or substituted report;
          // an extra word is not retracted by the expected word still matching.
          const open = result.issues.filter((item) => item.kind === 'extra' || !result.matches.has(this.keys.get(item.wordKey)!));
          if (open.length !== result.issues.length) { result.issues = open; result.issue = open[0] ?? null; }
        } else if (result.issue && result.matches.has(this.keys.get(result.issue.wordKey)!)) result.issue = null;
        continue;
      }
      // The unfinished final word may itself be split into several ASR tokens
      // (for example, "و إيا" while hearing "وإياك"). Treat the complete suffix
      // as replaceable partial evidence without confirming any of that word.
      const prefix = tokens.slice(t).join('');
      const unfinished = tokens.length - t <= 3 && prefix.length >= 2 && [...(this.words[r]?.forms ?? [])].some((form) => form.length > prefix.length && form.startsWith(prefix));
      if (!isFinal && unfinished) result.partialIndex = r;
      else {
        result.ignoredTokens += tokens.length - t;
        result.activeIndex = r;
        if (isFinal) result.stopIndex = r;
        // At a phrase ending there may be no later anchor. Two exact words in
        // this utterance and one complete unexpected word still identify the
        // held position. Truncated prefixes and isolated later canonical words
        // remain uncertain; they cannot distinguish a cutoff from an omission.
        const couldBeLaterWord = Array.from({ length: this.maxSkip }, (_, index) => r + index + 1)
          .some((index) => this.exactMatch(index, t, tokens));
        // A word cut off at the phrase end: a heard prefix of three letters or
        // more, or on a hard cut one unexplained token standing where it was.
        const garbledByCut = hardCut && tokens.length - t === 1 && !couldBeLaterWord && result.blockedIndex === null && !result.issue;
        if (isFinal && this.words[r] && ((unfinished && prefix.length >= 3) || garbledByCut)) result.cutIndex = r;
        if (isFinal && !result.issue && !unfinished && !hardCut && this.words[r]
          && tokens.length - t === 1 && result.matches.size >= this.minSkipEvidence && !couldBeLaterWord) {
          const issue: RecitationIssue = { kind: 'different', wordKey: this.words[r].key, heardText: tokens[t] };
          if (this.continuePast) { result.issues.push(issue); result.issue = result.issues[0] ?? null; }
          else result.issue = issue;
        }
      }
      break;
    }
    return result;
  }
}
