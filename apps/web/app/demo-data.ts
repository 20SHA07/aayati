// Sample recitation history for showing the app to other people. Records are normal
// completed sessions (so progress, streak and review queue are derived by the real code)
// and carry a "demo-" id prefix so they can be removed without touching real practice.
import { getVerseWordKeys, validateRecitationSession, type RecitationSession } from './recitation-sessions';

export const DEMO_PREFIX = 'demo-';

type Plan = { chapter: number; verses: number[]; minutes: number; memorization: boolean; review?: Array<{ key: string; reason: 'skipped' | 'uncertain' | 'tashkeel'; issueKind?: 'skipped' | 'different' | 'extra'; heardText?: string }> };

// Oldest first; the last entry lands today so the streak is alive.
const plans: Plan[] = [
  { chapter: 1, verses: [1, 2, 3, 4, 5, 6, 7], minutes: 6, memorization: false },
  { chapter: 112, verses: [1, 2, 3, 4], minutes: 5, memorization: true },
  { chapter: 113, verses: [1, 2, 3, 4, 5], minutes: 7, memorization: true, review: [{ key: '113:4:2', reason: 'skipped', issueKind: 'skipped' }] },
  { chapter: 114, verses: [1, 2, 3, 4, 5, 6], minutes: 8, memorization: true },
  { chapter: 108, verses: [1, 2, 3], minutes: 4, memorization: true },
  { chapter: 103, verses: [1, 2, 3], minutes: 5, memorization: true, review: [{ key: '103:3:5', reason: 'uncertain' }] },
  { chapter: 110, verses: [1, 2, 3], minutes: 5, memorization: true },
  { chapter: 109, verses: [1, 2, 3, 4, 5, 6], minutes: 9, memorization: true, review: [{ key: '109:4:3', reason: 'skipped', issueKind: 'different', heardText: 'عابدون' }] },
  { chapter: 112, verses: [1, 2, 3, 4], minutes: 3, memorization: false },
  { chapter: 1, verses: [1, 2, 3, 4, 5, 6, 7], minutes: 5, memorization: false },
];

export function buildDemoSessions(now = new Date()): RecitationSession[] {
  const sessions: RecitationSession[] = [];
  plans.forEach((plan, index) => {
    const daysAgo = plans.length - 1 - index;
    const started = new Date(now);
    started.setDate(started.getDate() - daysAgo);
    // Mornings for older days; today's lands a few minutes before "now" so it is never in the future.
    if (daysAgo > 0) started.setHours(7 + (index % 4), 10 + index * 3, 0, 0);
    else started.setTime(now.getTime() - (plan.minutes + 2) * 60_000);
    const seconds = plan.minutes * 60;
    const ended = new Date(started.getTime() + seconds * 1000);
    const words = plan.verses.flatMap((verse) => getVerseWordKeys(`${plan.chapter}:${verse}`));
    const flagged = new Set((plan.review ?? []).map((item) => item.key));
    const confirmed = words.filter((key) => !flagged.has(key));
    const id = `${DEMO_PREFIX}${index + 1}`;
    const record = {
      version: 1 as const, id, kind: 'recitation' as const, status: 'completed' as const,
      startedAt: started.toISOString(), updatedAt: ended.toISOString(), endedAt: ended.toISOString(),
      durationSeconds: seconds, memorization: plan.memorization,
      startWordKey: words[0], resumeWordKey: null, confirmedWordKeys: confirmed,
      reviewWords: (plan.review ?? []).map((item) => ({ ...item, flaggedAt: ended.toISOString() })),
      segments: [{ id: `${id}-segment`, startedAt: started.toISOString(), endedAt: ended.toISOString(), durationSeconds: seconds, confirmedWordKeys: confirmed, memorization: plan.memorization }],
    };
    const valid = validateRecitationSession(record);
    if (valid) sessions.push(valid);
  });
  return sessions;
}

export const isDemoSession = (id: string) => id.startsWith(DEMO_PREFIX);
