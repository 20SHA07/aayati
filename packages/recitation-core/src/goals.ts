import type { SavedGoal } from './recitation-sessions.ts';

export type GoalRange = NonNullable<SavedGoal['range']>;

export function goalBounds(goal: Pick<SavedGoal, 'range' | 'firstPage' | 'lastPage'>) {
  const first = goal.firstPage ?? 1;
  const last = goal.lastPage ?? 604;
  return goal.range === 'baqarah' ? { pages: 48, verses: 286, first: 2, last: 49 } : goal.range === 'amma' ? { pages: 23, verses: 564, first: 582, last: 604 } : goal.range === 'pages' ? { pages: Math.max(1, last - first + 1), verses: 6236, first, last } : { pages: 604, verses: 6236, first: 1, last: 604 };
}

export function goalQuantity(goal: Pick<SavedGoal, 'range' | 'firstPage' | 'lastPage' | 'unit'>) { const bounds = goalBounds(goal); return goal.unit === 'verses' ? bounds.verses : bounds.pages; }

export function goalScheduleValid(goal: Pick<SavedGoal, 'range' | 'firstPage' | 'lastPage' | 'unit' | 'pages' | 'frequency'>) {
  const bounds = goalBounds(goal);
  const validRange = goal.range !== 'pages' || (goal.unit !== 'verses' && Number.isInteger(bounds.first) && Number.isInteger(bounds.last) && bounds.first >= 1 && bounds.last <= 604 && bounds.last >= bounds.first);
  return validRange && Number.isInteger(goal.pages) && goal.pages > 0 && goal.pages <= goalQuantity(goal) && Number.isInteger(goal.frequency) && goal.frequency > 0 && goal.frequency <= 365;
}

export function rangeName(range: GoalRange) { return range === 'baqarah' ? 'Al-Baqarah' : range === 'amma' ? 'Juz Amma' : range === 'pages' ? 'selected pages' : 'the Quran'; }
