// Replay of a real device diagnostic: a recitation of Ibrahim 14:19-14:22
// whose recognizer forced-commit truncated words, re-read an earlier phrase
// beyond maxBacktrack, and clipped a leading token mid-word.
// Fixture: research/voice-improvement/diagnostics/2026-09-30-ibrahim-19-22.json
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { QuranTranscriptAligner, orthographicForms } from '../src/recitation-alignment.ts';
import { RecitationReferenceWindow } from '../src/recitation-reference.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const diagnostic = JSON.parse(readFileSync(join(root, 'research', 'voice-improvement', 'diagnostics', '2026-09-30-ibrahim-19-22.json'), 'utf8'));
const hudDiagnostic = JSON.parse(readFileSync(join(root, 'research', 'voice-improvement', 'diagnostics', '2026-10-12-hud-42-44.json'), 'utf8'));
const referenceText = JSON.parse(readFileSync(join(root, 'packages', 'quran-data', 'assets', 'quran-reference-v1.json'), 'utf8')).words;
const knownWords = new Set(referenceText.flatMap((word) => [...orthographicForms(word)]));

function replay(diagnosticFile) {
  const window = new RecitationReferenceWindow(referenceText, diagnosticFile.startWordKey);
  const words = window.take(null);
  const aligner = new QuranTranscriptAligner(words, { continuePastIssues: true, knownWords });
  const snapshots = [];
  for (const event of diagnosticFile.results) {
    const ordinal = Number(event.utteranceId.split(':').pop());
    if (ordinal === 0 && !event.isFinal) continue; // locator phase partials
    snapshots.push({ event, snapshot: aligner.update({ utteranceId: event.utteranceId, text: event.text, isFinal: event.isFinal }) });
  }
  return { words, snapshots };
}

test('diagnostic 14:19-22: far phrase repeat, clipped lead-in, truncated finals all resolve', () => {
  const { words, snapshots } = replay(diagnostic);
  const at = (t, isFinal) => snapshots.filter(({ event }) => Math.abs(event.t - t) < 150 && event.isFinal === isFinal);

  // (a) The u5 partial at ~34.2s re-reads 14:21:1-2, eleven words behind the
  // cursor at 14:21:12 — beyond maxBacktrack but anchored by exact words.
  const u5 = at(34200, false).at(-1);
  assert.ok(u5, 'missing u5 partial near t=34.2s');
  assert.ok(u5.snapshot.matchedWordKeys.includes('14:21:1'));
  assert.ok(u5.snapshot.matchedWordKeys.includes('14:21:2'));
  assert.equal(u5.snapshot.ignoredTokenCount, 0);

  // (b) u11 opened with the clipped "وعدتكم" for 14:22:11 "ووعدتكم"; by the
  // u12 final the word is confirmed and no issue remains.
  const u12Final = snapshots.filter(({ event }) => event.utteranceId.endsWith(':12') && event.isFinal).at(-1);
  assert.ok(u12Final, 'missing u12 final');
  assert.ok(u12Final.snapshot.confirmedWordKeys.includes('14:22:11'));
  assert.deepEqual(u12Final.snapshot.issues, []);

  // (c) u13/u14 partials heard 14:22:24-25 but both finals were truncated by
  // the recognizer's forced commit; partial evidence must rescue them.
  const u14Final = snapshots.filter(({ event }) => event.utteranceId.endsWith(':14') && event.isFinal).at(-1);
  assert.ok(u14Final, 'missing u14 final');
  assert.ok(u14Final.snapshot.confirmedWordKeys.includes('14:22:24'));
  assert.ok(u14Final.snapshot.confirmedWordKeys.includes('14:22:25'));
  assert.deepEqual(u14Final.snapshot.issues, []);

  // (d) Every word of 14:19-14:22 is confirmed and nothing is left flagged.
  const wanted = words.filter((w) => w.chapterId === 14 && w.verseId >= 19 && w.verseId <= 22);
  assert.equal(wanted.length, 97);
  const end = snapshots.at(-1).snapshot;
  assert.deepEqual(end.issues, []);
  assert.equal(end.issue, null);
  for (const word of wanted) {
    const key = `${word.chapterId}:${word.verseId}:${word.position}`;
    assert.ok(end.confirmedWordKeys.includes(key), `unconfirmed ${key}`);
  }
});

test('diagnostic 11:42-44: two hallucinated leading tokens step over at a far re-read', () => {
  const { snapshots } = replay(hudDiagnostic);

  // Utterance 2 (t≈43s) opened with the hallucinated "عشان فاضي" before a
  // clean re-read of 11:42:1-12 twelve words behind the cursor, then continued
  // through 11:42:19. Both junk tokens are stepped over and the new words
  // confirm without a hold or an issue.
  const u2Final = snapshots.filter(({ event }) => event.utteranceId.endsWith(':2') && event.isFinal).at(-1);
  assert.ok(u2Final, 'missing u2 final');
  assert.equal(u2Final.snapshot.ignoredTokenCount, 0);
  assert.deepEqual(u2Final.snapshot.issues, []);
  for (let position = 13; position <= 19; position += 1) {
    assert.ok(u2Final.snapshot.confirmedWordKeys.includes(`11:42:${position}`), `unconfirmed 11:42:${position}`);
  }

  // The recognizer's أقلعي→أخرعي substitution at 11:44:6 is two edits inside
  // acoustic confusion classes on a non-word, so the vocabulary-aware near
  // match now confirms it and the session ends with no issues at all.
  const end = snapshots.at(-1).snapshot;
  assert.deepEqual(end.issues, []);
  assert.ok(end.confirmedWordKeys.includes('11:44:6'), '11:44:6 unconfirmed');
});

const liveDiagnostic = JSON.parse(readFileSync(join(root, 'research', 'voice-improvement', 'diagnostics', '2026-10-12-ibrahim-19-22-live.json'), 'utf8'));

test('diagnostic 14:19-22 live: poisoned final adopts partials, forward jump follows the reciter', () => {
  const { snapshots } = replay(liveDiagnostic);
  const allIssues = snapshots.flatMap(({ snapshot }) => snapshot.issues);

  // The u9 final broke on its junk prefix and matched nothing, but the
  // utterance's own partials had anchored 14:22:11-16 — adopted as confirmed.
  const u9Final = snapshots.filter(({ event }) => event.utteranceId.endsWith(':9') && event.isFinal).at(-1);
  assert.ok(u9Final, 'missing u9 final');
  assert.ok(u9Final.snapshot.confirmedWordKeys.includes('14:22:16'));

  // From there the forward jump keeps following through the user's last word.
  const end = snapshots.at(-1).snapshot;
  assert.ok(end.confirmedWordKeys.includes('14:22:28'), '14:22:28 unconfirmed');
  assert.ok(end.confirmedWordKeys.includes('14:22:33'), '14:22:33 unconfirmed');

  // Re-aligning the poisoned final from its partial anchor confirms من سلطان
  // too, so the whole session produces no issues at all.
  assert.deepEqual(allIssues, []);
});
