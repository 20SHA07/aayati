// Tajweed colouring data model and the standalone knowledge-quiz logic shared
// by the web and mobile apps. Word markup comes from the generated
// packages/quran-data/assets/tajweed-v1.json ("c:v:p" → "[rule:text]" tokens);
// rules are never inferred from plain text.
import { VERSE_WORD_COUNTS } from './quran-word-index.js';

export type TajweedSpan = { rule: string | null; text: string };

export const TAJWEED_COLORS: Record<string, string> = {
  ham_wasl: '#AAAAAA',
  slnt: '#AAAAAA',
  laam_shamsiyah: '#AAAAAA',
  custom_alef_maksora: '#AAAAAA',
  madda_normal: '#537FFF',
  madda_permissible: '#4050FF',
  madda_necessary: '#000EBC',
  madda_obligatory: '#2144C1',
  madda_obligatory_monfasel: '#2144C1',
  madda_obligatory_mottasel: '#2144C1',
  qalaqah: '#DD0008',
  ikhafa: '#9400A8',
  ikhafa_shafawi: '#D500B7',
  iqlab: '#26BFFD',
  idgham_ghunnah: '#169777',
  idgham_wo_ghunnah: '#169200',
  idgham_shafawi: '#58B800',
  idgham_mutajanisayn: '#A1A1A1',
  idgham_mutaqaribayn: '#A1A1A1',
  ghunnah: '#FF7E1E',
  // izhar / tafkheem intentionally inherit the surrounding colour.
};

export const TAJWEED_LEGEND: Array<{ rule: string; name: string; note: string }> = [
  { rule: 'ham_wasl', name: 'Hamzat al-wasl', note: 'Silent connecting alif — drop it when joining from the previous word.' },
  { rule: 'slnt', name: 'Silent letter', note: 'Written but not pronounced.' },
  { rule: 'laam_shamsiyah', name: 'Shamsiyyah lām', note: 'The lām of al- merges into a sun letter.' },
  { rule: 'madda_normal', name: 'Natural madd', note: 'Two-beat lengthening.' },
  { rule: 'madda_permissible', name: 'Permissible madd', note: 'May be held two or four beats.' },
  { rule: 'madda_necessary', name: 'Necessary madd', note: 'Held about six beats.' },
  { rule: 'madda_obligatory', name: 'Obligatory madd', note: 'Held four to five beats.' },
  { rule: 'qalaqah', name: 'Qalqalah', note: 'Echoing bounce on ق ط ب ج د.' },
  { rule: 'ikhafa', name: 'Ikhfā’', note: 'Nūn sākinah hidden with nasal sound.' },
  { rule: 'ikhafa_shafawi', name: 'Ikhfā’ shafawī', note: 'Mīm sākinah hidden before ب.' },
  { rule: 'iqlab', name: 'Iqlāb', note: 'Nūn sākinah turns to mīm before ب.' },
  { rule: 'idgham_ghunnah', name: 'Idghām with ghunnah', note: 'Merge with nasal sound into ي ن م و.' },
  { rule: 'idgham_wo_ghunnah', name: 'Idghām without ghunnah', note: 'Merge without nasal sound into ل ر.' },
  { rule: 'idgham_shafawi', name: 'Idghām shafawī', note: 'Mīm sākinah merges into another mīm.' },
  { rule: 'idgham_mutajanisayn', name: 'Idghām mutajānisayn', note: 'Letters of the same articulation point merge.' },
  { rule: 'idgham_mutaqaribayn', name: 'Idghām mutaqāribayn', note: 'Nearby letters merge.' },
  { rule: 'ghunnah', name: 'Ghunnah', note: 'Two-beat nasal sound on ن or م shaddah.' },
];

/** Parse `[rule:text]` markup into flat spans. Unknown/malformed markup is
 * returned as plain text rather than breaking the word. */
export function parseTajweed(marked: string): TajweedSpan[] {
  const spans: TajweedSpan[] = [];
  const pattern = /\[([a-z_0-9-]+):([^\]]*)\]/g;
  let cursor = 0;
  for (const match of marked.matchAll(pattern)) {
    if (match.index > cursor) spans.push({ rule: null, text: marked.slice(cursor, match.index) });
    spans.push({ rule: match[1], text: match[2] });
    cursor = match.index + match[0].length;
  }
  if (cursor < marked.length) spans.push({ rule: null, text: marked.slice(cursor) });
  return spans;
}

export type TajweedFamilyId = 'madd' | 'nun-sakinah' | 'mim-sakinah' | 'articulation' | 'merging-silent';

export const TAJWEED_FAMILIES: ReadonlyArray<{ id: TajweedFamilyId; name: string; rules: readonly string[] }> = [
  { id: 'madd', name: 'Madd (lengthening)', rules: ['madda_normal', 'madda_permissible', 'madda_necessary', 'madda_obligatory'] },
  { id: 'nun-sakinah', name: 'Nūn sākinah & tanwīn', rules: ['ikhafa', 'iqlab', 'idgham_ghunnah', 'idgham_wo_ghunnah'] },
  { id: 'mim-sakinah', name: 'Mīm sākinah', rules: ['ikhafa_shafawi', 'idgham_shafawi'] },
  { id: 'articulation', name: 'Qalqalah & ghunnah', rules: ['qalaqah', 'ghunnah'] },
  { id: 'merging-silent', name: 'Merging & silent letters', rules: ['idgham_mutajanisayn', 'idgham_mutaqaribayn', 'ham_wasl', 'slnt', 'laam_shamsiyah'] },
];

export const QUIZZABLE_RULES: readonly string[] = TAJWEED_FAMILIES.flatMap((family) => family.rules);
const QUIZZABLE = new Set(QUIZZABLE_RULES);
const MADDA_OBLIGATORY_VARIANTS = new Set(['madda_obligatory_monfasel', 'madda_obligatory_mottasel']);

/** Quizzable rule id for a raw markup rule: madda_obligatory_monfasel|mottasel
 * fold into 'madda_obligatory'; custom_alef_maksora and unknown rules are
 * never asked about. */
export function quizRule(rule: string | null): string | null {
  if (rule == null) return null;
  if (MADDA_OBLIGATORY_VARIANTS.has(rule)) return 'madda_obligatory';
  return QUIZZABLE.has(rule) ? rule : null;
}

/** Distinct quizRule() values present in a marked word, in order of first
 * appearance. */
export function tajweedRulesIn(marked: string): string[] {
  const rules: string[] = [];
  for (const span of parseTajweed(marked)) {
    const rule = quizRule(span.rule);
    if (rule && !rules.includes(rule)) rules.push(rule);
  }
  return rules;
}

export type TajweedQuizScope = { family: TajweedFamilyId | 'all'; chapterId: number | null };

export function tajweedScopeKey(scope: TajweedQuizScope): string {
  return `${scope.family}:${scope.chapterId ?? 'all'}`;
}

export function validTajweedScope(value: unknown): value is TajweedQuizScope {
  if (!value || typeof value !== 'object') return false;
  const scope = value as TajweedQuizScope;
  const family = scope.family === 'all' || TAJWEED_FAMILIES.some((item) => item.id === scope.family);
  const chapter = scope.chapterId === null || (Number.isInteger(scope.chapterId) && scope.chapterId >= 1 && scope.chapterId <= 114);
  return family && chapter;
}

function scopeRules(scope: TajweedQuizScope): ReadonlySet<string> {
  if (scope.family === 'all') return QUIZZABLE;
  const family = TAJWEED_FAMILIES.find((item) => item.id === scope.family);
  return new Set(family?.rules ?? []);
}

const QUESTION_ID = /^(identify):(\d+):(\d+):(\d+):(\d+)$|^(find):(\d+):(\d+):([a-z_0-9-]+)$/;

/** Question ids for the scope in canonical order. `identify:c:v:p:spanIndex`
 * — one per span whose quizRule is in scope (spanIndex is the index in the
 * parseTajweed output). `find:c:v:rule` — one per (ayah, rule) pair where the
 * ayah has at most 25 words and at least one word carries the rule. */
export function tajweedQuestionCandidates(words: Record<string, string>, scope: TajweedQuizScope): string[] {
  if (!validTajweedScope(scope)) throw new RangeError('Choose a valid tajweed scope.');
  const inScope = scopeRules(scope);
  const chapters = scope.chapterId === null
    ? Array.from({ length: VERSE_WORD_COUNTS.length }, (_, index) => index + 1)
    : [scope.chapterId];
  const candidates: string[] = [];
  for (const chapterId of chapters) {
    const verses = VERSE_WORD_COUNTS[chapterId - 1];
    for (let verseId = 1; verseId <= verses.length; verseId++) {
      const count = verses[verseId - 1];
      const ayahRules: string[] = [];
      for (let position = 1; position <= count; position++) {
        const marked = words[`${chapterId}:${verseId}:${position}`];
        if (!marked) continue;
        const spans = parseTajweed(marked);
        for (let spanIndex = 0; spanIndex < spans.length; spanIndex++) {
          const rule = quizRule(spans[spanIndex].rule);
          if (rule && inScope.has(rule)) {
            candidates.push(`identify:${chapterId}:${verseId}:${position}:${spanIndex}`);
            if (!ayahRules.includes(rule)) ayahRules.push(rule);
          }
        }
      }
      if (count <= 25) for (const rule of ayahRules) candidates.push(`find:${chapterId}:${verseId}:${rule}`);
    }
  }
  return candidates;
}

/** Word keys (canonical order, unique) carrying at least one in-scope
 * quizzable rule — the guided drill's candidate pool. */
export function tajweedDrillCandidates(words: Record<string, string>, scope: TajweedQuizScope): string[] {
  if (!validTajweedScope(scope)) throw new RangeError('Choose a valid tajweed scope.');
  const inScope = scopeRules(scope);
  const chapters = scope.chapterId === null
    ? Array.from({ length: VERSE_WORD_COUNTS.length }, (_, index) => index + 1)
    : [scope.chapterId];
  const candidates: string[] = [];
  for (const chapterId of chapters) {
    const verses = VERSE_WORD_COUNTS[chapterId - 1];
    for (let verseId = 1; verseId <= verses.length; verseId++) {
      for (let position = 1; position <= verses[verseId - 1]; position++) {
        const marked = words[`${chapterId}:${verseId}:${position}`];
        if (marked && tajweedRulesIn(marked).some((rule) => inScope.has(rule))) {
          candidates.push(`${chapterId}:${verseId}:${position}`);
        }
      }
    }
  }
  return candidates;
}

/** Shuffled sample of up to `limit` candidates (partial Fisher-Yates with the
 * same clamping as createSpotTestBag). */
export function createTajweedQuestionBag(candidates: readonly string[], limit: number, random: () => number = Math.random): string[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new RangeError('Choose a bag size between 1 and 200.');
  const bag = [...candidates];
  const draw = Math.min(limit, bag.length);
  for (let i = 0; i < draw; i++) {
    const value = random();
    const j = i + Math.min(bag.length - 1 - i, Math.max(0, Math.floor((Number.isFinite(value) ? value : 0) * (bag.length - i))));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag.slice(0, draw);
}

export function validTajweedBag(bag: unknown, candidates: ReadonlySet<string> | null): bag is string[] {
  return Array.isArray(bag) && new Set(bag).size === bag.length
    && bag.every((id) => typeof id === 'string' && QUESTION_ID.test(id) && (!candidates || candidates.has(id)));
}

export type TajweedWord = { key: string; marked: string | null };
export type TajweedQuestion =
  | { kind: 'identify'; id: string; wordKey: string; marked: string; spanIndex: number; answer: string; choices: string[] }
  | { kind: 'find'; id: string; chapterId: number; verseId: number; rule: string; words: TajweedWord[]; answer: string[] };

function pick(random: () => number, pool: string[]): string {
  const value = random();
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor((Number.isFinite(value) ? value : 0) * pool.length)));
  return pool.splice(index, 1)[0];
}

function shuffle(random: () => number, items: string[]): string[] {
  for (let i = items.length - 1; i > 0; i--) {
    const value = random();
    const j = Math.min(i, Math.max(0, Math.floor((Number.isFinite(value) ? value : 0) * (i + 1))));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** Build a question from its id plus the whole ayah's words in position order
 * (the caller resolves markup). Distractors prefer the answer's own family,
 * then other quizzable rules; picks and choice order use `random`. */
export function buildTajweedQuestion(id: string, ayahWords: readonly TajweedWord[], random: () => number = Math.random): TajweedQuestion {
  const match = QUESTION_ID.exec(id);
  if (!match) throw new RangeError('Malformed tajweed question id.');
  if (match[1] === 'identify') {
    const wordKey = `${match[2]}:${match[3]}:${match[4]}`;
    const spanIndex = Number(match[5]);
    const word = ayahWords.find((item) => item.key === wordKey);
    if (!word || word.marked == null) throw new RangeError('The tajweed word is missing.');
    const spans = parseTajweed(word.marked);
    const span = spans[spanIndex];
    const answer = span ? quizRule(span.rule) : null;
    if (!answer) throw new RangeError('The tajweed span is missing.');
    const family = TAJWEED_FAMILIES.find((item) => item.rules.includes(answer));
    const sameFamily = (family?.rules ?? []).filter((rule) => rule !== answer);
    const others = QUIZZABLE_RULES.filter((rule) => rule !== answer && !sameFamily.includes(rule));
    const distractors: string[] = [];
    while (distractors.length < 3 && sameFamily.length) distractors.push(pick(random, sameFamily));
    while (distractors.length < 3 && others.length) distractors.push(pick(random, others));
    const choices = shuffle(random, [answer, ...distractors]);
    return { kind: 'identify', id, wordKey, marked: word.marked, spanIndex, answer, choices };
  }
  const chapterId = Number(match[7]);
  const verseId = Number(match[8]);
  const rule = match[9];
  if (!QUIZZABLE.has(rule)) throw new RangeError('The tajweed rule is missing.');
  const answer = ayahWords.filter((word) => word.marked != null && tajweedRulesIn(word.marked).includes(rule)).map((word) => word.key);
  if (!answer.length) throw new RangeError('No word in the ayah carries the rule.');
  return { kind: 'find', id, chapterId, verseId, rule, words: [...ayahWords], answer };
}

export type TajweedAnswerResult = { correct: boolean; missed: string[]; extra: string[] };

export function checkTajweedAnswer(question: TajweedQuestion, answer: string | readonly string[]): TajweedAnswerResult {
  const expected = question.kind === 'identify' ? [question.answer] : question.answer;
  const given = typeof answer === 'string' ? [answer] : [...answer];
  const missed = expected.filter((value) => !given.includes(value));
  const extra = given.filter((value) => !expected.includes(value));
  return { correct: missed.length === 0 && extra.length === 0, missed, extra };
}

export type TajweedRuleScore = { asked: number; correct: number; updatedAt: string };
export type TajweedScores = Record<string, TajweedRuleScore>;

export function recordTajweedResult(scores: TajweedScores, rule: string, correct: boolean, now: string): TajweedScores {
  const previous = scores[rule] ?? { asked: 0, correct: 0, updatedAt: now };
  return {
    ...scores,
    [rule]: { asked: previous.asked + 1, correct: previous.correct + (correct ? 1 : 0), updatedAt: now },
  };
}

export function validTajweedScores(value: unknown): value is TajweedScores {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.values(value).every((entry) => !!entry && typeof entry === 'object'
    && Number.isInteger((entry as TajweedRuleScore).asked) && (entry as TajweedRuleScore).asked >= 0
    && Number.isInteger((entry as TajweedRuleScore).correct) && (entry as TajweedRuleScore).correct >= 0
    && (entry as TajweedRuleScore).correct <= (entry as TajweedRuleScore).asked
    && typeof (entry as TajweedRuleScore).updatedAt === 'string');
}

export function tajweedAccuracy(scores: TajweedScores, family: TajweedFamilyId | 'all'): { asked: number; correct: number } {
  const rules = family === 'all' ? QUIZZABLE_RULES : (TAJWEED_FAMILIES.find((item) => item.id === family)?.rules ?? []);
  const total = { asked: 0, correct: 0 };
  for (const rule of rules) {
    const entry = scores[rule];
    if (entry) { total.asked += entry.asked; total.correct += entry.correct; }
  }
  return total;
}
