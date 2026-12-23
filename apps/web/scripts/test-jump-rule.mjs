import assert from 'node:assert/strict';
import test from 'node:test';
import { movesByItself } from '../app/jump-rule.ts';

const jump = { hereKey: '14:23:1', heardKey: '59:18:3', words: 5, practicing: false };

test('beginning a verse of another surah moves there', () => {
  assert.equal(movesByItself(jump), true);
  assert.equal(movesByItself({ ...jump, hereKey: '60:1:1', heardKey: '93:1:1', words: 3 }), true);
});

test('anything that may be a mistake, or is not yet clear, asks first', () => {
  assert.equal(movesByItself({ ...jump, heardKey: '14:30:1' }), false);     // skipped ahead in the same surah
  assert.equal(movesByItself({ ...jump, heardKey: '59:18:7' }), false);     // drifted into another verse from its middle
  assert.equal(movesByItself({ ...jump, words: 2 }), false);
  assert.equal(movesByItself({ ...jump, practicing: true }), false);
  assert.equal(movesByItself({ ...jump, hereKey: null }), false);
});
