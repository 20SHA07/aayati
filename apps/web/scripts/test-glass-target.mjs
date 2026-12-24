import assert from 'node:assert/strict';
import test from 'node:test';
import { glassTarget, SETTLE_MS, staysAhead } from '../app/glass-target.ts';

// a = current, h = hidden, d = letters appearing, w = held for a mistake
const page = (...marks) => marks.map((mark) => ({ active: mark.includes('a'), hidden: mark.includes('h'), drawing: mark.includes('d'), waiting: mark.includes('w') }));

test('the glass sits on the current word while the page is shown', () => assert.equal(glassTarget(page('', '', 'a', '')), 2));
test('on a hidden page it stays on the last word shown, not the one to come', () => {
  assert.equal(glassTarget(page('', '', 'ha', 'h')), 1);
  assert.equal(glassTarget(page('', 'd', 'ha', 'h')), 1);
  assert.equal(glassTarget(page('', '', 'hd', 'ha')), 2);
});
test('before anything is recited it marks the starting word', () => assert.equal(glassTarget(page('h', 'h', 'h', 'h', 'ha', 'h')), 4));
test('it does not reach back to a word shown long ago, or to letters left far away', () => {
  assert.equal(glassTarget(page('', 'h', 'h', 'h', 'h', 'ha')), 5);
  assert.equal(glassTarget(page('hd', 'h', 'h', 'h', 'h', '', 'ha')), 5);
});
test('words appearing ahead of the confirmed place carry the glass, which does not hop back between them', () => {
  assert.equal(glassTarget(page('', 'a', '', '', '', '', 'd', 'h')), 6);
  const words = page('', 'a', '', '', '', '', '', 'h');
  assert.equal(staysAhead(words, 6, 1, 300), true);
  assert.equal(staysAhead(words, 6, 1, SETTLE_MS), false); // the reciter really went back
  assert.equal(staysAhead(page('', 'w', '', ''), 3, 1, 300), false); // a mistake is shown at once
  assert.equal(staysAhead(words, 1, 6, 300), false);
});
test('a word held for a mistake comes first, and an empty page has none', () => {
  assert.equal(glassTarget(page('', 'w', 'd', 'ha')), 1);
  assert.equal(glassTarget(page('', '')), -1);
  assert.equal(glassTarget([]), -1);
});
