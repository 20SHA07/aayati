// Moved to packages/recitation-core/src/recitation-sessions.ts so the mobile
// Dart port can mirror the same logic. This module remains as the import path
// used across the app and tests. The thin wrappers below exist only so the
// conformance recorder (packages/recitation-core/test/conformance-hook.mjs)
// can log every exported-function call the session suites make — they are
// pass-throughs and add no behaviour.
import * as core from '@hifz/recitation-core';

export * from '@hifz/recitation-core';

type Recorder = (name: string, args: unknown[], result: unknown) => void;
const emit = <T,>(name: string, args: unknown[], result: T): T => {
  (globalThis as { __recordConformance?: Recorder }).__recordConformance?.(name, args, result);
  return result;
};

export const parseWordKey: typeof core.parseWordKey = (key) =>
  emit('parseWordKey', [key], core.parseWordKey(key));
export const getNextWordKey: typeof core.getNextWordKey = (key) =>
  emit('getNextWordKey', [key], core.getNextWordKey(key));
export const getWordPage: typeof core.getWordPage = (key) =>
  emit('getWordPage', [key], core.getWordPage(key));
export const compareWordKeys: typeof core.compareWordKeys = (a, b) =>
  emit('compareWordKeys', [a, b], core.compareWordKeys(a, b));
export const getVerseWordKeys: typeof core.getVerseWordKeys = (key) =>
  emit('getVerseWordKeys', [key], core.getVerseWordKeys(key));
export const localDayKey: typeof core.localDayKey = (value) =>
  emit('localDayKey', [value instanceof Date ? value.toISOString() : value], core.localDayKey(value));
export const getSessionStats: typeof core.getSessionStats = (session) =>
  emit('getSessionStats', [session], core.getSessionStats(session));
export const getSessionPracticeMode: typeof core.getSessionPracticeMode = (session) =>
  emit('getSessionPracticeMode', [session], core.getSessionPracticeMode(session));
export const validateRecitationSession: typeof core.validateRecitationSession = (value) =>
  emit('validateRecitationSession', [value], core.validateRecitationSession(value));
export const recoverInterruptedSession: typeof core.recoverInterruptedSession = (session) =>
  emit('recoverInterruptedSession', [session], core.recoverInterruptedSession(session));
export const getReviewHistory: typeof core.getReviewHistory = (sessions, now) =>
  emit('getReviewHistory', [sessions, now?.toISOString() ?? null], core.getReviewHistory(sessions, now));
export const getProgressStats: typeof core.getProgressStats = (sessions, manualSessions, now) =>
  emit('getProgressStats', [sessions, manualSessions ?? [], now?.toISOString() ?? null],
    core.getProgressStats(sessions, manualSessions, now));
export const getProgressStatsForPeriod: typeof core.getProgressStatsForPeriod = (sessions, manualSessions, from, to) =>
  emit('getProgressStatsForPeriod', [sessions, manualSessions, from.toISOString(), to?.toISOString() ?? null],
    core.getProgressStatsForPeriod(sessions, manualSessions, from, to));
export const getGoalProgress: typeof core.getGoalProgress = (goal, sessions, manualSessions, now) =>
  emit('getGoalProgress', [goal, sessions, manualSessions ?? [], now?.toISOString() ?? null],
    core.getGoalProgress(goal, sessions, manualSessions, now));
