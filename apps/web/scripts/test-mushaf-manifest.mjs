import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fallbackMushafManifest, mushafFontFamily, mushafFontUrl, mushafPageUrl, parseMushafManifest, resolveMushafScript } from '../app/mushaf-scripts.ts';

const manifest = JSON.parse(readFileSync(new URL('../public/mushaf-manifest.json', import.meta.url), 'utf8'));

test('shipped manifest registers qpc-v1 with its existing asset paths', () => {
  const parsed = parseMushafManifest(manifest);
  assert.equal(parsed.default, 'qpc-v1');
  const script = resolveMushafScript(parsed, 'qpc-v1');
  assert.equal(script.pagesPath, 'quran-pages-v1');
  assert.equal(script.fontsPath, 'quran-fonts/v1');
  assert.equal(script.kind, 'glyph');
  assert.equal(script.pages, 604);
  assert.equal(script.linesPerPage, 15);
  assert.equal(Array.isArray(script.pageEndOrdinals) && script.pageEndOrdinals.length, 604);
});

test('missing or malformed manifest falls back to the bundled script', () => {
  for (const value of [null, {}, { scripts: [] }, { scripts: [{ id: 1 }] }, 'x']) {
    const parsed = parseMushafManifest(value);
    assert.equal(parsed.scripts.length, 1);
    assert.equal(parsed.scripts[0].id, 'qpc-v1');
  }
  assert.equal(resolveMushafScript(fallbackMushafManifest).id, 'qpc-v1');
  assert.equal(resolveMushafScript(fallbackMushafManifest, 'missing').id, 'qpc-v1');
});

test('urls and families derive from the script entry', () => {
  const parsed = parseMushafManifest(manifest);
  const v1 = resolveMushafScript(parsed);
  assert.equal(mushafPageUrl(v1, 597), '/quran-pages-v1/597.json');
  assert.equal(mushafFontUrl(v1, 597), '/quran-fonts/v1/p597.woff2');
  assert.equal(mushafFontFamily(v1, 597), 'qcf-p597');
  const text = { ...v1, id: 'indopak', kind: 'text', fontFamily: 'dk-indopak', fontFile: 'indopak.woff2', pagesPath: 'quran-pages-indopak' };
  assert.equal(mushafFontUrl(text, 12), '/quran-fonts/v1/indopak.woff2');
  assert.equal(mushafFontFamily(text, 12), 'dk-indopak');
});
