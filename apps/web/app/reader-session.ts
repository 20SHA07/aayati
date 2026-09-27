// Moved to packages/recitation-core/src/reader-session.ts so the mobile Dart
// port can mirror the same journal. The wrapper exists only for conformance
// recording (see conformance-hook.mjs); it adds no behaviour.
import * as core from '@hifz/recitation-core';

export { ReaderSessionJournal } from '@hifz/recitation-core';
export type { SessionClock, SessionStatus } from '@hifz/recitation-core';

type Recorder = (name: string, args: unknown[], result: unknown) => void;
export const getRecitationResumeWordKey: typeof core.getRecitationResumeWordKey = (session) => {
  const record = (globalThis as { __recordConformance?: Recorder }).__recordConformance;
  const result = core.getRecitationResumeWordKey(session);
  record?.('getRecitationResumeWordKey', [session], result);
  return result;
};
