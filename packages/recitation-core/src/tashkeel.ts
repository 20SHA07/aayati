/** Diacritic (tashkeel) comparison for words the aligner already matched.
 *
 * The recognizer reports harakat only on some tokens. A word is graded only
 * on the letters where the heard text actually carries a vocalic mark — an
 * unmarked heard letter is silence, not a claim. Flags therefore mean
 * "the engine heard different vowels", never "a vowel was missing".
 *
 * Pronunciation rules (makhraj, ghunnah, madd length) are out of reach for a
 * text transcript; this is a spelling-of-vowels check, surfaced as a review
 * suggestion rather than an error.
 */

const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/;
const ARABIC_LETTER = /[ء-غف-يٮٯٱ-ۓۺ-ۼ]/;
// The marks that carry vowel/sound information worth grading: tanween,
// harakat, shaddah, sukun, maddah and hamza above/below. Dagger alif (ٰ),
// small-letter annotations (ٖ-ٟ) and pause signs (ۖ+) are orthographic or
// recitation-cue marks, not vowel choices, and are never compared.
const GRADED_MARK = /[ً-ٕ]/;
// The Uthmani script writes sukun as ۡ (U+06DF small high rounded zero) and
// tanween as small cues — ٖ (U+0656 implied kasra) and ٗ (U+0657 implied
// fatha) — all outside the graded range. They denote pronounced vowels the
// recognizer reports as ordinary harakat, so fold them onto the plain marks
// before comparing; otherwise canonical "no mark" wrongly flags correct ASR.
const MARK_EQUIVALENTS: Record<string, string> = { 'ۡ': 'ْ', 'ٖ': 'ٍ', 'ٗ': 'ً' };


export type TashkeelLetter = { letter: string; marks: string[]; raw: string };
export type TashkeelMarkDiff = { letterIndex: number; letter: string; expected: string[]; heard: string[] };
export type TashkeelWordReport = {
  wordKey: string;
  /** Raw heard letters and marks covering this word. */
  heardText: string;
  /** Letters where the engine reported vocalization conflicting with the
   * canonical text. Empty means every reported mark agreed. */
  diffs: TashkeelMarkDiff[];
  /** Letters where the engine reported at least one graded mark. Zero means
   * the report carries no evidence and should resolve nothing. */
  gradedLetters: number;
};

function normalizeLetter(char: string): string {
  return char.normalize('NFKC')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ی/g, 'ي')
    .replace(/ک/g, 'ك');
}

/** Split text into letters with the marks attached to each. Non-Arabic
 * characters are dropped so merged or split ASR tokens still form one
 * continuous letter stream. */
export function decomposeWord(text: string): TashkeelLetter[] {
  const letters: TashkeelLetter[] = [];
  for (const raw of text.normalize('NFKC')) {
    if (ARABIC_MARKS.test(raw)) {
      const letter = letters.at(-1);
      if (letter) { letter.marks.push(raw.normalize('NFKC')); letter.raw += raw; }
    } else if (ARABIC_LETTER.test(raw)) {
      letters.push({ letter: normalizeLetter(raw), marks: [], raw });
    }
  }
  return letters;
}

function gradedMarks(marks: readonly string[]): string[] {
  return marks
    .filter((mark) => GRADED_MARK.test(mark) || mark in MARK_EQUIVALENTS)
    .map((mark) => MARK_EQUIVALENTS[mark] ?? mark)
    .sort();
}

function sameMarks(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((mark, index) => mark === b[index]);
}

/** The orthographic spellings the aligner accepts, kept with their marks.
 * Mirrors orthographicForms(): Uthmani spellings that omit a written alif get
 * a modern expansion; the dagger alif itself is a mark and stays ungraded. */
function decomposedForms(text: string): TashkeelLetter[][] {
  const modernWaw = text.replace(/و[ً-ٟ]*ٰ/g, 'ا');
  const variants = [text, modernWaw, text.replace(/ٰ/g, 'ا'), modernWaw.replace(/ٰ/g, 'ا')];
  const forms = new Map<string, TashkeelLetter[]>();
  for (const variant of variants) {
    const letters = decomposeWord(variant);
    const skeleton = letters.map((letter) => letter.letter).join('');
    if (skeleton && !forms.has(skeleton)) forms.set(skeleton, letters);
  }
  return [...forms.values()];
}

/** Earliest contiguous occurrence of the skeleton at or after `from`. */
function findRun(heard: readonly TashkeelLetter[], skeleton: readonly TashkeelLetter[], from: number): number {
  for (let start = from; start + skeleton.length <= heard.length; start += 1) {
    let index = 0;
    while (index < skeleton.length && heard[start + index].letter === skeleton[index].letter) index += 1;
    if (index === skeleton.length) return start;
  }
  return -1;
}

/** Grade each supplied word against the heard text, in reference order.
 * Words are the canonical reference words the aligner confirmed; the heard
 * text is the raw final transcript (diacritics intact). Reports cover every
 * word whose letter skeleton was found; `gradedLetters` distinguishes real
 * evidence from a silent engine. */
export function gradeTashkeel(words: readonly { key: string; text: string }[], heardText: string): TashkeelWordReport[] {
  const heard = decomposeWord(heardText);
  const reports: TashkeelWordReport[] = [];
  let cursor = 0;
  for (const word of words) {
    let best: { start: number; letters: TashkeelLetter[] } | null = null;
    for (const form of decomposedForms(word.text)) {
      const start = findRun(heard, form, cursor);
      if (start !== -1 && (!best || start < best.start)) best = { start, letters: form };
    }
    if (!best) continue;
    const diffs: TashkeelMarkDiff[] = [];
    let graded = 0;
    let heardTextOut = '';
    for (let index = 0; index < best.letters.length; index += 1) {
      const heardLetter = heard[best.start + index];
      heardTextOut += heardLetter.raw;
      const heardMarks = gradedMarks(heardLetter.marks);
      if (heardMarks.length) graded += 1;
      const expectedMarks = gradedMarks(best.letters[index].marks);
      // Flag only contradictory evidence: a written mark the engine heard
      // differently or partially dropped. A mark the engine adds where the
      // canonical letter carries none is ASR notation (it emits sukun and
      // tanween liberally on unwritten letters) — not a pronunciation claim.
      if (expectedMarks.length && heardMarks.length && !sameMarks(expectedMarks, heardMarks)) {
        diffs.push({ letterIndex: index, letter: best.letters[index].letter, expected: expectedMarks, heard: heardMarks });
      }
    }
    reports.push({ wordKey: word.key, heardText: heardTextOut, diffs, gradedLetters: graded });
    cursor = best.start + best.letters.length;
  }
  return reports;
}

/** Short human-readable summary of a report's diffs, e.g. "م: ِ → َ". */
export function describeTashkeelDiffs(report: TashkeelWordReport): string {
  return report.diffs.map((diff) => `${diff.letter}: ${diff.expected.join('') || '∅'} → ${diff.heard.join('')}`).join('، ');
}
