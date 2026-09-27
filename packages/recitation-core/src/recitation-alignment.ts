/** Conservative text alignment, not pronunciation or recitation assessment.
 * Supply Quran words in reading order, beginning at the selected verse. Extend
 * the reference with the adjacent page before it is needed. Each ASR utterance
 * must retain one stable ID across cumulative partials and its single final.
 * Partials are replaceable; only final transcripts confirm canonical words.
 * A hypothesis stops at its first unresolved word. Later words must be heard
 * again after a correction; omitted words are never crossed or filled in.
 * A long word anchored by a neighbouring exact match may be accepted with a
 * bounded spelling difference; everything else still requires exact forms.
 */
export type RecitationReferenceWord = {
  id: number;
  chapterId: number;
  verseId: number;
  position: number;
  text: string;
};

export type TranscriptUpdate = { utteranceId: string; text: string; isFinal: boolean };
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
  /** At least this many exact later words are needed to identify an omission. Default: 2. */
  minSkipEvidenceWords?: number;
  /** Reject unusually large utterances rather than silently truncate them. Default: 240. */
  maxTranscriptTokens?: number;
  /** Accept a token that differs from the expected word by at most this many
   * edits when anchored by a neighbouring exact match. 0 disables. Default: 2. */
  maxNearMatchEdits?: number;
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
};

const ARABIC_MARKS = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/g;
const ARABIC_LETTERS = /[^\u0621-\u063a\u0641-\u064a\u066e-\u066f\u0671-\u06d3\u06fa-\u06fc]/g;
const ISTIATHA = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'];
const BASMALA = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
const RECITATION_PREAMBLES = [ISTIATHA, [...ISTIATHA, ...BASMALA], BASMALA];

/** Removes vocalization and presentation differences without deleting lexical
 * consonants. In particular, ta marbuta and ha remain distinct. */
export function normalizeArabic(text: string): string {
  return text.normalize('NFKC')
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
  const modernWaw = text.replace(/و[\u064b-\u065f]*\u0670/g, 'ا');
  const forms = new Set([text, modernWaw, text.replace(/\u0670/g, 'ا'), modernWaw.replace(/\u0670/g, 'ا')].map(normalizeArabic));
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
  private retiredIds = new Set<string>();
  private cursor = 0;
  private committedActiveIndex: number | null = null;
  private current: { id: string; baseCursor: number; signature: string; final: boolean } | null = null;
  private attempt: AlignmentAttempt | null = null;
  private readonly maxSkip: number;
  private readonly maxBacktrack: number;
  private readonly minSkipEvidence: number;
  private readonly maxTokens: number;
  private readonly maxNearEdits: number;

  /** Non-production instrumentation: populated only while the conformance
   * recorder flag is set, letting the Dart port replay identical inputs. */
  readonly __ctorArgs?: readonly [readonly RecitationReferenceWord[], AlignmentOptions];

  constructor(referenceWords: readonly RecitationReferenceWord[], options: AlignmentOptions = {}) {
    if ((globalThis as { __RECORD_CONFORMANCE__?: boolean }).__RECORD_CONFORMANCE__) this.__ctorArgs = [referenceWords, options];
    this.maxSkip = boundedOption(options.maxSkipWords, 3, 0, 8);
    this.maxBacktrack = boundedOption(options.maxBacktrackWords, 8, 0, 24);
    this.minSkipEvidence = boundedOption(options.minSkipEvidenceWords, 2, 2, 6);
    this.maxTokens = boundedOption(options.maxTranscriptTokens, 240, 8, 1000);
    this.maxNearEdits = boundedOption(options.maxNearMatchEdits, 2, 0, 2);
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
      const issueIndex = this.committedIssue ? this.keys.get(this.committedIssue.wordKey) : undefined;
      const baseCursor = Math.min(this.cursor, this.blockedIndex ?? this.cursor, issueIndex ?? this.cursor);
      this.current = { id: update.utteranceId, baseCursor, signature: '', final: false };
      this.attempt = null;
    }
    const tokens = transcriptTokens(update.text);
    const signature = JSON.stringify([tokens, update.isFinal]);
    if (signature === this.current.signature) return this.getSnapshot();
    this.current.signature = signature;
    this.current.final = update.isFinal;
    // Refuse excessive input as uncertain; truncation could hide a correction
    // at the end and falsely confirm the beginning of a revised transcript.
    this.attempt = tokens.length > this.maxTokens
      ? { matches: new Set(), blockedIndex: this.blockedIndex, activeIndex: null, partialIndex: null, nextCursor: this.cursor, ignoredTokens: tokens.length, issue: this.committedIssue }
      : this.align(tokens, this.current.baseCursor, update.isFinal);
    if (update.isFinal) {
      for (const index of this.attempt.matches) this.confirmed.add(index);
      this.blockedIndex = this.attempt.blockedIndex;
      this.committedIssue = this.attempt.issue;
      this.cursor = Math.max(this.cursor, this.attempt.nextCursor);
      if (this.attempt.activeIndex !== null && this.attempt.partialIndex === null) this.committedActiveIndex = this.attempt.activeIndex;
      this.retiredIds.add(update.utteranceId);
    }
    return this.getSnapshot();
  }

  getSnapshot(): AlignmentSnapshot {
    const attempt = this.attempt;
    const tentative = this.current?.final ? new Set<number>() : new Set([...(attempt?.matches ?? [])].filter((index) => !this.confirmed.has(index)));
    const blockedIndex = attempt ? attempt.blockedIndex : this.blockedIndex;
    const issue = attempt ? attempt.issue : this.committedIssue;
    const keys = (indices: Iterable<number>) => [...indices].sort((a, b) => a - b).map((index) => this.words[index].key);
    const activeIndex = blockedIndex ?? (issue ? this.keys.get(issue.wordKey) : null) ?? attempt?.partialIndex ?? attempt?.activeIndex ?? this.committedActiveIndex;
    const forwardCursor = Math.max(this.cursor, attempt?.nextCursor ?? this.cursor);
    const issueIndex = issue ? this.keys.get(issue.wordKey) : undefined;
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
      skippedWordKeys: blockedIndex === null ? [] : keys([blockedIndex]),
      ignoredTokenCount: attempt?.ignoredTokens ?? 0,
      uncertain: issue !== null || blockedIndex !== null || (attempt?.ignoredTokens ?? 0) > 0 || attempt?.partialIndex != null,
      issue: issue ? { ...issue } : null,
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
    }
    return null;
  }

  private omissionEvidence(referenceIndex: number, tokenIndex: number, tokens: readonly string[], beforeIndex = this.words.length): number | null {
    const evidencePositions = [tokenIndex];
    if (tokenIndex + 1 < tokens.length && !this.exactMatch(referenceIndex, tokenIndex + 1, tokens)) evidencePositions.push(tokenIndex + 1);
    for (const evidencePosition of evidencePositions) {
      for (let offset = 1; offset <= this.maxSkip && referenceIndex + offset < beforeIndex; offset += 1) {
        if (this.anchorLength(referenceIndex + offset, evidencePosition, tokens) >= this.minSkipEvidence) return evidencePosition;
      }
    }
    return null;
  }

  private align(tokens: readonly string[], baseCursor: number, isFinal: boolean): AlignmentAttempt {
    // The forward frontier never loses existing credit. A repair may begin
    // behind it, but cannot consume new words before the held word is heard.
    const result: AlignmentAttempt = { matches: new Set(), blockedIndex: this.blockedIndex, activeIndex: null, partialIndex: null, nextCursor: this.cursor, ignoredTokens: 0, issue: this.committedIssue };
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
          for (let previous = r - 1; previous >= Math.max(0, r - this.maxBacktrack); previous -= 1) {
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
        for (let previous = r - 1; previous >= Math.max(0, r - this.maxBacktrack); previous -= 1) {
          const repeated = this.exactMatch(previous, t, tokens);
          if (!repeated) continue;
          const known = this.confirmed.has(previous) || result.matches.has(previous);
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
      if (!match) {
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
        if (result.issue && result.matches.has(this.keys.get(result.issue.wordKey)!)) result.issue = null;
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
        // At a phrase ending there may be no later anchor. Two exact words in
        // this utterance and one complete unexpected word still identify the
        // held position. Truncated prefixes and isolated later canonical words
        // remain uncertain; they cannot distinguish a cutoff from an omission.
        const couldBeLaterWord = Array.from({ length: this.maxSkip }, (_, index) => r + index + 1)
          .some((index) => this.exactMatch(index, t, tokens));
        if (isFinal && !result.issue && !unfinished && this.words[r]
          && tokens.length - t === 1 && result.matches.size >= this.minSkipEvidence && !couldBeLaterWord) result.issue = {
          kind: 'different', wordKey: this.words[r].key, heardText: tokens[t],
        };
      }
      break;
    }
    return result;
  }
}
