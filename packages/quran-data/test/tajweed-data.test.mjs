// Verify the generated tajweed markup: every recitable word has markup, rule
// names are the known quran.com classes (report anything else), and spot
// checks match the canonical words.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tajweed = JSON.parse(await readFile(join(root, 'assets', 'tajweed-v1.json'), 'utf8'));
const reference = JSON.parse(await readFile(join(root, 'assets', 'quran-reference-v1.json'), 'utf8'));

// quran.com's documented classes plus `custom-alef-maksora` (their extension
// for the superscript alef mark inside madda spans).
const KNOWN_RULES = new Set(['ham_wasl', 'slnt', 'laam_shamsiyah', 'madda_normal', 'madda_permissible', 'madda_necessary', 'madda_obligatory', 'qalaqah', 'ikhafa', 'ikhafa_shafawi', 'iqlab', 'idgham_ghunnah', 'idgham_wo_ghunnah', 'idgham_shafawi', 'idgham_mutajanisayn', 'idgham_mutaqaribayn', 'ghunnah', 'izhar', 'izhar_shafawi', 'tafkheem', 'madda_obligatory_monfasel', 'madda_obligatory_mottasel', 'custom-alef-maksora']);

test('tajweed covers all 77429 recitable words and uses only known rules', () => {
  assert.equal(Object.keys(tajweed.words).length, 77429);
  const unknown = tajweed.rules.filter((rule) => !KNOWN_RULES.has(rule));
  assert.deepEqual(unknown, [], `unknown tajweed rules: ${unknown.join(', ')}`);
  for (const [key, marked] of Object.entries(tajweed.words)) {
    assert.doesNotMatch(marked, /\[[^\]]*\[/, `${key} contains nested markup`);
    assert.doesNotMatch(marked, /<\/?rule/, `${key} still contains raw HTML`);
  }
});

test('markup text (rules stripped) matches the canonical word skeleton', () => {
  // API tajweed text can order combining marks differently than our canonical
  // text (e.g. maddah vs sukun order); alignment is by position, so compare
  // letter skeletons rather than exact bytes.
  const strip = (marked) => marked.replace(/\[([a-z_0-9-]+):([^\]]*)\]/g, '$2');
  const skeleton = (value) => value?.replace(/[ً-٩ٰۖ-ۭـ]/g, '');
  const words = reference.words;
  const check = (ordinal, key) => assert.equal(skeleton(strip(tajweed.words[key])), skeleton(words[ordinal]), key);
  check(0, '1:1:1');   // بِسۡمِ
  check(1, '1:1:2');   // ٱللَّهِ — ham_wasl
  check(77428, '114:6:3'); // last word
  assert.equal(skeleton(strip(tajweed.words['1:1:4'])), skeleton('ٱلرَّحِيمِ'));
  assert.equal(skeleton(strip(tajweed.words['112:1:4'])), skeleton('أَحَدٌ'));
});

test('spot checks: 1:1:2 carries ham_wasl and 112:1:4 carries qalaqah', () => {
  assert.match(tajweed.words['1:1:2'], /\[ham_wasl:ٱ\]/);
  assert.match(tajweed.words['112:1:4'], /\[qalaqah:د\]/);
});
