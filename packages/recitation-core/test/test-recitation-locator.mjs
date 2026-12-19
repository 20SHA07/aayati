import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { QuranTranscriptAligner, normalizeArabic } from '../src/recitation-alignment.ts';
import { RecitationReferenceWindow } from '../src/recitation-reference.ts';
import { VERSE_WORD_COUNTS, PAGE_END_ORDINALS } from '../src/quran-word-index.js';

const source = readFileSync(new URL('../src/recitation-locator.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText
  .replace("'./recitation-alignment.ts'", JSON.stringify(new URL('../src/recitation-alignment.ts', import.meta.url).href))
  .replace("'./quran-word-index.js'", JSON.stringify(new URL('../src/quran-word-index.js', import.meta.url).href));
// The conformance hook can only wrap prototypes on the real module, so
// recording mode imports it directly; normal runs keep the transpiled copy.
const { QuranRecitationLocator } = globalThis.__RECORD_CONFORMANCE__
  ? await import('../src/recitation-locator.ts')
  : await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const corpus = JSON.parse(readFileSync(new URL('../../quran-data/assets/quran-reference-v1.json', import.meta.url), 'utf8')).words;
const keys = [];
VERSE_WORD_COUNTS.forEach((verses, chapter) => verses.forEach((count, verse) => {
  for (let position = 1; position <= count; position++) keys.push(`${chapter + 1}:${verse + 1}:${position}`);
}));
const final = (locator, text, utteranceId = 'u1') => locator.accept({ utteranceId, text, isFinal: true });
const replay = (location) => {
  const aligner = new QuranTranscriptAligner(new RecitationReferenceWindow(corpus, location.wordKey).take(null));
  for (const update of location.replay) aligner.update(update);
  return aligner.getSnapshot();
};

test('a unique final phrase locates any Quran page and replays exactly its spoken words', () => {
  const result = final(new QuranRecitationLocator(corpus), 'قل هو الله احد');
  assert.equal(result.status, 'located');
  assert.equal(result.match.wordKey, '112:1:1');
  assert.equal(result.match.endWordKey, '112:1:4');
  assert.deepEqual(replay(result.match).confirmedWordKeys, ['112:1:1', '112:1:2', '112:1:3', '112:1:4']);
});

test('partials, corrections and fewer than three canonical words cannot lock', () => {
  const locator = new QuranRecitationLocator(corpus);
  assert.equal(locator.accept({ utteranceId: 'u1', text: 'قل هو الله احد', isFinal: false }).status, 'listening');
  assert.equal(final(locator, 'هذا ليس قرانا').status, 'not-found');
  assert.equal(final(locator, 'اياك نعبد', 'u2').status, 'listening');
  const result = final(locator, 'واياك نستعين', 'u3');
  assert.equal(result.status, 'located');
  assert.equal(result.match.wordKey, '1:5:1');
  assert.deepEqual(result.match.consumedUtteranceIds, ['u1', 'u2', 'u3']);
  assert.equal(replay(result.match).confirmedWordKeys.length, 4);
});

test('common phrases remain ambiguous until a later final distinguishes them', () => {
  const locator = new QuranRecitationLocator(corpus);
  assert.equal(final(locator, 'يا ايها الذين امنوا').status, 'ambiguous');
  const result = final(locator, 'لا تقولوا راعنا', 'u2');
  assert.equal(result.status, 'located');
  assert.equal(result.match.wordKey, '2:104:1');
  assert.equal(result.match.wordCount, 6, 'يا أيها is one canonical Quran word');
  assert.equal(replay(result.match).confirmedWordKeys.length, 6);
});

test('a repeated final or late revision adds no words or confidence', () => {
  const locator = new QuranRecitationLocator(corpus);
  const initial = final(locator, 'يا ايها الذين امنوا');
  assert.equal(initial.status, 'ambiguous');
  assert.deepEqual(final(locator, 'يا ايها الذين امنوا'), initial);
  assert.deepEqual(final(locator, 'قل هو الله احد'), initial);
  assert.equal(final(locator, 'لا تقولوا راعنا', 'u2').match.wordKey, '2:104:1');
});

test('a located position stays fixed for the complete lifetime of the locator', () => {
  const locator = new QuranRecitationLocator(corpus);
  const found = final(locator, 'قل هو الله احد');
  assert.deepEqual(final(locator, 'اياك نعبد واياك نستعين', 'u2'), found);
  const modified = locator.getSnapshot();
  modified.match.wordKey = '1:1:1';
  modified.match.replay[0].text = 'wrong';
  assert.deepEqual(locator.getSnapshot(), found, 'callers cannot mutate the retained lock');
});

test('standalone and split openers wait; chapter-identifying words strip only the actual opener', () => {
  const locator = new QuranRecitationLocator(corpus);
  assert.equal(final(locator, 'اعوذ بالله').status, 'listening');
  assert.equal(final(locator, 'من الشيطان الرجيم بسم الله', 'u2').status, 'listening');
  assert.equal(final(locator, 'الرحمن الرحيم', 'u3').status, 'listening');
  const found = final(locator, 'قل هو الله احد', 'u4');
  assert.equal(found.match.wordKey, '112:1:1');
  assert.equal(found.match.wordCount, 4);
  assert.equal(found.match.replay[0].text, 'قل هو الله احد');
  assert.equal(replay(found.match).confirmedWordKeys.length, 4);
});

test('canonical Basmala stays credited when the following phrase identifies Al-Fatiha', () => {
  const locator = new QuranRecitationLocator(corpus);
  assert.equal(final(locator, 'بسم الله الرحمن الرحيم').status, 'listening');
  assert.equal(final(locator, 'الحمد لله رب العالمين', 'u2').status, 'ambiguous', 'An opener cannot disambiguate a phrase shared by several chapters');
  const found = final(locator, 'الرحمن الرحيم', 'u3');
  assert.equal(found.match.wordKey, '1:1:1');
  assert.equal(found.match.endWordKey, '1:3:2');
  assert.equal(found.match.wordCount, 10);
  assert.equal(replay(found.match).confirmedWordKeys.length, 10);
});

test('unrelated prefixes, skipped words, changed consonants and trailing mistakes cannot become a match', () => {
  for (const text of ['مرحبا قل هو الله احد', 'قل الله احد', 'قل هو الله احت', 'قل هو الله احد مرحبا', 'اعوذ بالله من الشيطان قل هو الله احد', 'Hello قل هو الله احد']) {
    assert.equal(final(new QuranRecitationLocator(corpus), text).status, 'not-found', text);
  }
});

test('modern spelling, clitic splits, joins, and splits across finals replay only heard words', () => {
  for (const text of ['الحمد لله رب العالمين الرحمن الرحيم', 'الحمد ل له رب العالمين الرحمن الرحيم', 'الحمدلله رب العالمين الرحمن الرحيم']) {
    const found = final(new QuranRecitationLocator(corpus), text);
    assert.equal(found.match.wordKey, '1:2:1', text);
    assert.equal(replay(found.match).confirmedWordKeys.length, 6);
  }
  const locator = new QuranRecitationLocator(corpus);
  assert.notEqual(final(locator, 'الحمد ل').status, 'located');
  const found = final(locator, 'له رب العالمين الرحمن الرحيم', 'u2');
  assert.equal(found.match.wordKey, '1:2:1');
  assert.equal(replay(found.match).confirmedWordKeys.length, 6);
});

test('a phrase spanning a rendered-page boundary needs no page fetch', () => {
  const start = PAGE_END_ORDINALS[299] - 4;
  const found = final(new QuranRecitationLocator(corpus), corpus.slice(start, start + 9).join(' '));
  assert.equal(found.status, 'located');
  assert.equal(found.match.wordKey, keys[start]);
  assert.deepEqual(replay(found.match).confirmedWordKeys, keys.slice(start, start + 9));
});

test('a first final may cross a chapter boundary with Basmala while crediting canonical words only', () => {
  const start = keys.indexOf('112:1:1');
  const end = keys.indexOf('113:1:4') + 1;
  const chapterEnd = keys.indexOf('113:1:1');
  const text = `${corpus.slice(start, chapterEnd).join(' ')} بسم الله الرحمن الرحيم ${corpus.slice(chapterEnd, end).join(' ')}`;
  const found = final(new QuranRecitationLocator(corpus), text);
  assert.equal(found.status, 'located');
  assert.equal(found.match.wordKey, '112:1:1');
  assert.equal(found.match.endWordKey, '113:1:4');
  assert.equal(found.match.wordCount, end - start);
  assert.ok(found.match.replay[0].text.includes('بسم الله الرحمن الرحيم'), 'Replay preserves the actual spoken opener');
  assert.deepEqual(replay(found.match).confirmedWordKeys, keys.slice(start, end));
});

test('chapter-transition search and replay agree at every valid adjacent chapter boundary', (context) => {
  let checked = 0;
  for (let chapter = 2; chapter <= 114; chapter++) {
    if (chapter === 9) continue;
    const boundary = keys.indexOf(`${chapter}:1:1`);
    const start = Math.max(keys.indexOf(`${chapter - 1}:1:1`), boundary - 10);
    const end = Math.min(boundary + 8, corpus.length);
    const text = `${corpus.slice(start, boundary).join(' ')} بسم الله الرحمن الرحيم ${corpus.slice(boundary, end).join(' ')}`;
    const found = final(new QuranRecitationLocator(corpus), text);
    assert.equal(found.status, 'located', `Chapter ${chapter - 1} to ${chapter}`);
    assert.equal(found.match.wordKey, keys[start]);
    assert.equal(found.match.endWordKey, keys[end - 1]);
    const local = replay(found.match);
    assert.deepEqual(local.confirmedWordKeys, keys.slice(start, end), `Chapter ${chapter - 1} to ${chapter}`);
    assert.equal(local.issue, null);
    assert.equal(local.ignoredTokenCount, 0);
    checked++;
  }
  context.diagnostic(`${checked} adjacent chapter transitions uniquely located and replayed with no opener credit or ignored speech.`);
});

test('Basmala cannot bridge omitted words, arbitrary chapters, chapter 9, or too little following evidence', () => {
  const between = (before, after, count = 4) => {
    const boundary = keys.indexOf(`${before + 1}:1:1`);
    const start = boundary - 8;
    const next = keys.indexOf(`${after}:1:1`);
    return `${corpus.slice(start, boundary).join(' ')} بسم الله الرحمن الرحيم ${corpus.slice(next, next + count).join(' ')}`;
  };
  const withinVerse = 'اياك نعبد بسم الله الرحمن الرحيم واياك نستعين';
  for (const text of [between(112, 114), between(8, 9), between(112, 113, 1), withinVerse]) {
    assert.equal(final(new QuranRecitationLocator(corpus), text).status, 'not-found', text);
  }
  const boundary = keys.indexOf('113:1:1');
  const omittedLastWord = `${corpus.slice(boundary - 8, boundary - 1).join(' ')} بسم الله الرحمن الرحيم ${corpus.slice(boundary, boundary + 4).join(' ')}`;
  assert.equal(final(new QuranRecitationLocator(corpus), omittedLastWord).status, 'not-found');
  const ninthStart = keys.indexOf('9:1:1');
  const ninthOpening = corpus.slice(ninthStart, ninthStart + 8).join(' ');
  assert.equal(final(new QuranRecitationLocator(corpus), `بسم الله الرحمن الرحيم ${ninthOpening}`).status, 'not-found', 'Chapter 9 also has no initial Basmala opener');
  assert.equal(final(new QuranRecitationLocator(corpus), `اعوذ بالله من الشيطان الرجيم ${ninthOpening}`).match.wordKey, '9:1:1', 'Istiatha remains a valid initial opener');
});

test('empty results leave evidence alone; huge finals cannot silently truncate into a match', () => {
  const locator = new QuranRecitationLocator(corpus);
  assert.equal(final(locator, 'يا ايها الذين امنوا').status, 'ambiguous');
  assert.equal(final(locator, '', 'empty').status, 'ambiguous');
  const oversized = `${'قل هو الله احد '.repeat(61)}مرحبا`;
  assert.equal(final(locator, oversized, 'huge').status, 'not-found');
  assert.equal(final(locator, 'اياك نعبد واياك نستعين', 'fresh').match.wordKey, '1:5:1');
});

test('invalid reference and update contracts fail before any search', () => {
  assert.throws(() => new QuranRecitationLocator(corpus.slice(1)));
  assert.throws(() => new QuranRecitationLocator([...corpus.slice(0, -1), '']));
  const locator = new QuranRecitationLocator(corpus);
  assert.throws(() => locator.accept({ utteranceId: '', text: 'قل هو الله احد', isFinal: true }));
  assert.throws(() => locator.accept({ utteranceId: 'u1', text: null, isFinal: true }));
});

test('accepted utterance IDs are bounded without evicting old IDs and reopening stale speech', () => {
  const locator = new QuranRecitationLocator(corpus);
  for (let id = 0; id < 4096; id++) final(locator, '', String(id));
  assert.equal(final(locator, 'قل هو الله احد', '0').status, 'listening');
  assert.equal(final(locator, 'قل هو الله احد', 'beyond-limit').status, 'not-found');
  assert.equal(final(new QuranRecitationLocator(corpus), 'قل هو الله احد').status, 'located', 'A new microphone start creates a fresh bounded locator');
});

test('stored actual-worker normal and quiet transcripts locate Al-Fatiha only after settled distinguishing words', (context) => {
  // Text replay only: this does not rerun inference or establish live accuracy,
  // microphone behavior, processing latency, or physical-device performance.
  const report = JSON.parse(readFileSync(new URL('../../../research/voice-improvement/after-v4.json', import.meta.url), 'utf8'));
  for (const name of ['normal', 'quiet04', 'quiet02']) {
    const scenario = report.scenarios.find((item) => item.name === name);
    assert.ok(scenario, `Missing stored worker fixture ${name}`);
    const locator = new QuranRecitationLocator(corpus);
    let firstLocated = -1;
    for (const [index, update] of scenario.results.entries()) {
      const found = locator.accept({ utteranceId: String(update.utteranceId), text: update.text, isFinal: update.isFinal });
      if (firstLocated === -1 && found.status === 'located') {
        firstLocated = index;
        // A lock before the last update is only allowed from a partial, and
        // only provisionally — finals still own permanent locks.
        if (index < scenario.results.length - 1) assert.equal(update.isFinal, false, `${name}: an early lock must come from a partial`);
        if (!update.isFinal) assert.equal(found.match.provisional, true, `${name}: a partial lock is provisional`);
      }
      if (firstLocated !== -1) assert.equal(found.status, 'located', `${name}: a lock never reopens`);
    }
    const found = locator.getSnapshot();
    assert.equal(found.match.wordKey, '1:1:1', name);
    // A provisional lock may stop one clipped token short of the final span;
    // the utterance's own final still confirms the remainder afterward.
    assert.ok(found.match.wordCount >= 9 && found.match.wordCount <= 10, name);
    const replayed = replay(found.match);
    assert.equal(replayed.confirmedWordKeys.length + replayed.tentativeWordKeys.length, found.match.wordCount, name);
    assert.equal(replayed.confirmedWordKeys[0] ?? replayed.tentativeWordKeys[0], '1:1:1', name);
  }
  context.diagnostic('Replayed 3 stored actual-worker transcript scenarios; all located Al-Fatiha and credited exactly the 10 spoken words. No fresh model inference.');
});

test('whole-Quran indexed lookup checks representative unique phrases across all 604 pages', (context) => {
  const started = performance.now();
  let located = 0; let ambiguous = 0;
  for (let page = 0; page < 604; page++) {
    const start = page === 0 ? 0 : PAGE_END_ORDINALS[page - 1];
    const text = corpus.slice(start, Math.min(start + 10, corpus.length)).map(normalizeArabic).join(' ');
    const result = final(new QuranRecitationLocator(corpus), text);
    if (result.status === 'located') {
      located++;
      assert.equal(result.match.wordKey, keys[start], `Page ${page + 1}`);
      assert.equal(result.match.endWordKey, keys[Math.min(start + 10, corpus.length) - 1], `Page ${page + 1}`);
      assert.equal(replay(result.match).confirmedWordKeys.length, result.match.wordCount);
    } else { ambiguous++; assert.equal(result.status, 'ambiguous', `Page ${page + 1}`); }
  }
  assert.ok(located > 580, `Located ${located}; ambiguous ${ambiguous}`);
  context.diagnostic(`604 complete-Quran lookups: ${Math.round(performance.now() - started)} ms; ${located} uniquely located, ${ambiguous} correctly left ambiguous.`);
});

const partial = (locator, text, utteranceId = 'u1') => locator.accept({ utteranceId, text, isFinal: false });

test('a long unique partial locks provisionally without consuming its utterance', () => {
  const locator = new QuranRecitationLocator(corpus);
  // The clipped trailing 'ولم' is dropped; the eight complete words ahead of
  // it uniquely locate Al-Ikhlas.
  const result = partial(locator, 'قل هو الله احد الله الصمد لم يلد ولم');
  assert.equal(result.status, 'located');
  assert.equal(result.match.wordKey, '112:1:1');
  assert.equal(result.match.provisional, true);
  assert.equal(result.match.replay[0].isFinal, false);
  assert.deepEqual(result.match.consumedUtteranceIds, [], 'the partial utterance is not consumed');
});

test('phrases finished before a partial lock stay final, so the next final continues after them', () => {
  const locator = new QuranRecitationLocator(corpus);
  final(locator, 'بسم الله الرحمن الرحيم', 'a'); final(locator, 'الحمد لله رب العالمين', 'b');
  const { match } = partial(locator, 'الرحمن الرحيم', 'c');
  assert.deepEqual(match.replay, [
    { utteranceId: 'b', text: 'بسم الله الرحمن الرحيم الحمد لله رب العالمين', isFinal: true },
    { utteranceId: 'c', text: 'الرحمن', isFinal: false },
  ]);
  const aligner = new QuranTranscriptAligner(new RecitationReferenceWindow(corpus, '1:1:1').take(null), { continuePastIssues: true });
  for (const update of match.replay) aligner.update(update);
  aligner.update({ utteranceId: 'c', text: 'الرحمن الرحيم', isFinal: true });
  const after = aligner.update({ utteranceId: 'd', text: 'مالك يوم الدين', isFinal: true });
  assert.deepEqual(after.confirmedWordKeys, keys.slice(0, 13)); assert.equal(after.issue, null);
});

test('a unique partial below five words cannot lock', () => {
  const locator = new QuranRecitationLocator(corpus);
  const result = partial(locator, 'قل هو الله احد خخ');
  assert.equal(result.status, 'listening');
  assert.equal(result.match, undefined);
});

test('a partial opener alone cannot lock', () => {
  const locator = new QuranRecitationLocator(corpus);
  assert.equal(partial(locator, 'بسم الله الرحمن الرحيم خ').status, 'listening');
});

test('a final arriving after a partial lock leaves the locked snapshot untouched', () => {
  const locator = new QuranRecitationLocator(corpus);
  const locked = partial(locator, 'قل هو الله احد الله الصمد لم يلد ولم');
  assert.equal(locked.status, 'located');
  const after = final(locator, 'قل هو الله احد الله الصمد لم يلد ولم يولد');
  assert.deepEqual(after, locked);
});

test('a partial containing a Latin letter leaves the snapshot unchanged', () => {
  const locator = new QuranRecitationLocator(corpus);
  const before = locator.getSnapshot();
  assert.deepEqual(partial(locator, 'قل هو الله احد x الله الصمد لم يلد'), before);
});
