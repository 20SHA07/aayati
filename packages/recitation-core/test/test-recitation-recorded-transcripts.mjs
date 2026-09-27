// Run: node --experimental-strip-types --test scripts/test-recitation-recorded-transcripts.mjs
// Replays stored actual-worker text only: no model inference, audio capture,
// network, or timing claims. Requires the repository's research fixtures.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPage } from 'quran-meta/hafs';
import { QuranTranscriptAligner, referenceWordKey } from '../src/recitation-alignment.ts';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const research = join(app, '..', '..', 'research', 'voice-improvement');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const report = readJson(join(research, 'after-v4.json'));
const manifest = readJson(join(research, 'fixtures', 'manifest.json'));
const pageWords = (page) => readJson(join(app, '..', 'quran-data', 'assets', 'quran-pages-v1', `${page}.json`)).words.filter((word) => word.charType === 'word');
const opening = pageWords(1).filter((word) => word.verseId <= 3);
assert.equal(opening.length, 10);
assert.deepEqual(report.scenarios.map(({ name }) => name), [
  'normal', 'quiet04', 'quiet02', 'continuous',
  'Alafasy_128kbps-112-complete', 'Husary_128kbps-112-complete',
]);

function referenceFor(scenario) {
  if (!scenario.source) return opening;
  const fixture = manifest.fixtures.find(({ id }) => id === scenario.source.id);
  assert.ok(fixture, `Missing manifest entry for ${scenario.name}`);
  const pages = [...new Set(fixture.verseIds.map((verse) => findPage(fixture.chapterId, verse)))];
  const words = pages.flatMap(pageWords).filter((word) => word.chapterId === fixture.chapterId && fixture.verseIds.includes(word.verseId));
  assert.deepEqual(words.map(referenceWordKey), fixture.expectedWordKeys);
  return words;
}

function replay(scenario, includePartials) {
  const words = referenceFor(scenario);
  const expected = words.map(referenceWordKey);
  const passes = scenario.name === 'continuous' ? 3 : 1;
  assert.equal(scenario.coverage.expectedWords, words.length * passes);
  const messages = scenario.results.filter((message) => includePartials || message.isFinal);
  let aligner = new QuranTranscriptAligner(words);
  let previous = aligner.getSnapshot();
  let completedPasses = 0;
  let uncertainPartials = 0;
  let finalBlocks = 0;
  let activeUtterance = null;
  for (const message of messages) {
    const utteranceId = String(message.utteranceId);
    if (previous.confirmedWordKeys.length === expected.length && activeUtterance !== utteranceId) {
      // The stress recording repeats the identical selected range. Start a
      // separate practice pass, as explicit range reselection would do; the
      // production aligner does not silently rewind after finishing a range.
      assert.equal(scenario.name, 'continuous');
      completedPasses += 1;
      aligner = new QuranTranscriptAligner(words);
      previous = aligner.getSnapshot();
    }
    const current = aligner.update({ utteranceId, text: message.text, isFinal: message.isFinal });
    assert.deepEqual(current.confirmedWordKeys, expected.slice(0, current.confirmedWordKeys.length), `${scenario.name}: durable matches must remain a contiguous canonical prefix`);
    if (!message.isFinal) {
      assert.deepEqual(current.confirmedWordKeys, previous.confirmedWordKeys, `${scenario.name}: partials must not commit words`);
      if (current.uncertain) uncertainPartials += 1;
    } else if (current.blockedWordKey) finalBlocks += 1;
    previous = current;
    activeUtterance = utteranceId;
  }
  assert.deepEqual(previous.confirmedWordKeys, expected, `${scenario.name}: final text lost expected coverage`);
  assert.deepEqual(previous.tentativeWordKeys, []);
  assert.equal(previous.blockedWordKey, null);
  assert.equal(previous.nextWordKey, null);
  assert.equal(finalBlocks, 0, 'These stored finals contain all expected words without omissions');
  completedPasses += 1;
  assert.equal(completedPasses, passes);
  return { words: expected.length * passes, passes, uncertainPartials, messages: messages.length };
}

for (const scenario of report.scenarios) {
  test(`${scenario.name}: stored final and cumulative-partial transcripts retain full coverage`, (context) => {
    const finals = replay(scenario, false);
    const live = replay(scenario, true);
    assert.equal(finals.words, live.words);
    context.diagnostic(`${live.words}/${scenario.coverage.expectedWords} words across ${live.passes} selected-range pass(es); ${live.messages} messages; ${live.uncertainPartials} uncertain partial(s) corrected by final evidence.`);
  });
}
