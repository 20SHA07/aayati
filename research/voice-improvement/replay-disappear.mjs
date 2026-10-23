// Replay recorded worker transcripts through the real QuranTranscriptAligner
// exactly as reader.tsx does (extendTrackingReference + update), and report
// every reference word whose display marking regresses:
//   - keys that leave confirmedWordKeys (should be impossible)
//   - keys that leave tentativeWordKeys without ever being confirmed
//     (underline/highlight vanishes on a spoken word)
//   - keys underlined as waiting/review (blocked or issue) while already
//     confirmed, or flagged skipped/different that a later final confirms
//
// Usage: node --experimental-strip-types research/voice-improvement/replay-disappear.mjs [report.json] [--only name]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname ?? path.dirname(new URL(import.meta.url).pathname), '../..');
const app = path.join(root, 'apps/web');
const reportPath = path.resolve(process.argv[2] ?? path.join(root, 'research/voice-improvement/after-new-runtime.json'));
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;

const { QuranTranscriptAligner, orthographicForms } = await import(pathToFileURL(path.join(root, 'packages/recitation-core/src/recitation-alignment.ts')).href);
const { RecitationReferenceWindow, referenceOrdinal } = await import(pathToFileURL(path.join(root, 'packages/recitation-core/src/recitation-reference.ts')).href);

const referenceText = JSON.parse(fs.readFileSync(path.join(app, 'public/quran-reference-v1.json'), 'utf8')).words;
const knownWords = new Set(referenceText.flatMap((word) => [...orthographicForms(word)]));

// Build ordinal -> key by pulling the entire reference through take().
const allKeys = [];
{
  const win = new RecitationReferenceWindow(referenceText, '1:1:1');
  let batch;
  do {
    batch = win.take(allKeys.length ? allKeys[allKeys.length - 1] : null);
    for (const word of batch) allKeys.push(`${word.chapterId}:${word.verseId}:${word.position}`);
  } while (batch.length);
}

const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const findings = [];

for (const scenario of report.scenarios) {
  if (only && scenario.name !== only) continue;
  const expectedKeys = scenario.expectedWordKeys ?? scenario.coverage?.expectedKeys ?? [];
  // The reader windows forward from the session's first expected word.
  const startKey = expectedKeys[0] ?? findStartKey(scenario, allKeys);
  if (!startKey) { console.log(`skip ${scenario.name}: no start key`); continue; }
  const window = new RecitationReferenceWindow(referenceText, startKey);
  const aligner = new QuranTranscriptAligner([], { continuePastIssues: true, knownWords });
  const extend = () => aligner.addReferenceWords(window.take(aligner.getSnapshot().nextWordKey));
  extend();

  let prevConfirmed = new Set();
  let prevTentative = new Set();
  const everConfirmed = new Set();
  const vanished = new Map(); // key -> { lastSeen: 'tentative'|'confirmed', at: i }
  const underlinedWrongly = [];

  const messages = scenario.results.filter((m) => m.type === 'result' && typeof m.text === 'string' && m.text.trim());
  messages.forEach((m, i) => {
    extend();
    const snap = aligner.update({ utteranceId: String(m.utteranceId), text: m.text, isFinal: m.isFinal });
    const confirmed = new Set(snap.confirmedWordKeys);
    const tentative = new Set(snap.tentativeWordKeys);
    const waiting = [snap.blockedWordKey, ...(snap.issues ?? []).map((x) => x.wordKey), snap.issue?.wordKey].filter(Boolean);

    for (const key of prevConfirmed) {
      if (!confirmed.has(key)) findings.push({ scenario: scenario.name, i, kind: 'CONFIRMED-LOST', key, isFinal: m.isFinal, text: m.text });
    }
    for (const key of prevTentative) {
      if (!tentative.has(key) && !confirmed.has(key) && !everConfirmed.has(key)) {
        vanished.set(key, { i, isFinal: m.isFinal, text: m.text });
      }
    }
    for (const key of waiting) {
      if (confirmed.has(key) || everConfirmed.has(key)) {
        underlinedWrongly.push({ i, key, isFinal: m.isFinal, text: m.text, kind: snap.issue?.wordKey === key ? snap.issue.kind : 'blocked' });
      }
    }
    for (const key of confirmed) everConfirmed.add(key);
    prevConfirmed = confirmed;
    prevTentative = tentative;
  });

  // Words flagged skipped/different that were later confirmed anyway = false flags.
  const flagThenConfirm = [];
  {
    const flagged = new Map();
    let snap;
    for (const m of messages) {
      snap = aligner.getSnapshot();
      for (const issue of snap.issues ?? []) flagged.set(issue.wordKey, issue.kind);
    }
    for (const key of everConfirmed) if (flagged.has(key)) flagThenConfirm.push({ key, kind: flagged.get(key) });
  }

  console.log(`\n=== ${scenario.name} (${messages.length} msgs) ===`);
  console.log(`  confirmed lost: ${findings.filter((f) => f.scenario === scenario.name).length}`);
  console.log(`  tentative vanished unconfirmed: ${vanished.size}`);
  for (const [key, v] of [...vanished].slice(0, 12)) console.log(`    ${key} vanished at msg ${v.i} (${v.isFinal ? 'final' : 'partial'}): ${v.text.slice(0, 60)}`);
  console.log(`  underlined-while-confirmed: ${underlinedWrongly.length}`);
  for (const u of underlinedWrongly.slice(0, 12)) console.log(`    ${u.key} ${u.kind} at msg ${u.i}: ${u.text.slice(0, 60)}`);
  console.log(`  flagged-then-confirmed: ${flagThenConfirm.length}`);
  for (const f of flagThenConfirm.slice(0, 12)) console.log(`    ${f.key} ${f.kind}`);
}

function findStartKey(scenario, keys) {
  const src = scenario.source;
  if (!src?.chapterId || !src?.verseIds?.length) return null;
  const needle = `${src.chapterId}:${src.verseIds[0]}:1`;
  return keys.includes(needle) ? needle : null;
}
