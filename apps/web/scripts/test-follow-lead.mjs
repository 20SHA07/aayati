// The quick look at the newest audio that decides what is shown right now.
// Frames are synthetic (no model): this checks the logic, not recognition.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createVocabulary } from '../public/offline-recitation/follow/ctc-align.mjs';
import { FRAME_SECONDS } from '../public/offline-recitation/follow/follow-tracker.mjs';
import { Lead } from '../public/offline-recitation/follow/lead.mjs';

const TOKENS = ['_قل', '_هو', '_الله', '_ا', 'حد', '_الص', 'مد', '_لم', '_يلد', '<blk>'];
const skeletons = TOKENS.map((token) => (token === '<blk>' ? '' : token.replace('_', '')));
const wordStart = TOKENS.map((token) => token.startsWith('_'));
const vocabulary = createVocabulary(skeletons);
const V = TOKENS.length;
const FORMS = [['قل'], ['هو'], ['الله'], ['احد'], ['الله'], ['الصمد'], ['لم'], ['يلد']];

function speak(tokens) {
  const rows = tokens.flatMap((token) => [TOKENS.indexOf(token), TOKENS.indexOf(token), V - 1]);
  const logProbs = new Float32Array(rows.length * V).fill(Math.log(0.05 / (V - 1)));
  rows.forEach((id, t) => { logProbs[t * V + id] = Math.log(0.95); });
  return { logProbs, frames: rows.length, end: rows.length * FRAME_SECONDS };
}
const look = (lead, follower, tokens, end) => { const s = speak(tokens); return lead.update({ base: 0, forms: FORMS, heardUntil: null, ...follower }, s.logProbs, s.frames, end ?? s.end).map((word) => word.ordinal); };
const make = () => new Lead(vocabulary, skeletons, wordStart);

test('words said past the credited place are shown, in order, and no further', () => {
  const lead = make();
  assert.deepEqual(look(lead, { position: 0 }, ['_قل', '_هو', '_الله']), [1, 2]);
  assert.equal(lead.front(0), 2);
});

test('a partly said word reports only the share that was heard', () => {
  const lead = make();
  const said = speak(['_الله', '_الص']);
  const words = lead.update({ base: 0, forms: FORMS, heardUntil: null, position: 4 }, said.logProbs, said.frames, said.end);
  assert.equal(words.length, 1);
  assert.ok(words[0].marks.at(-1)[1] < 1);
});

test('a different word shows nothing, and nothing after it', () => {
  const lead = make();
  assert.deepEqual(look(lead, { position: 0 }, ['_قل', '_يلد', '_الله']), []);
});

test('one letter misheard in a word does not hide the words after it, once the next is clear', () => {
  const tokens = ['_لا', '_ولا', '_ما', '_يستوي', '_قل', '<blk>']; const letters = tokens.map((token) => (token === '<blk>' ? '' : token.slice(1)));
  const words = createVocabulary(letters); const size = tokens.length;
  const shown = (...said) => {
    const rows = said.flatMap((token) => [tokens.indexOf(token), tokens.indexOf(token), size - 1]);
    const logProbs = new Float32Array(rows.length * size).fill(Math.log(0.05 / (size - 1)));
    rows.forEach((id, t) => { logProbs[t * size + id] = Math.log(0.95); });
    return new Lead(words, letters, tokens.map((token) => token.startsWith('_'))).update({ base: 0, forms: [['قل'], ['لا'], ['يستوي']], position: 0, heardUntil: null }, logProbs, rows.length, rows.length * FRAME_SECONDS).map((word) => word.ordinal);
  };
  assert.deepEqual(shown('_قل', '_ولا', '_يستوي'), [1, 2]);
  assert.deepEqual(shown('_قل', '_ولا'), [], 'not before the next word is heard');
  assert.deepEqual(shown('_قل', '_ما', '_يستوي'), [], 'another word is still another word');
});

test('a held ending that runs into the next word does not hide it when both are heard', () => {
  const said = speak(['_الله', '_لم']);
  const words = make().update({ base: 0, forms: [['الله'], ['لم'], ['يلد']], position: 0, heardUntil: said.end + 1 }, said.logProbs, said.frames, said.end);
  assert.deepEqual(words.map((word) => word.ordinal), [1]);
});

test('audio already credited to an earlier word does not show the same word further on', () => {
  const lead = make();
  // الله was credited as word 2, ending at 1 s; the next الله is word 4.
  assert.deepEqual(look(lead, { position: 3, heardUntil: 1 }, ['_الله'], 0.6), []);
});

test('words scrolled out of the short window stay, and the follower taking over clears them', () => {
  const lead = make();
  look(lead, { position: 0 }, ['_قل', '_هو', '_الله']);
  assert.deepEqual(look(lead, { position: 0 }, ['_الله', '_ا', 'حد'], 3), [1, 2, 3]);
  assert.deepEqual(look(lead, { position: 3 }, ['_ا', 'حد'], 3), []);
  lead.reset();
  assert.equal(lead.front(0), 0);
});

test('one letter starts the next word only right after a word that was clearly heard', () => {
  assert.deepEqual(look(make(), { position: 2 }, ['_الله', '_ا']), [3], 'the first letter of احد, straight after الله');
  assert.deepEqual(look(make(), { position: 2 }, ['_ا']), [], 'one letter on its own shows nothing');
});
