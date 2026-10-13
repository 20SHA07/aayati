import type { RecitationSession } from './recitation-sessions';

export type MistakeHeatLevel = 1 | 2 | 3;

/** Graded mistake history per word key: each non-dismissed flag scores 1,
 * or 0.5 once resolved. score <1 → omitted; [1,2) → 1; [2,3) → 2; ≥3 → 3. */
export function mistakeHeat(sessions: RecitationSession[]): Map<string, MistakeHeatLevel> {
  const scores = new Map<string, number>();
  for (const session of sessions) {
    if (session.kind !== 'recitation') continue;
    for (const word of session.reviewWords) {
      if (word.dismissedAt) continue;
      scores.set(word.key, (scores.get(word.key) ?? 0) + (word.resolvedAt ? 0.5 : 1));
    }
  }
  const heat = new Map<string, MistakeHeatLevel>();
  for (const [key, score] of scores) {
    if (score >= 3) heat.set(key, 3);
    else if (score >= 2) heat.set(key, 2);
    else if (score >= 1) heat.set(key, 1);
  }
  return heat;
}
