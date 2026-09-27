// Regenerates lib/quran_word_index.dart from the canonical TS source:
//   node scripts/generate-word-index.mjs          (run from this directory)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const { VERSE_WORD_COUNTS, PAGE_END_ORDINALS } = await import('../../src/quran-word-index.js');

const dart = `// GENERATED from packages/recitation-core/src/quran-word-index.js.
// Do not edit by hand. Regenerate: node scripts/generate-word-index.mjs
// Positions exclude verse markers. Page boundaries are one-based word ordinals.
const List<List<int>> verseWordCounts = ${JSON.stringify(VERSE_WORD_COUNTS)};

const List<int> pageEndOrdinals = ${JSON.stringify(PAGE_END_ORDINALS)};
`;

writeFileSync(join(dir, '..', 'lib', 'quran_word_index.dart'), dart);
console.log('wrote lib/quran_word_index.dart:',
  VERSE_WORD_COUNTS.length, 'chapters,', PAGE_END_ORDINALS.length, 'page boundaries');
