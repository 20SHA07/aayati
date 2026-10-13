// Moved to packages/recitation-core/src/tajweed.ts so the mobile Dart port
// can mirror the same logic. The wrappers below exist only for conformance
// recording (conformance-hook.mjs) and add no behaviour.
import * as core from '@hifz/recitation-core';
import type { TajweedQuizScope, TajweedScores } from '@hifz/recitation-core';

export { TAJWEED_FAMILIES, QUIZZABLE_RULES, parseTajweed } from '@hifz/recitation-core';
export type { TajweedQuestion, TajweedQuizScope, TajweedScores, TajweedWord } from '@hifz/recitation-core';

type Recorder = (name: string, args: unknown[], result: unknown) => void;
const emit = <T,>(name: string, args: unknown[], result: T): T => {
  (globalThis as { __recordConformance?: Recorder }).__recordConformance?.(name, args, result);
  return result;
};

export const quizRule: typeof core.quizRule = (rule) =>
  emit('quizRule', [rule], core.quizRule(rule));
export const tajweedRulesIn: typeof core.tajweedRulesIn = (marked) =>
  emit('tajweedRulesIn', [marked], core.tajweedRulesIn(marked));
export const tajweedScopeKey: typeof core.tajweedScopeKey = (scope) =>
  emit('tajweedScopeKey', [scope], core.tajweedScopeKey(scope));
export function validTajweedScope(value: unknown): value is TajweedQuizScope {
  return emit('validTajweedScope', [value], core.validTajweedScope(value));
}
export const tajweedQuestionCandidates: typeof core.tajweedQuestionCandidates = (words, scope) =>
  emit('tajweedQuestionCandidates', [words, scope], core.tajweedQuestionCandidates(words, scope));
export const tajweedDrillCandidates: typeof core.tajweedDrillCandidates = (words, scope) =>
  emit('tajweedDrillCandidates', [words, scope], core.tajweedDrillCandidates(words, scope));
export const createTajweedQuestionBag: typeof core.createTajweedQuestionBag = (candidates, limit, random) => {
  const source = random ?? (() => Math.random());
  const draws: number[] = [];
  const result = core.createTajweedQuestionBag(candidates, limit, () => {
    const value = source();
    draws.push(value);
    return value;
  });
  // The recorded draw stream lets the Dart replay feed identical randoms even
  // when the caller injected its own generator.
  emit('createTajweedQuestionBag', [candidates, limit, draws], result);
  return result;
};
export function validTajweedBag(bag: unknown, candidates: ReadonlySet<string> | null): bag is string[] {
  return emit('validTajweedBag', [bag, candidates ? [...candidates] : null], core.validTajweedBag(bag, candidates));
}
export const buildTajweedQuestion: typeof core.buildTajweedQuestion = (id, ayahWords, random) => {
  const source = random ?? (() => Math.random());
  const draws: number[] = [];
  const result = core.buildTajweedQuestion(id, ayahWords, () => {
    const value = source();
    draws.push(value);
    return value;
  });
  emit('buildTajweedQuestion', [id, [...ayahWords], draws], result);
  return result;
};
export const checkTajweedAnswer: typeof core.checkTajweedAnswer = (question, answer) =>
  emit('checkTajweedAnswer', [question, answer], core.checkTajweedAnswer(question, answer));
export const recordTajweedResult: typeof core.recordTajweedResult = (scores, rule, correct, now) =>
  emit('recordTajweedResult', [scores, rule, correct, now], core.recordTajweedResult(scores, rule, correct, now));
export function validTajweedScores(value: unknown): value is TajweedScores {
  return emit('validTajweedScores', [value], core.validTajweedScores(value));
}
export const tajweedAccuracy: typeof core.tajweedAccuracy = (scores, family) =>
  emit('tajweedAccuracy', [scores, family], core.tajweedAccuracy(scores, family));
