// Replay a hifz-voice-diagnostic JSON through aligner + tashkeel grader to
// show exactly which words would be flagged and why.
// Usage: node --experimental-strip-types research/voice-improvement/replay-diag-tashkeel.mjs <diag.json>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const app = path.join(root, 'apps/web');
const diagPath = process.argv[2];
const diag = JSON.parse(fs.readFileSync(diagPath, 'utf8'));

const { QuranTranscriptAligner, orthographicForms } = await import(pathToFileURL(path.join(root, 'packages/recitation-core/src/recitation-alignment.ts')).href);
const { RecitationReferenceWindow } = await import(pathToFileURL(path.join(root, 'packages/recitation-core/src/recitation-reference.ts')).href);
const { gradeTashkeel, describeTashkeelDiffs } = await import(pathToFileURL(path.join(root, 'packages/recitation-core/src/tashkeel.ts')).href);

const referenceText = JSON.parse(fs.readFileSync(path.join(app, 'public/quran-reference-v1.json'), 'utf8')).words;
const knownWords = new Set(referenceText.flatMap((w) => [...orthographicForms(w)]));

// Canonical Uthmani word texts keyed chapter:verse:position.
const wordText = new Map();
for (let page = 1; page <= 604; page++) {
  const d = JSON.parse(fs.readFileSync(path.join(app, `public/quran-pages-v1/${page}.json`), 'utf8'));
  for (const w of d.words) if (w.charType === 'word') wordText.set(`${w.chapterId}:${w.verseId}:${w.position}`, w.text);
}

// Start window from the diagnostic's session wordKey (or located wordKey).
const session = diag.events.find((e) => e.kind === 'session');
const located = diag.events.find((e) => e.kind === 'locator' && e.located);
const startKey = (located?.wordKey ?? session?.wordKey ?? '1:1:1');
console.log('startKey', startKey, 'hidden:', session?.hidden);

const window = new RecitationReferenceWindow(referenceText, startKey);
const aligner = new QuranTranscriptAligner([], { continuePastIssues: true, knownWords });
const extend = () => aligner.addReferenceWords(window.take(aligner.getSnapshot().nextWordKey));
extend();

for (const e of diag.events.filter((x) => x.kind === 'result' && x.isFinal && x.text?.trim())) {
  extend();
  const snap = aligner.update({ utteranceId: String(e.utteranceId), text: e.text, isFinal: true });
  const matched = snap.matchedWordKeys.map((key) => ({ key, text: wordText.get(key) })).filter((w) => w.text);
  const reports = gradeTashkeel(matched, e.text).filter((r) => r.gradedLetters > 0 && r.diffs.length);
  console.log(`\nFINAL t=${e.t}: ${e.text.slice(0, 90)}`);
  console.log(`  matched ${matched.length}, issues ${(snap.issues ?? []).length}, blocked ${snap.blockedWordKey}, ignored ${snap.ignoredTokenCount}`);
  for (const issue of snap.issues ?? []) console.log(`  ISSUE ${issue.kind} ${issue.wordKey} heard=${issue.heardText}`);
  if (snap.issue) console.log(`  ISSUE ${snap.issue.kind} ${snap.issue.wordKey} heard=${snap.issue.heardText}`);
  for (const r of reports) console.log(`  TASHKEEL-FLAG ${r.wordKey} canon=${wordText.get(r.wordKey)} heard=${r.heardText} | ${describeTashkeelDiffs(r)}`);
}
