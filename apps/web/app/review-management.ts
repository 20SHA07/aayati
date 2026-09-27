// Moved to packages/recitation-core/src/review.ts so the mobile Dart port can
// mirror the same logic. The wrappers exist only for conformance recording
// (conformance-hook.mjs); `downloadRecitationExport` is DOM-bound and stays.
import * as core from '@hifz/recitation-core';

export type { ReviewAction, ReviewFilter, ReviewSort, ReviewUndo } from '@hifz/recitation-core';

type Recorder = (name: string, args: unknown[], result: unknown) => void;
const emit = <T,>(name: string, args: unknown[], result: T): T => {
  (globalThis as { __recordConformance?: Recorder }).__recordConformance?.(name, args, result);
  return result;
};
const at = (value: Date | undefined) => (value ? value.toISOString() : null);
export const selectReviews: typeof core.selectReviews = (items, filter, sort, now) =>
  emit('selectReviews', [items, filter, sort, at(now)], core.selectReviews(items, filter, sort, now));

export const changeReview: typeof core.changeReview = (session, key, action, now) =>
  emit('changeReview', [session, key, action, at(now)], core.changeReview(session, key, action, now));
export const undoReview: typeof core.undoReview = (session, undo, now) =>
  emit('undoReview', [session, undo, at(now)], core.undoReview(session, undo, now));
export const createRecitationExport: typeof core.createRecitationExport = (sessions, format, now) =>
  emit('createRecitationExport', [sessions, format, at(now)], core.createRecitationExport(sessions, format, now));

export function downloadRecitationExport(sessions: core.RecitationSession[], format: 'json' | 'csv') {
  const file = createRecitationExport(sessions, format);
  const url = URL.createObjectURL(new Blob([file.content], { type: file.mime }));
  const link = document.createElement('a');
  link.href = url; link.download = file.filename;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
