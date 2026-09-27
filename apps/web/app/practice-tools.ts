// Moved to packages/recitation-core/src/{practice,goals}.ts so the mobile
// Dart port can mirror the same logic. The wrappers below exist only for
// conformance recording (conformance-hook.mjs) and add no behaviour.
import * as core from '@hifz/recitation-core';
import type { PracticeRange } from '@hifz/recitation-core';

export { practiceReciters, practiceSpeeds } from '@hifz/recitation-core';
export type { ListeningPlan, ListeningStep, PracticeRange } from '@hifz/recitation-core';

type Recorder = (name: string, args: unknown[], result: unknown) => void;
const emit = <T,>(name: string, args: unknown[], result: T): T => {
  (globalThis as { __recordConformance?: Recorder }).__recordConformance?.(name, args, result);
  return result;
};

export const validPracticeRange: typeof core.validPracticeRange = (range) =>
  emit('validPracticeRange', [range], core.validPracticeRange(range));
export const wordInPracticeRange: typeof core.wordInPracticeRange = (word, range) =>
  emit('wordInPracticeRange', [word, range], core.wordInPracticeRange(word, range));
export const practiceEndWordKey: typeof core.practiceEndWordKey = (range) => {
  try { return emit('practiceEndWordKey', [range], core.practiceEndWordKey(range)); }
  catch (error) { emit('practiceEndWordKey', [range], { '@throws': String(error) }); throw error; }
};
export const buildListeningQueue: typeof core.buildListeningQueue = (plan) => {
  try { return emit('buildListeningQueue', [plan], core.buildListeningQueue(plan)); }
  catch (error) { emit('buildListeningQueue', [plan], { '@throws': String(error) }); throw error; }
};
export const recitationAudioUrl: typeof core.recitationAudioUrl = (chapterId, verseId, reciter) => {
  try { return emit('recitationAudioUrl', [chapterId, verseId, reciter], core.recitationAudioUrl(chapterId, verseId, reciter)); }
  catch (error) { emit('recitationAudioUrl', [chapterId, verseId, reciter], { '@throws': String(error) }); throw error; }
};
export const createSpotTestBag: typeof core.createSpotTestBag = (range, random) => {
  const source = random ?? (() => Math.random());
  const draws: number[] = [];
  const result = core.createSpotTestBag(range, () => {
    const value = source();
    draws.push(value);
    return value;
  });
  // The recorded draw stream lets the Dart replay feed identical randoms even
  // when the caller injected its own generator.
  emit('createSpotTestBag', [range, draws], result);
  return result;
};
export const nextHintWordKeys: typeof core.nextHintWordKeys = (keys, visible, startKey, wholeVerse) =>
  emit('nextHintWordKeys', [keys, [...visible], startKey, wholeVerse], core.nextHintWordKeys(keys, visible, startKey, wholeVerse));
export const isPracticeReciter: typeof core.isPracticeReciter = (name) =>
  emit('isPracticeReciter', [name], core.isPracticeReciter(name));
export const isPracticeSpeed: typeof core.isPracticeSpeed = (speed) =>
  emit('isPracticeSpeed', [speed], core.isPracticeSpeed(speed));
export function validSpotBag(bag: unknown, range: PracticeRange): bag is number[] {
  return emit('validSpotBag', [bag, range], core.validSpotBag(bag, range));
}

export const goalBounds: typeof core.goalBounds = (goal) =>
  emit('goalBounds', [goal], core.goalBounds(goal));
export const goalQuantity: typeof core.goalQuantity = (goal) =>
  emit('goalQuantity', [goal], core.goalQuantity(goal));
export const goalScheduleValid: typeof core.goalScheduleValid = (goal) =>
  emit('goalScheduleValid', [goal], core.goalScheduleValid(goal));
export const rangeName: typeof core.rangeName = (range) =>
  emit('rangeName', [range], core.rangeName(range));
