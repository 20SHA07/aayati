// Follow engine: alignment of a known text to per-frame token probabilities,
// position tracking, and the transcripts handed to the reader. Frames are
// synthetic (no model), so these check the logic, not recognition quality.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { normalizeArabic, orthographicForms } from '../../../packages/recitation-core/src/recitation-alignment.ts';
import { encoderInput, leadingQuiet, logMel } from '../public/offline-recitation/follow/features.mjs';
import { align, buildGraph, createVocabulary, frameScores, greedyWords } from '../public/offline-recitation/follow/ctc-align.mjs';
import { Follower, FollowSession, FRAME_SECONDS, bareLetters, parseTokens } from '../public/offline-recitation/follow/follow-tracker.mjs';

const packTokens = readFileSync(new URL('../../../packages/voice-pack/offline-recitation/models/tokens.txt', import.meta.url), 'utf8');
const reference = JSON.parse(readFileSync(new URL('../../../packages/quran-data/assets/quran-reference-v1.json', import.meta.url), 'utf8')).words;

// A tiny vocabulary: tokens are word pieces, "_" marks a word start, last is blank.
const TOKENS = ['_قل', '_هو', '_الله', '_ا', 'حد', '_الص', 'مد', '_لم', '_يلد', '_ولم', '_يولد', 'َ', '<blk>'];
const skeletons = TOKENS.map((token, id) => (id === TOKENS.length - 1 ? '' : bareLetters(token.replace('_', ''))));
const wordStart = TOKENS.map((token) => token.startsWith('_'));
const vocabulary = createVocabulary(skeletons);
const V = TOKENS.length, BLANK = V - 1;

// Frames that "say" the given token ids, each held `hold` frames with a blank after.
function speak(ids, hold = 2, sure = 0.95) {
  const rows = [];
  for (const id of ids) { for (let i = 0; i < hold; i += 1) rows.push(id); rows.push(BLANK); }
  const out = new Float32Array(rows.length * V).fill(Math.log((1 - sure) / (V - 1)));
  rows.forEach((id, t) => { out[t * V + id] = Math.log(sure); });
  return { logProbs: out, frames: rows.length };
}
const id = (token) => TOKENS.indexOf(token);
const WORDS = [['قل'], ['هو'], ['الله'], ['احد'], ['الله'], ['الصمد'], ['لم'], ['يلد'], ['ولم'], ['يولد']];
const SAID = ['_قل', '_هو', '_الله', '_ا', 'حد', '_الله', '_الص', 'مد', '_لم', '_يلد', '_ولم', '_يولد'].map(id);

test('letters-only reduction matches the reader for every token of the voice pack and for Quran words', () => {
  const tokens = packTokens.split(/\r?\n/).filter(Boolean).map((line) => line.replace(/[\t ]\d+$/, ''));
  for (const token of tokens) assert.equal(bareLetters(token), normalizeArabic(token), token);
  for (let i = 0; i < reference.length; i += 97) assert.equal(bareLetters(reference[i]), normalizeArabic(reference[i]), reference[i]);
  const parsed = parseTokens(packTokens);
  assert.equal(parsed.skeletons.length, 1025);
  assert.equal(parsed.skeletons.at(-1), '');
});

test('every Quran word has a spelling the voice pack can produce', () => {
  const pack = createVocabulary(parseTokens(packTokens).skeletons);
  let unreachable = 0;
  for (let start = 0; start < reference.length; start += 500) {
    const words = reference.slice(start, start + 500).map((word) => [...orthographicForms(word)]);
    const graph = buildGraph(pack, words);
    // A word with no producible spelling leaves its boundary without incoming edges.
    for (let w = 0; w < words.length; w += 1) if (graph.incoming[graph.boundary[w + 1]].length === 0) unreachable += 1;
  }
  assert.equal(unreachable, 0);
});

test('the alignment reaches exactly the words that were said', () => {
  const graph = buildGraph(vocabulary, WORDS);
  const all = speak(SAID);
  assert.equal(align(vocabulary, graph, frameScores(vocabulary, all.logProbs, all.frames)).completed, 9);
  const some = speak(SAID.slice(0, 5));          // ... احد
  const result = align(vocabulary, graph, frameScores(vocabulary, some.logProbs, some.frames));
  assert.equal(result.completed, 3);
  assert.equal(result.insideWord, null);
  const half = speak(SAID.slice(0, 7));          // ... الله الص-
  const inside = align(vocabulary, graph, frameScores(vocabulary, half.logProbs, half.frames));
  assert.equal(inside.completed, 4);
  assert.equal(inside.insideWord, 5);
});

test('a window that starts mid-passage aligns from where its audio starts', () => {
  const graph = buildGraph(vocabulary, WORDS);
  const tail = speak(SAID.slice(6));             // الصمد لم يلد ولم يولد
  const result = align(vocabulary, graph, frameScores(vocabulary, tail.logProbs, tail.frames));
  assert.equal(result.completed, 9);
  assert.ok(!result.evidence.has(0), 'words before the window carry no evidence');
});

test('a correctly said word fits perfectly and a different word does not', () => {
  const graph = buildGraph(vocabulary, WORDS);
  const wrong = [...SAID]; wrong[8] = id('_ولم');   // said ولم where لم is expected
  const frames = speak(wrong);
  const scores = frameScores(vocabulary, frames.logProbs, frames.frames);
  const result = align(vocabulary, graph, scores);
  const fit = (word) => { const item = result.evidence.get(word); return (item.fit - item.bestFit) / (item.last - item.first + 1); };
  assert.ok(Math.abs(fit(5)) < 1e-6);
  assert.ok(fit(6) < -1, `expected a poor fit, got ${fit(6)}`);
});

test('vowel-only tokens and repeated letters do not change what was heard', () => {
  const frames = speak([id('_قل'), id('َ'), id('_هو')]);
  const scores = frameScores(vocabulary, frames.logProbs, frames.frames);
  assert.deepEqual(greedyWords(vocabulary, scores, skeletons, wordStart, 0, frames.frames - 1), ['قل', 'هو']);
});

test('the follower advances with the reciter, ignores silence and believes a re-read only when seen twice', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(100, WORDS); follower.setPosition(99);
  const first = speak(SAID.slice(0, 5));
  let update = follower.update(first.logProbs, first.frames, first.frames * 0.08);
  assert.deepEqual(update.reached.map((item) => item.ordinal), [100, 101, 102, 103]);
  const silent = new Float32Array(30 * V).fill(Math.log(0.01 / (V - 1)));
  for (let t = 0; t < 30; t += 1) silent[t * V + BLANK] = Math.log(0.99);
  update = follower.update(silent, 30, 10);
  assert.equal(update.voiced, false); assert.equal(follower.position, 103);
  const more = speak(SAID.slice(0, 12));
  update = follower.update(more.logProbs, more.frames, 12);
  assert.equal(follower.position, 109);
  const again = speak(SAID.slice(0, 3));         // back to قل هو الله
  update = follower.update(again.logProbs, again.frames, 14);
  assert.equal(follower.position, 109, 'one sighting is not enough');
  update = follower.update(again.logProbs, again.frames, 14.5);
  assert.equal(update.wentBack, true); assert.equal(follower.position, 102);
});

// Al-Fatihah sample, 2026-12-25: a word held for two seconds brings no new letters, which looked like silence.
const thenHeld = (ids, seconds) => {
  const said = speak(ids); const rest = Math.round(seconds / 0.08);
  const logProbs = new Float32Array((said.frames + rest) * V).fill(Math.log(0.05 / (V - 1))); logProbs.set(said.logProbs);
  for (let t = said.frames; t < said.frames + rest; t += 1) logProbs[t * V + BLANK] = Math.log(0.95);
  return { logProbs, frames: said.frames + rest, end: (said.frames + rest) * 0.08 };
};
test('words heard before a long held sound are credited, though its newest seconds bring no letters', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS); follower.setPosition(-1);
  const first = speak(SAID.slice(0, 2)); follower.update(first.logProbs, first.frames, first.frames * 0.08);
  assert.equal(follower.position, 1);
  const held = thenHeld(SAID.slice(0, 5), 3);
  const update = follower.update(held.logProbs, held.frames, held.end);
  assert.equal(follower.position, 3); assert.equal(update.voiced, true);
  // Nothing new since: that is a pause.
  const later = follower.update(held.logProbs, held.frames, held.end);
  assert.equal(later.voiced, false); assert.equal(follower.position, 3);
});
test('old audio before a silence never takes the reciter back', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS); follower.setPosition(-1);
  const all = speak(SAID.slice(0, 8)); follower.update(all.logProbs, all.frames, all.frames * 0.08);
  assert.equal(follower.position, 5);
  const back = thenHeld(SAID.slice(0, 3), 3);
  for (let i = 1; i < 4; i += 1) follower.update(back.logProbs, back.frames, all.frames * 0.08 + back.end * i);
  assert.equal(follower.position, 5);
});

test('the session reports expected words while they fit and the heard word when they do not', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS); follower.setPosition(-1);
  const session = new FollowSession(follower, { settleSeconds: 0, finalWords: 3 });
  const wrong = [...SAID]; wrong[8] = id('_ولم');
  const frames = speak(wrong);
  const { results } = session.update(frames.logProbs, frames.frames, frames.frames * 0.08);
  const rest = session.finish();
  const finals = [...results, ...rest].filter((result) => result.isFinal).map((result) => result.text).join(' ');
  // Everything before the mistake is reported as expected, the mistaken word
  // as what was heard. (A neighbour of a wrong word can be disturbed too; the
  // reader stops at the first one.)
  const words = finals.split(' ');
  assert.deepEqual(words.slice(0, 6), ['قل', 'هو', 'الله', 'احد', 'الله', 'الصمد']);
  assert.equal(words[6], 'ولم');
  assert.equal(words.at(-1), 'يولد');
  assert.deepEqual([...results, ...rest].filter((result) => result.isFinal).map((result) => result.utteranceId), [0]);
  assert.equal(session.utterance, 1, 'an empty finish does not open another phrase');
});

test('a pause closes the open phrase and nothing is reported before words are expected', () => {
  const idle = new FollowSession(new Follower(vocabulary, skeletons, wordStart));
  const frames = speak(SAID.slice(0, 3));
  assert.deepEqual(idle.update(frames.logProbs, frames.frames, 1).results, []);
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS); follower.setPosition(-1);
  const session = new FollowSession(follower);
  const first = session.update(frames.logProbs, frames.frames, frames.frames * 0.08).results;
  assert.equal(first.at(-1).isFinal, false);
  assert.deepEqual(session.silence(), []);
  const closed = session.silence();
  assert.equal(closed.length, 1); assert.equal(closed[0].isFinal, true); assert.equal(closed[0].text, 'قل هو الله');
});

test('audio features have the frame count and layout the encoder expects', () => {
  const samples = Float32Array.from({ length: 16000 }, (_, i) => 0.2 * Math.sin((i * 2 * Math.PI * 440) / 16000));
  const mel = logMel(samples);
  assert.equal(mel.frames, 100); assert.equal(mel.data.length, 100 * 80);
  // A 440 Hz tone puts its energy in a low mel bin.
  let best = 0; for (let m = 1; m < 80; m += 1) if (mel.data[50 * 80 + m] > mel.data[50 * 80 + best]) best = m;
  assert.ok(best > 5 && best < 20, `peak bin ${best}`);
  const input = encoderInput(samples);
  assert.equal(input.data.length, 80 * 100);
  let mean = 0; for (let f = 0; f < 100; f += 1) mean += input.data[best * 100 + f];
  assert.ok(Math.abs(mean / 100) < 1e-3, 'each feature is centred over the window');
});

test('the start finder spells every Quran word exactly as the reader does', async () => {
  const { quranWordForms } = await import('../public/offline-recitation/follow/start-finder.mjs');
  const { followForms } = await import('../app/follow-forms.ts');
  let differ = 0;
  for (const word of reference) {
    const a = [...new Set(quranWordForms(word))].sort().join('|');
    const b = [...new Set(followForms(word))].sort().join('|');
    if (a !== b) differ += 1;
  }
  assert.equal(differ, 0);
});

test('the start finder locks only when one passage clearly explains the audio', async () => {
  const { StartFinder } = await import('../public/offline-recitation/follow/start-finder.mjs');
  const words = ['قل', 'هو', 'الله', 'احد', 'الله', 'الصمد', 'لم', 'يلد', 'ولم', 'يولد', 'قل', 'هو'];
  const finder = new StartFinder(vocabulary, skeletons, wordStart, words, { minWords: 3, margin: 1 });
  const early = speak(SAID.slice(0, 2));              // قل هو: also at word 10
  assert.notEqual(finder.find(early.logProbs, early.frames)?.listening, false);
  const later = speak(SAID.slice(6, 12));             // الصمد لم يلد ولم يولد
  const found = finder.find(later.logProbs, later.frames);
  assert.equal(found.listening, false);
  assert.equal(found.start, 5);
  assert.equal(found.completed, 9);
});

// Real letters, so the opening formulas and any Quran word can be "said".
const pack = parseTokens(packTokens);
const letterTokens = new Map();
pack.skeletons.forEach((text, i) => { if (text.length === 1) { const k = `${pack.wordStart[i]}${text}`; if (!letterTokens.has(k)) letterTokens.set(k, i); } });
const letterList = [...new Set([...letterTokens.keys()].map((k) => k.replace(/^(true|false)/, '')))];
const WHOLE = ['والله', 'الذي'];   // the pack too has one token for each of these
const LETTERS = [...letterList.map((c) => [c, true]), ...letterList.map((c) => [c, false]), ...WHOLE.map((word) => [word, true]), ['', false]];
const letterVocabulary = createVocabulary(LETTERS.map(([c]) => c));
function sayWords(text) {
  const ids = text.split(' ').flatMap((word) => (WHOLE.includes(word) ? [word] : [...word]).map((c, i) => { if (c === '~') return LETTERS.length - 1;   /* a pause */ const at = LETTERS.findIndex(([l, start]) => l === c && start === (i === 0)); assert.ok(at >= 0, `no token for ${c}`); return at; }));
  const size = LETTERS.length, rows = ids.flatMap((i) => [i, size - 1]);
  const out = new Float32Array(rows.length * size).fill(Math.log(0.05 / (size - 1)));
  rows.forEach((i, t) => { out[t * size + i] = Math.log(0.95); });
  return [out, rows.length];
}
test('words said before the verse are not taken for a place in the Quran', async () => {
  const { StartFinder } = await import('../public/offline-recitation/follow/start-finder.mjs');
  const { referenceOrdinal } = await import('../../../packages/recitation-core/src/recitation-reference.ts');
  const finder = new StartFinder(letterVocabulary, LETTERS.map(([c]) => c), LETTERS.map(([, start]) => start), reference);
  const refuge = 'اعوذ بالله من الشيطان الرجيم', basmala = 'بسم الله الرحمن الرحيم';
  const place = (text) => { const found = finder.find(...sayWords(text)); return found && !found.listening ? finder.firstSpoken(...sayWords(text), found) : null; };
  // On their own they are no place at all (the first was taken for 16:98).
  assert.equal(place(refuge), null);
  assert.equal(place(basmala), null);
  assert.equal(place(`${refuge} ${basmala}`), null);
  // Then a verse: that verse, from its first word ("الرحمن الرحيم … خلق السماوات" was taken for 2:163).
  const verse = 'الم تر ان الله خلق السماوات والارض بالحق';
  for (const before of [refuge, basmala, `${refuge} ${basmala}`, 'الرحمن الرحيم']) assert.equal(place(`${before} ${verse}`), referenceOrdinal('14:19:1'), before);
  // Al-Fatihah's own basmala still counts, and so does 16:98 when it is recited.
  assert.equal(place(`${basmala} الحمد لله رب العالمين الرحمن الرحيم مالك يوم الدين`), 0);
  assert.equal(place(`${refuge} ${basmala} الحمد لله رب العالمين الرحمن الرحيم مالك يوم الدين`), 0);
  assert.equal(place('فاذا قرات القران فاستعذ بالله من الشيطان الرجيم'), referenceOrdinal('16:98:1'));
});

// The follower and the reader's transcripts, over windows that grow as the text is "said".
function recite(expected, text, everyLetters = 6) {
  const follower = new Follower(letterVocabulary, LETTERS.map(([c]) => c), LETTERS.map(([, start]) => start));
  follower.setWords(0, expected.split(' ').map((word) => [word])); follower.setPosition(-1);
  const session = new FollowSession(follower);
  const [all, total] = sayWords(text);
  const size = LETTERS.length, out = [];
  for (let end = everyLetters * 2; ; end += everyLetters * 2) {
    const last = Math.min(end, total), first = Math.max(0, last - 75);
    out.push(...session.update(all.slice(first * size, last * size), last - first, last * FRAME_SECONDS).results);
    if (last === total) break;
  }
  out.push(...session.finish());
  return out.filter((result) => result.isFinal);
}
test('"huwa" run into the words around it is not a mistake', () => {
  const verse = 'الغيب والشهادة هو الرحمن الرحيم هو الله الذي لا اله الا هو';
  const said = recite(verse, 'الغيب والشهادة هو الرحمن الرحيم والله الذي لا اله الا هو');
  assert.equal(said.map((result) => result.text).join(' '), verse);
  assert.ok(said.every((result) => result.wrongAt === undefined));
  // After a pause the h is always heard, so there it is a mistake.
  assert.ok(recite(verse, 'الغيب والشهادة هو الرحمن الرحيم ~~~~~~~~~~~~~~~~ والله الذي لا اله الا هو').some((result) => result.wrongAt === 5));
  // A different word there still is one.
  const other = recite(verse, 'الغيب والشهادة هو الرحمن الرحيم قالوا الذي لا اله الا هو');
  assert.notEqual(other.map((result) => result.text).join(' '), verse);
});
test('a wrong word is named although more was said after it, and counts once it is said right', () => {
  const verse = 'لا تجعل مع الله الها اخر فتقعد مذموما مخذولا وقضي ربك';
  const wrong = recite(verse, 'لا تجعل مع الله الها اخر فتلقي مذموما مخذولا وقضي ربك').find((result) => result.wrongAt !== undefined);
  assert.equal(wrong.wrongAt, 6);
  assert.match(wrong.wrongText, /فتلقي/);
  const fixed = recite(verse, 'لا تجعل مع الله الها اخر فتلقي مذموما مخذولا فتقعد مذموما مخذولا وقضي ربك');
  const at = fixed.findIndex((result) => result.wrongAt === 6);
  assert.ok(at >= 0);
  assert.match(fixed.slice(at + 1).map((result) => result.text).join(' '), /فتقعد مذموما مخذولا وقضي ربك$/);
});

test('two long words far ahead of every other passage are enough only when asked for', async () => {
  const { StartFinder } = await import('../public/offline-recitation/follow/start-finder.mjs');
  const words = ['قل', 'هو', 'الله', 'احد', 'الله', 'الصمد', 'لم', 'يلد', 'ولم', 'يولد', 'قل', 'هو'];
  const said = speak(SAID.slice(5, 8), 4);            // الله الصمد
  const find = (options, how) => new StartFinder(vocabulary, skeletons, wordStart, words, { shortMargin: 1, ...options }).find(said.logProbs, said.frames, how);
  assert.equal(find({}).listening, true);
  assert.equal(find({}, { short: true }).listening, false);
  assert.equal(find({}, { short: true }).start, 4);
  assert.equal(find({ shortLetters: 20 }, { short: true }).listening, true);
});

test('the start finder works out each different Quran word once, with the same spellings as one by one', async () => {
  const { StartFinder, quranWordForms } = await import('../public/offline-recitation/follow/start-finder.mjs');
  const finder = new StartFinder(vocabulary, skeletons, wordStart, reference);
  // One by one, the whole Quran took several seconds and held up the voice engine.
  assert.equal(new Set(finder.forms).size, new Set(reference).size);
  for (let i = 0; i < reference.length; i += 97) assert.deepEqual(finder.forms[i], quranWordForms(reference[i]));
});

test('each word reports when its parts were said, as a growing share of its letters', () => {
  const graph = buildGraph(vocabulary, WORDS);
  const all = speak(SAID);                       // every token held 2 frames then a blank: 3 frames per token
  const { evidence } = align(vocabulary, graph, frameScores(vocabulary, all.logProbs, all.frames));
  // "احد" is two tokens (ا + حد): two marks, 1/3 then all, in time order.
  const marks = evidence.get(3).marks;
  assert.equal(marks.length, 2);
  assert.ok(Math.abs(marks[0][1] - 1 / 3) < 1e-9 && marks[1][1] === 1, JSON.stringify(marks));
  assert.ok(marks[0][0] < marks[1][0]);
  // A word that is a single token has one mark, and it is the whole word.
  assert.deepEqual(evidence.get(0).marks.map((mark) => mark[1]), [1]);
  // Words come in the order they were said.
  assert.ok(evidence.get(1).marks[0][0] > evidence.get(0).marks[0][0]);
});

test('the follower passes the timings on in seconds, and a word under way keeps its partial share', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS); follower.setPosition(-1);
  const half = speak(SAID.slice(0, 7));          // ... الله الص-  (الصمد is under way)
  const update = follower.update(half.logProbs, half.frames, 10);
  const done = update.reached.find((item) => item.ordinal === 3);
  assert.equal(done.marks.length, 2);
  assert.ok(done.marks.every(([time]) => time > 10 - half.frames * 0.08 - 1e-9 && time <= 10), 'inside the window, in absolute seconds');
  assert.equal(update.inside, 5);
  const under = update.evidence(5);
  assert.deepEqual(under.marks.map((mark) => Number(mark[1].toFixed(2))), [0.6]);   // "الص" of "الصمد": 3 of its 5 letters
});

test('a leap over several words nobody was heard saying is only believed when seen twice running', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS); follower.setPosition(1);              // قل هو are done; الله احد الله الصمد come next
  const said = speak([id('_لم'), id('_يلد'), id('_ولم')]);           // but only words 6-8 are heard: four words in between were not
  const first = follower.update(said.logProbs, said.frames, 10);
  assert.deepEqual(first.reached, [], 'not believed on first sight');
  assert.equal(follower.position, 1);
  const second = follower.update(said.logProbs, said.frames, 10.6);
  assert.equal(follower.position, 8, 'believed when seen again');
  assert.ok(second.reached.some((item) => item.ordinal === 8));
  assert.ok(second.reached.filter((item) => item.unheard).length >= 3, 'the words in between are still reported as unheard');
});

test('a leap seen once, then contradicted, is dropped', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS); follower.setPosition(1);
  const far = speak([id('_لم'), id('_يلد'), id('_ولم')]);
  follower.update(far.logProbs, far.frames, 10);
  const near = speak([id('_الله'), id('_ا'), id('حد')]);              // the words that really come next
  follower.update(near.logProbs, near.frames, 10.6);
  assert.equal(follower.position, 3, 'carries on from the real next words');
});

test('a word whose single worst letter is far off is flagged, but not when its average fit is good, it is short, or another window saw it well', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS);
  const session = new FollowSession(follower);
  const word = (ordinal, extra) => ({ ordinal, settled: true, heard: ['x'], fit: -1.5, sure: -0.1, worstBest: -12, ...extra });
  assert.equal(session.mistaken(word(5)), true, 'الصمد: a wrong letter, average fit poor too');             // 5 letters
  assert.equal(session.mistaken(word(5, { fit: -0.3 })), false, 'average fit good: the model just hears this ending differently');
  assert.equal(session.mistaken(word(5, { worstBest: -3 })), false, 'only mildly off');
  assert.equal(session.mistaken(word(1)), false, 'هو is too short to judge by one letter');                    // 2 letters
  assert.equal(session.mistaken(word(5, { sure: -0.9 })), false, 'the model is not sure of what it heard');
  const off = new FollowSession(follower, { worstThreshold: null });
  assert.equal(off.mistaken(word(5)), false, 'the rule can be switched off');
});

test('one badly heard letter is enough in a four-letter word whose average fit is only fair', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS);
  const session = new FollowSession(follower);
  const word = (ordinal, extra) => ({ ordinal, settled: true, heard: ['x'], fit: -0.6, sure: -0.1, worstBest: -7, ...extra });
  const four = WORDS.findIndex((forms) => forms[0].length === 4);
  assert.ok(four >= 0, 'the passage has a four-letter word');
  assert.equal(session.mistaken(word(four)), true);
  assert.equal(session.mistaken(word(four, { fit: -0.3 })), false, 'average fit good');
  assert.equal(session.mistaken(word(four, { worstBest: -5 })), false, 'only mildly off');
});

test('a leap is never believed on a couple of short words that turn up further on', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS); follower.setPosition(1);
  const said = speak([id('_لم'), id('_يلد')]);                       // five letters, far ahead of where the reciter is
  for (const time of [10, 10.6, 11.2, 11.8]) assert.deepEqual(follower.update(said.logProbs, said.frames, time).reached, [], `not believed at ${time}`);
  assert.equal(follower.position, 1);
});

test('quiet before the voice is left out, and nothing else is', () => {
  const voice = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 8) * 0.3);
  const after = (seconds, noise = 0) => { const out = new Float32Array(seconds * 16000 + voice.length); for (let i = 0; i < out.length; i += 1) out[i] = Math.sin(i * 1.7) * noise; out.set(voice, seconds * 16000); return out; };
  assert.equal(leadingQuiet(voice), 0);
  for (const audio of [after(1.4), after(1.4, 0.005)]) {
    const cut = leadingQuiet(audio) / 16000;
    assert.ok(cut > 1.25 && cut < 1.4, `starts just before the voice: ${cut}`);
  }
  const click = after(1.4); click[3000] = 0.9;
  assert.ok(leadingQuiet(click) > 16000, 'a click is not the voice');
  assert.equal(leadingQuiet(new Float32Array(16000)), 0);
});

test('words are credited only beside one that was clearly heard: a word that is not the next one moves nothing', () => {
  const run = (said) => {
    const follower = new Follower(vocabulary, skeletons, wordStart);
    follower.setWords(0, WORDS); follower.setPosition(1);            // قل هو are done; الله احد الله come next
    const heard = speak(said);
    follower.update(heard.logProbs, heard.frames, 10);
    return follower.position;
  };
  assert.equal(run([id('_الله')]), 2, 'a clearly heard word is credited');
  assert.equal(run([id('_يلد')]), 1, 'a different word that is not the next one moves nothing');
});

test('a hum does not count as a word: enough of its own letters must be heard', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, [['الرحمن'], ['يتساءلون'], ['عم'], ['الله']]);
  const heard = (ordinal, text) => follower.clearlyHeard({ ordinal, heard: [text] });
  // What a 30 s hum was read as, against the words it was credited to (2026-12-22).
  assert.equal(heard(0, 'ان'), false);
  assert.equal(heard(1, 'واؤ'), false);
  assert.equal(heard(1, 'وااءاءام'), false);
  assert.equal(heard(0, 'الرحمن'), true);
  assert.equal(heard(0, 'رحمن'), true, 'a word whose start fell outside the window');
  assert.equal(heard(2, 'عم'), true, 'a two-letter word');
  assert.equal(heard(3, 'اله'), true, 'one letter dropped');
});

test('a reciter who starts again from before the session is credited from its first word (93:3, 2026-12-23)', () => {
  const run = (floor) => {
    const follower = new Follower(vocabulary, skeletons, wordStart);
    follower.setWords(0, WORDS); follower.setPosition(-1);
    const session = new FollowSession(follower, { floor });
    const heard = speak(SAID);
    return [...session.update(heard.logProbs, heard.frames, 5).results, ...session.finish()].map((result) => result.text);
  };
  for (const text of run(4)) assert.ok('الله الصمد لم يلد ولم يولد'.startsWith(text), text);
  assert.ok(run(4).length > 0);
  assert.ok(run(0).some((text) => text.startsWith('قل هو')));
});

test('a word that fits badly is not shown before it is judged', () => {
  const words = [{ ordinal: 0, fit: 0, time: 9.9, heard: ['قل'], marks: [] }, { ordinal: 1, fit: -3.45, time: 9.9, heard: ['ولتنظر'], marks: [] }];
  const follower = { forms: WORDS, base: 0, position: 1, heardUntil: null, update: () => ({ reached: words, voiced: true, wentBack: false, evidence: (ordinal) => words[ordinal] }) };
  const { results } = new FollowSession(follower).update(null, 0, 10);
  assert.deepEqual(results.map((result) => result.text), ['قل']);
});

test('after a pause, a phrase shared with the next verse does not step over its first word (14:22 -> 59:18, 2026-12-23)', () => {
  // Expected next: لم | هو الله ...; said after a long gap: something else, then the shared "هو الله".
  const run = (gapFrames, said) => {
    const follower = new Follower(vocabulary, skeletons, wordStart);
    follower.setWords(0, [['قل'], ['لم'], ['هو'], ['الله'], ['احد'], ['الصمد'], ['يلد']]); follower.setPosition(-1);
    const parts = [speak([id('_قل')]), speak(Array(gapFrames).fill(BLANK)), speak(said.map(id))];
    const logProbs = new Float32Array(parts.reduce((sum, part) => sum + part.logProbs.length, 0));
    let at = 0; for (const part of parts) { logProbs.set(part.logProbs, at); at += part.logProbs.length; }
    const frames = logProbs.length / V;
    const first = speak([id('_قل')]);
    follower.update(first.logProbs, first.frames, first.frames * 0.08);
    follower.update(logProbs, frames, frames * 0.08);
    return follower.update(logProbs, frames, frames * 0.08).position;
  };
  assert.equal(run(20, ['_ولم', '_يولد', '_هو', '_الله']), 0);   // a pause, other words, then two shared ones: another passage
  assert.equal(run(20, ['_ولم', '_هو', '_الله']), 3);            // one wrong word in its place is a mistake, reported at once
  assert.equal(run(1, ['_هو', '_الله']), 3);                      // no pause: a missed word is still stepped over
});

test('a noon that melts into the next letter is not a mistake (man dha heard as madha)', () => {
  const judge = (words, heard) => new FollowSession({ forms: words.map((word) => [word]), base: 0 }).mistaken({ ordinal: 0, settled: true, fit: -6.37, sure: -0.01, heard: [heard] });
  assert.equal(judge(['من', 'ذا'], 'ما'), false);
  assert.equal(judge(['من', 'عند'], 'ما'), true);   // the noon is said clearly before a throat letter
  assert.equal(judge(['من', 'ذا'], 'لا'), true);
  assert.equal(judge(['هو', 'ذا'], 'ما'), true);
});

test('a long word with nothing heard between two clearly heard words was skipped, however long the pause (2026-12-23)', () => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, WORDS); follower.setPosition(-1);
  const before = speak(SAID.slice(0, 6));                            // قل هو الله احد الله
  follower.update(before.logProbs, before.frames, before.frames * 0.08);
  assert.equal(follower.position, 4);
  // The next window starts in the pause: the earlier words have left it, and الصمد is never said.
  const parts = [speak(Array(12).fill(BLANK)), speak([id('_لم'), id('_يلد'), id('_ولم')])];
  const logProbs = new Float32Array(parts[0].logProbs.length + parts[1].logProbs.length);
  logProbs.set(parts[0].logProbs); logProbs.set(parts[1].logProbs, parts[0].logProbs.length);
  const { reached } = follower.update(logProbs, logProbs.length / V, (before.frames + logProbs.length / V) * 0.08);
  const missed = reached.find((item) => item.ordinal === 5);
  assert.equal(missed.unheard, true);
  assert.equal(missed.fit, -99);
});

// Windows over one long recitation: each entry is [tokens in the window, seconds heard so far].
const throughWindows = (expected, windows) => {
  const follower = new Follower(vocabulary, skeletons, wordStart);
  follower.setWords(0, expected); follower.setPosition(-1);
  const reached = [];
  for (const [ids, end] of windows) { const { logProbs, frames } = speak(ids); reached.push(...follower.update(logProbs, frames, end).reached); }
  return { follower, reached };
};
const SECONDS = 3 * 0.08;                        // one spoken token
// The reciter says الصمد where the text has a long, quite different word.
const OTHER = WORDS.map((forms, i) => (i === 5 ? ['قلهوقلهوقل'] : forms));
const QUIET = Array(4).fill(BLANK);

test('a wrong word said slowly is reported, though it left the window before the next word came (2026-12-25)', () => {
  const { reached } = throughWindows(OTHER, [
    [SAID.slice(0, 6), 6 * SECONDS],             // ... احد الله
    [[...SAID.slice(3, 8), ...QUIET], 12 * SECONDS], [[...SAID.slice(4, 8), ...QUIET, BLANK], 13 * SECONDS],   // الصمد, held
    [SAID.slice(8), 16 * SECONDS + 3],           // لم يلد ولم يولد: الصمد is gone
  ]);
  const wrong = reached.find((item) => item.ordinal === 5);
  assert.deepEqual(wrong.heard, ['الصمد']);
  assert.ok(wrong.fit < -6, `fit ${wrong.fit}`);
  for (const item of reached) if (item.ordinal !== 5) assert.ok(item.fit > -0.5, `word ${item.ordinal} fit ${item.fit}`);
});

test('a word the window lost, with nothing else heard in its place, keeps the benefit of the doubt', () => {
  const { reached } = throughWindows(WORDS, [
    [SAID.slice(0, 6), 6 * SECONDS],
    [SAID.slice(8), 12 * SECONDS + 3],
  ]);
  const lost = reached.find((item) => item.ordinal === 5);
  assert.equal(lost.fit, 0); assert.deepEqual(lost.heard, []);
});

test('repeating the words before is not another word in the place of the next', () => {
  const { reached } = throughWindows(WORDS, [
    [SAID.slice(0, 6), 6 * SECONDS],
    [[...SAID.slice(2, 6), ...SAID.slice(2, 6)], 10 * SECONDS], [[...SAID.slice(2, 6), ...SAID.slice(2, 6), BLANK], 11 * SECONDS],
    [SAID.slice(8), 14 * SECONDS + 3],
  ]);
  const flagged = reached.filter((item) => item.fit < -6);
  assert.deepEqual(flagged.map((item) => item.ordinal), []);
});

test('a word the window lost does not hold the reciter back when no other word was heard there (the sample recitation, 2026-12-25)', () => {
  const words = [['قل'], ['هو'], ['الله'], ['احد'], ['الصمد'], ['لم']];
  // The next window opens on الصمد, just begun.
  const { follower } = throughWindows(words, [[SAID.slice(0, 3), 3 * SECONDS], [[id('_الص')], 9 * SECONDS]]);
  assert.equal(follower.position, 3);
});
