import type { AlignmentSnapshot, RecitationIssue } from './recitation-alignment.ts';
import { getNextWordKey, parseWordKey, type RecitationSession } from './recitation-sessions.ts';

export type SessionStatus = RecitationSession['status'];
export type SessionClock = { iso: string; monotonicMs: number };
const copy = <T,>(value: T): T => structuredClone(value);
const order = (a: string, b: string) => {
  const aa = a.split(':').map(Number); const bb = b.split(':').map(Number);
  return aa[0] - bb[0] || aa[1] - bb[1] || aa[2] - bb[2];
};
const union = (...groups: string[][]) => [...new Set(groups.flat())].sort(order);

/** Older sessions could advance beyond a skipped word. Preserve that historical
 * evidence, but make an explicit continuation start at the earliest open gap. */
export function getRecitationResumeWordKey(session: RecitationSession): string | null {
  const skipped = session.reviewWords.filter((word) => (word.reason === 'skipped' || word.issueKind) && !word.resolvedAt && !word.dismissedAt)
    .map((word) => word.key).sort(order)[0];
  return skipped && (!session.resumeWordKey || order(skipped, session.resumeWordKey) < 0)
    ? skipped : session.resumeWordKey;
}

/** Owns only confirmed session evidence and a monotonic listening clock.
 * Saving, microphone lifetime, and UI remain with the reader. */
export class ReaderSessionJournal {
  private session: RecitationSession | null = null;
  private listeningSince: number | null = null;
  // Injectable only so conformance fixtures can replay deterministically; the
  // web default keeps producing real UUIDs for midnight-split segments.
  private readonly randomId: () => string;
  constructor(randomId?: () => string) {
    this.randomId = randomId ?? (() => crypto.randomUUID());
  }

  restore(session: RecitationSession | null) {
    this.session = session ? copy(session) : null;
    if (this.session) this.session.resumeWordKey = getRecitationResumeWordKey(this.session);
    this.listeningSince = null;
  }

  getSnapshot(): RecitationSession | null { return this.session ? copy(this.session) : null; }
  get isListening() { return this.listeningSince !== null; }

  prepare(options: { id: string; kind: RecitationSession['kind']; wordKey: string; memorization: boolean }, clock: SessionClock) {
    this.session = {
      version: 1, id: options.id, kind: options.kind, status: 'paused',
      startedAt: clock.iso, updatedAt: clock.iso, endedAt: null, durationSeconds: 0,
      memorization: options.memorization, startWordKey: options.wordKey,
      resumeWordKey: options.wordKey, confirmedWordKeys: [], reviewWords: [], segments: [],
    };
    this.listeningSince = null;
    return this.getSnapshot();
  }

  begin(options: { sessionId: string; segmentId: string; kind: RecitationSession['kind']; wordKey: string; memorization: boolean; hintedWordKeys?: readonly string[]; resume: boolean }, clock: SessionClock) {
    const previous = options.resume && this.session?.kind === options.kind ? this.session : null;
    this.session = previous ? {
      ...previous, status: 'active', updatedAt: clock.iso, endedAt: null,
      resumeWordKey: getRecitationResumeWordKey({ ...previous, resumeWordKey: options.wordKey }),
    } : {
      version: 1, id: options.sessionId, kind: options.kind, status: 'active',
      startedAt: clock.iso, updatedAt: clock.iso, endedAt: null, durationSeconds: 0,
      memorization: options.memorization, startWordKey: options.wordKey,
      resumeWordKey: options.wordKey, confirmedWordKeys: [], reviewWords: [], segments: [],
    };
    this.session.segments = [...this.session.segments, {
      id: options.segmentId, startedAt: clock.iso, endedAt: null,
      durationSeconds: 0, confirmedWordKeys: [], memorization: options.memorization,
      hintedWordKeys: union([...(options.hintedWordKeys || [])].filter((key) => parseWordKey(key))),
    }];
    this.listeningSince = clock.monotonicMs;
    return this.getSnapshot();
  }

  /** Set the detected starting place before the first confirmed phrase. This
   * preserves the listening clock and any hints already shown. A final drained
   * after Stop may locate an empty session without restarting its clock. */
  locateStart(wordKey: string, clock: SessionClock): RecitationSession | null {
    const current = this.session;
    if (!parseWordKey(wordKey) || !current || current.kind !== 'recitation' || !current.segments.length
      || current.confirmedWordKeys.length || current.reviewWords.length
      || current.segments.some((segment) => segment.confirmedWordKeys.length)) return null;
    current.startWordKey = wordKey;
    current.resumeWordKey = wordKey;
    current.updatedAt = clock.iso;
    return this.listeningSince !== null ? this.checkpoint(current.status, clock) : this.getSnapshot();
  }

  /** Revealing a word never earns unaided-memory credit in this activation. */
  recordHints(keys: readonly string[]) {
    const segment = this.session?.segments.at(-1);
    if (segment && this.listeningSince !== null) segment.hintedWordKeys = union(segment.hintedWordKeys || [], [...keys].filter((key) => parseWordKey(key)));
    return this.getSnapshot();
  }

  /** Call only for a final transcript. Never pass tentative UI matches. */
  recordFinal(snapshot: AlignmentSnapshot, clock: SessionClock, detectMistakes = true) {
    if (this.listeningSince !== null) this.checkpoint('active', clock);
    const current = this.session;
    const segment = current?.segments.at(-1);
    if (!current || !segment) return this.getSnapshot();
    // A blocker is not evidence for the words recognized beyond it. The aligner
    // already enforces this; retain the same boundary at the durable save layer.
    // In continue-past-issues mode the words past an issue were genuinely heard,
    // so the issue is informational and bounds nothing.
    const continues = snapshot.continuesPastIssues === true;
    const issueList = snapshot.issues ?? (snapshot.issue ? [snapshot.issue] : []);
    const blocked = continues ? null
      : [snapshot.blockedWordKey, snapshot.issue?.wordKey].filter((key): key is string => Boolean(key)).sort(order)[0] ?? null;
    const matched = snapshot.matchedWordKeys.filter((key) => !blocked || order(key, blocked) < 0);
    current.confirmedWordKeys = union(current.confirmedWordKeys, matched);
    segment.confirmedWordKeys = union(segment.confirmedWordKeys, matched);
    const review = new Map(current.reviewWords.map((word) => [word.key, { ...word }]));
    for (const key of matched) {
      const previous = review.get(key);
      if (previous && !previous.resolvedAt) review.set(key, { ...previous, resolvedAt: clock.iso });
    }
    const flag = (key: string, reason: 'skipped' | 'uncertain', issue?: RecitationIssue | null) => {
      if (!detectMistakes || matched.includes(key)) return;
      const previous = review.get(key);
      const detail = issue ? { issueKind: issue.kind, heardText: issue.heardText.slice(0, 500) } : {};
      if (previous && !previous.resolvedAt && !previous.dismissedAt) {
        review.set(key, { ...previous, ...(reason === 'skipped' ? { reason } : {}), ...detail });
        return;
      }
      review.set(key, { key, reason, flaggedAt: clock.iso, ...detail });
    };
    // Older snapshots expose only a generic skipped blocker. New snapshots
    // carry a precise transcript difference; do not relabel an added or
    // different word as skipped because of that compatibility field.
    const issueKeys = new Set(issueList.map((item) => item.wordKey));
    for (const key of snapshot.skippedWordKeys) if (!issueKeys.has(key)) flag(key, 'skipped');
    if (snapshot.blockedWordKey && !issueKeys.has(snapshot.blockedWordKey)) flag(snapshot.blockedWordKey, 'skipped');
    for (const item of issueList) flag(item.wordKey, item.kind === 'skipped' ? 'skipped' : 'uncertain', item);
    // A final that matched a phrase but could not identify its next word leaves
    // that exact forward position for review. Unrelated speech flags nothing.
    if (snapshot.ignoredTokenCount > 0 && matched.length > 0 && snapshot.nextWordKey) flag(snapshot.nextWordKey, 'uncertain');
    current.reviewWords = [...review.values()].sort((a, b) => order(a.key, b.key));
    if (blocked) {
      current.resumeWordKey = blocked;
    } else if (matched.length) {
      const lastForward = snapshot.confirmedWordKeys.at(-1);
      current.resumeWordKey = snapshot.nextWordKey ?? (lastForward ? getNextWordKey(lastForward) : current.resumeWordKey);
    }
    // Continue mode already resumed at the next expected word; flagging a
    // skipped word for review must not pull the reader back to it.
    if (!continues) current.resumeWordKey = getRecitationResumeWordKey(current);
    return this.checkpoint(current.status, clock);
  }

  /** Diacritic suggestions attach to words the transcript already confirmed:
   * the skeleton was heard correctly but the reported vowels disagreed. These
   * flags never block progression, never silence memory credit, and resolve
   * when the same word is heard again with agreeing or absent marks. An open
   * transcript flag (skipped/uncertain) keeps its stronger reason. */
  recordTashkeel(reports: readonly { key: string; heardText: string; correct: boolean }[], clock: SessionClock) {
    const current = this.session;
    if (!current || !current.segments.length) return this.getSnapshot();
    const review = new Map(current.reviewWords.map((word) => [word.key, { ...word }]));
    for (const report of reports) {
      if (!parseWordKey(report.key)) continue;
      const previous = review.get(report.key);
      const open = previous && !previous.resolvedAt && !previous.dismissedAt;
      if (report.correct) {
        if (open && previous.reason === 'tashkeel') review.set(report.key, { ...previous, resolvedAt: clock.iso });
        continue;
      }
      if (open && previous.reason !== 'tashkeel') continue;
      const heardText = report.heardText.slice(0, 500);
      review.set(report.key, open
        ? { ...previous, heardText }
        : { key: report.key, reason: 'tashkeel', flaggedAt: clock.iso, heardText });
    }
    current.reviewWords = [...review.values()].sort((a, b) => order(a.key, b.key));
    return this.checkpoint(current.status, clock);
  }

  checkpoint(status: SessionStatus, clock: SessionClock) {
    const current = this.session;
    if (!current) return null;
    let segment = current.segments.at(-1);
    if (segment && this.listeningSince !== null) {
      // Split a continuous activation at local midnight. Monotonic elapsed time
      // prevents clock changes or paused wall time from inflating durations.
      let remainingMs = Math.max(0, clock.monotonicMs - this.listeningSince);
      let nextMidnight = new Date(segment.startedAt);
      nextMidnight.setHours(24, 0, 0, 0);
      let untilMidnight = nextMidnight.getTime() - Date.parse(segment.startedAt);
      while (untilMidnight > 0 && remainingMs >= untilMidnight) {
        segment.durationSeconds = Math.max(segment.durationSeconds, Math.floor(untilMidnight / 1000));
        segment.endedAt = nextMidnight.toISOString();
        this.listeningSince += untilMidnight;
        remainingMs -= untilMidnight;
        segment = { id: this.randomId(), startedAt: nextMidnight.toISOString(), endedAt: null, durationSeconds: 0, confirmedWordKeys: [],
          memorization: segment.memorization ?? current.memorization, hintedWordKeys: [...(segment.hintedWordKeys || [])] };
        current.segments.push(segment);
        nextMidnight = new Date(segment.startedAt); nextMidnight.setHours(24, 0, 0, 0);
        untilMidnight = nextMidnight.getTime() - Date.parse(segment.startedAt);
      }
      segment.durationSeconds = Math.max(segment.durationSeconds, Math.floor(Math.max(0, clock.monotonicMs - this.listeningSince) / 1000));
      if (status !== 'active') { segment.endedAt = clock.iso; this.listeningSince = null; }
    }
    current.status = status;
    current.updatedAt = clock.iso;
    current.durationSeconds = current.segments.reduce((sum, item) => sum + item.durationSeconds, 0);
    current.endedAt = status === 'completed' ? clock.iso : null;
    return this.getSnapshot();
  }
}
