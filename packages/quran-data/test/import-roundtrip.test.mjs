// Roundtrip proof for import-qul-mushaf.mjs: export the shipped qpc-v1 data
// into the QUL-compatible shapes, re-import as a scratch script, and assert the
// generated page JSON is identical to the originals. Everything the test
// creates (export dir, quran-pages-qpc-v1-roundtrip/, the manifest entry) is
// removed again in `finally`.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'assets');
const scratchId = 'qpc-v1-roundtrip';
const scratchPages = join(assets, `quran-pages-${scratchId}`);
const manifestFile = join(assets, 'mushaf-manifest.json');

test('qpc-v1 survives a QUL-shape export/import roundtrip', async () => {
  const out = await mkdtemp(join(tmpdir(), 'qul-shape-'));
  const manifestBefore = await readFile(manifestFile, 'utf8');
  try {
    await run(process.execPath, [join(root, 'scripts/export-qul-shape.mjs'), '--script', 'qpc-v1', '--out', out]);
    await run(process.execPath, [
      join(root, 'scripts/import-qul-mushaf.mjs'),
      '--script', scratchId, '--kind', 'glyph',
      '--layout', join(out, 'layout.json'), '--words', join(out, 'words.json'),
      '--fonts-path', 'quran-fonts/v1', '--font-family-prefix', 'qcf-p',
      '--name', 'roundtrip', '--edition', '1405H',
    ]);

    const pages = await readdir(join(assets, 'quran-pages-v1'));
    const pageFiles = pages.filter((name) => /^\d+\.json$/.test(name));
    assert.equal(pageFiles.length, 604);
    for (const file of pageFiles) {
      const original = JSON.parse(await readFile(join(assets, 'quran-pages-v1', file), 'utf8'));
      const imported = JSON.parse(await readFile(join(scratchPages, file), 'utf8'));
      // Centring lives in reader code for qpc-v1; the importer stores the
      // layout's is_centered flags on the page, so it is compared separately.
      const wordLines = new Set(original.words.map((word) => word.lineNumber));
      const centeredTable = { 255: [2], 528: [9], 534: [6], 545: [6], 586: [1], 593: [2], 594: [5], 600: [10], 602: [5, 15], 603: [10, 15], 604: [4, 9, 14, 15] };
      assert.deepEqual(imported.centeredLines ?? [], original.pageNumber <= 2
        ? [...wordLines].sort((a, b) => a - b)
        : (centeredTable[original.pageNumber] ?? []).filter((line) => wordLines.has(line)));
      delete imported.centeredLines;
      assert.deepEqual(imported, original, `page ${file} changed across the roundtrip`);
    }
  } finally {
    await rm(scratchPages, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true });
    await writeFile(manifestFile, manifestBefore);
  }
});
