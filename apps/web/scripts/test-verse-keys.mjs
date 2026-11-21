import assert from 'node:assert/strict';
import test from 'node:test';
import { jumpNote, wordKeyAt } from '../app/verse-keys.ts';

test('word numbers map to chapter:verse:word across verse and chapter boundaries', () => {
  assert.equal(wordKeyAt(0), '1:1:1');
  assert.equal(wordKeyAt(3), '1:1:4');
  assert.equal(wordKeyAt(4), '1:2:1');
  assert.equal(wordKeyAt(28), '1:7:9');
  assert.equal(wordKeyAt(29), '2:1:1');
  assert.equal(wordKeyAt(77429), null, 'one past the last word');
  assert.equal(wordKeyAt(77428), '114:6:3');
  assert.equal(wordKeyAt(-1), null);
});

test('the jump note names the skipped span, in one verse or across several', () => {
  assert.match(jumpNote(1, 3), /2 words \(1:1\)/);
  assert.match(jumpNote(0, 1), /1 word \(1:1\)/);
  assert.match(jumpNote(3, 20), /17 words \(1:1 to 1:7\)/);
  assert.equal(jumpNote(5, 5), null);
  assert.equal(jumpNote(9, 4), null);
});
