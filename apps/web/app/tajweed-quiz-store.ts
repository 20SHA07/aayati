// Persisted tajweed-quiz state: a single localStorage blob holding per-rule
// scores, one pending question bag per scope, and the last used scope. All
// loads validate and fall back to an empty state; write failures are silent,
// like the spot-test bag.
import {
  createTajweedQuestionBag, tajweedScopeKey, validTajweedBag, validTajweedScores, validTajweedScope,
  type TajweedQuizScope, type TajweedScores,
} from './tajweed-quiz.ts';

export const TAJWEED_QUIZ_KEY = 'hifz-tajweed-v1';
export const TAJWEED_BAG_LIMIT = 40;
export const TAJWEED_DRILL_BAG_LIMIT = 20;

export type TajweedDrillState = {
  scores: TajweedScores;
  bags: Record<string, string[]>;
};

export type TajweedQuizState = {
  version: 1;
  scores: TajweedScores;
  bags: Record<string, string[]>;
  last: TajweedQuizScope | null;
  drill: TajweedDrillState;
};

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function emptyTajweedQuizState(): TajweedQuizState {
  return { version: 1, scores: {}, bags: {}, last: null, drill: { scores: {}, bags: {} } };
}

const WORD_KEY = /^\d+:\d+:\d+$/;

/** Drill bags hold canonical word keys, not question ids. */
function validWordKeyBag(bag: unknown): bag is string[] {
  return Array.isArray(bag) && new Set(bag).size === bag.length
    && bag.every((key) => typeof key === 'string' && WORD_KEY.test(key));
}

function validBags(value: unknown, validator: (bag: unknown) => bag is string[]): Record<string, string[]> {
  const bags: Record<string, string[]> = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, bag] of Object.entries(value)) {
      if (validator(bag)) bags[key] = bag;
    }
  }
  return bags;
}

export function loadTajweedQuizState(storage: KeyValueStorage): TajweedQuizState {
  try {
    const raw = storage.getItem(TAJWEED_QUIZ_KEY);
    if (!raw) return emptyTajweedQuizState();
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || (value as TajweedQuizState).version !== 1) return emptyTajweedQuizState();
    const state = value as TajweedQuizState;
    const drill = state.drill && typeof state.drill === 'object' ? state.drill : null;
    return {
      version: 1,
      scores: validTajweedScores(state.scores) ? state.scores : {},
      bags: validBags(state.bags, (bag) => validTajweedBag(bag, null)),
      last: validTajweedScope(state.last) ? state.last : null,
      drill: drill
        ? {
            scores: validTajweedScores(drill.scores) ? drill.scores : {},
            bags: validBags(drill.bags, validWordKeyBag),
          }
        : { scores: {}, bags: {} },
    };
  } catch {
    return emptyTajweedQuizState();
  }
}

export function saveTajweedQuizState(storage: KeyValueStorage, state: TajweedQuizState): void {
  try {
    storage.setItem(TAJWEED_QUIZ_KEY, JSON.stringify(state));
  } catch {
    // The next session may repeat questions if storage is unavailable.
  }
}

/** Draws the next question id for the scope, refilling the persisted shuffled
 * bag from the candidates when empty. The remaining bag is persisted and the
 * last-used scope recorded. Returns null when the scope has no candidates.
 * A drawn id is only returned via restoreTajweedQuestionId when the question
 * was cancelled or never started — ids that fail to build are bad data and
 * stay consumed. */
export function drawTajweedQuestionId(
  storage: KeyValueStorage,
  state: TajweedQuizState,
  scope: TajweedQuizScope,
  candidates: readonly string[],
  random: () => number = Math.random,
): { id: string; state: TajweedQuizState } | null {
  const key = tajweedScopeKey(scope);
  const candidateSet = new Set(candidates);
  let bag = validTajweedBag(state.bags[key], candidateSet) ? state.bags[key] : [];
  if (!bag.length) {
    if (!candidates.length) return null;
    bag = createTajweedQuestionBag(candidates, TAJWEED_BAG_LIMIT, random);
  }
  const [id, ...rest] = bag;
  const next: TajweedQuizState = {
    ...state,
    bags: { ...state.bags, [key]: rest },
    last: scope,
  };
  saveTajweedQuizState(storage, next);
  return { id, state: next };
}

/** Returns a question id to the front of its bag — for questions that were
 * cancelled or never started. Do not use it for ids that failed to build. */
export function restoreTajweedQuestionId(
  storage: KeyValueStorage,
  state: TajweedQuizState,
  scope: TajweedQuizScope,
  id: string,
): TajweedQuizState {
  const key = tajweedScopeKey(scope);
  const next: TajweedQuizState = {
    ...state,
    bags: { ...state.bags, [key]: [id, ...(state.bags[key] ?? [])] },
  };
  saveTajweedQuizState(storage, next);
  return next;
}

/** Draws the next drill word key for the scope, refilling the persisted
 * shuffled drill bag from the candidates when empty or stale. Mirrors
 * drawTajweedQuestionId but for canonical word keys, and does not touch
 * `last` (that field belongs to the quiz scope). */
export function drawTajweedDrillId(
  storage: KeyValueStorage,
  state: TajweedQuizState,
  scope: TajweedQuizScope,
  candidates: readonly string[],
  random: () => number = Math.random,
): { id: string; state: TajweedQuizState } | null {
  const key = tajweedScopeKey(scope);
  const candidateSet = new Set(candidates);
  let bag = state.drill.bags[key];
  if (!validWordKeyBag(bag) || bag.some((id) => !candidateSet.has(id))) bag = [];
  if (!bag.length) {
    if (!candidates.length) return null;
    bag = createTajweedQuestionBag(candidates, TAJWEED_DRILL_BAG_LIMIT, random);
  }
  const [id, ...rest] = bag;
  const next: TajweedQuizState = {
    ...state,
    drill: { ...state.drill, bags: { ...state.drill.bags, [key]: rest } },
  };
  saveTajweedQuizState(storage, next);
  return { id, state: next };
}

/** Returns a drill word key to the front of its bag — for a word that was
 * drawn but cancelled or never shown. Do not use it for words that failed
 * to render (bad data stays consumed). */
export function restoreTajweedDrillId(
  storage: KeyValueStorage,
  state: TajweedQuizState,
  scope: TajweedQuizScope,
  id: string,
): TajweedQuizState {
  const key = tajweedScopeKey(scope);
  if (state.drill.bags[key]?.includes(id)) return state;
  const next: TajweedQuizState = {
    ...state,
    drill: { ...state.drill, bags: { ...state.drill.bags, [key]: [id, ...(state.drill.bags[key] ?? [])] } },
  };
  saveTajweedQuizState(storage, next);
  return next;
}

/** Persists updated drill self-assessment scores. */
export function saveTajweedDrillScores(
  storage: KeyValueStorage,
  state: TajweedQuizState,
  scores: TajweedScores,
): TajweedQuizState {
  const next: TajweedQuizState = { ...state, drill: { ...state.drill, scores } };
  saveTajweedQuizState(storage, next);
  return next;
}

/** Re-queues a drill word key at the END of its bag (the "Again" path).
 * A key already queued is left in place so the bag stays unique. */
export function appendTajweedDrillId(
  storage: KeyValueStorage,
  state: TajweedQuizState,
  scope: TajweedQuizScope,
  id: string,
): TajweedQuizState {
  const key = tajweedScopeKey(scope);
  const bag = state.drill.bags[key] ?? [];
  if (bag.includes(id)) return state;
  const next: TajweedQuizState = {
    ...state,
    drill: { ...state.drill, bags: { ...state.drill.bags, [key]: [...bag, id] } },
  };
  saveTajweedQuizState(storage, next);
  return next;
}
