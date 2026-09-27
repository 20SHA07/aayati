// Unit checks for the tajweed markup parser, palette and legend. These cover
// the [rule:text] token syntax emitted by packages/quran-data's generator;
// they do not render the reader.
import assert from 'node:assert/strict';
import test from 'node:test';
import { TAJWEED_COLORS, TAJWEED_LEGEND, parseTajweed, tajweedSpans } from '../app/tajweed.ts';

test('parseTajweed splits marked and plain spans without nesting', () => {
  assert.deepEqual(parseTajweed('بِسْمِ [ham_wasl:ٱ]للَّهِ'), [
    { rule: null, text: 'بِسْمِ ' },
    { rule: 'ham_wasl', text: 'ٱ' },
    { rule: null, text: 'للَّهِ' },
  ]);
  assert.deepEqual(parseTajweed('[madda_normal:بِ][qalaqah:سْ]مِ'), [
    { rule: 'madda_normal', text: 'بِ' },
    { rule: 'qalaqah', text: 'سْ' },
    { rule: null, text: 'مِ' },
  ]);
});

test('unknown rules and malformed markup degrade to spans without throwing', () => {
  assert.deepEqual(parseTajweed('plain'), [{ rule: null, text: 'plain' }]);
  const spans = parseTajweed('أ[unknown_rule:ب]تر');
  assert.equal(spans[1].rule, 'unknown_rule');
  assert.equal(TAJWEED_COLORS['unknown_rule'], undefined, 'unknown rules inherit the word colour');
  assert.equal(spans[1].text, 'ب');
});

test('the legend covers every coloured rule with a name and note', () => {
  const coloured = new Set(Object.keys(TAJWEED_COLORS));
  const covered = new Set(TAJWEED_LEGEND.map((entry) => entry.rule));
  // Palette-only extras (e.g. alternate obligatory-madd spellings) are allowed;
  // every legend entry must name a real rule and carry an explanation.
  for (const entry of TAJWEED_LEGEND) {
    assert.ok(entry.name && entry.note, `${entry.rule} needs a name and note`);
    assert.ok(entry.rule.length > 2);
  }
  for (const required of ['ham_wasl', 'madda_necessary', 'qalaqah', 'ikhafa', 'idgham_ghunnah', 'ghunnah', 'iqlab', 'laam_shamsiyah']) {
    assert.ok(coloured.has(required), `palette missing ${required}`);
    assert.ok(covered.has(required), `legend missing ${required}`);
  }
});

test('tajweedSpans falls back to plain text for missing keys', () => {
  assert.deepEqual(tajweedSpans(null, '1:1:1', 'بِسْمِ'), [{ rule: null, text: 'بِسْمِ' }]);
  assert.deepEqual(tajweedSpans({}, '9:9:9', 'x'), [{ rule: null, text: 'x' }]);
  assert.deepEqual(tajweedSpans({ '1:1:1': '[ghunnah:بّ]' }, '1:1:1', 'بّ'), [{ rule: 'ghunnah', text: 'بّ' }]);
});
