// Conformance recorder hook. Activated via `node --import`; sets the recording
// flag before any module loads, then wraps the public prototype methods of the
// three exported classes so every call appends a JSONL record to
// fixtures/conformance/<suite>.jsonl (suite name from the test file argv).
// Records are written per test-file subprocess and are deterministic.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.__RECORD_CONFORMANCE__ = true;

const testDir = fileURLToPath(new URL('.', import.meta.url));
const pkgDir = join(testDir, '..');
const outDir = join(pkgDir, 'fixtures', 'conformance');
mkdirSync(outDir, { recursive: true });

// node --test runs each file in a subprocess whose argv[1] is the test file.
const suite = basename(process.argv[1] ?? 'interactive').replace(/^test-/, '').replace(/\.mjs$/, '');
const outFile = join(outDir, `${suite}.jsonl`);
writeFileSync(outFile, '');

const ids = new WeakMap();
let nextId = 0;

const alignment = await import('../src/recitation-alignment.ts');
const reference = await import('../src/recitation-reference.ts');
const locator = await import('../src/recitation-locator.ts');
const journal = await import('../src/reader-session.ts');

// Journal midnight splits draw crypto.randomUUID. Pin a deterministic sequence
// per test subprocess so the Dart replay can inject the same ids.
let uuidCounter = 0;
try {
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    configurable: true,
    value: () => `rec-${++uuidCounter}`,
  });
} catch { /* The web default is only relevant outside fixtures. */ }

// createSpotTestBag falls back to Math.random; the draws are recorded as
// arguments, so the replay is deterministic either way, but re-recording must
// be idempotent or every run produces a spurious fixture diff. Seeded LCG.
let randomState = 0x2545f491;
Math.random = () => {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  return randomState / 0x100000000;
};

// Pure-function calls recorded by the apps/web re-export shims land in the
// same per-suite JSONL file as {function:...} records.
globalThis.__recordConformance = (name, args, result) => {
  try { appendFileSync(outFile, JSON.stringify({ function: name, args, result: result ?? null }) + '\n'); }
  catch (e) { console.error('conformance function record failed:', e); }
};

function compress(value) {
  if (value instanceof Set) {
    // Options such as AlignmentOptions.knownWords; the Dart side rebuilds a
    // Set. A whole-Quran vocabulary is always derived from the canonical
    // asset, so store the marker instead of tens of thousands of strings.
    if (value.size > 5000) return { '@knownWordsAsset': 'quran-reference-v1.json', length: value.size };
    return { '@set': [...value] };
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)
      && (value.constructor === Object || value.constructor === undefined)) {
    let touched = false;
    const mapped = {};
    for (const [key, entry] of Object.entries(value)) {
      const compressed = compress(entry);
      if (compressed !== entry) touched = true;
      mapped[key] = compressed;
    }
    if (touched) return mapped;
    return value;
  }
  if (Array.isArray(value) && value.length > 5000 && value.every((v) => typeof v === 'string')) {
    // The whole-Quran word reference — the Dart test loads the same asset.
    return { '@wordsAsset': 'quran-reference-v1.json', length: value.length };
  }
  if (Array.isArray(value) && value.length > 10 && value.every((v) => v && typeof v === 'object' && Number.isInteger(v.id) && typeof v.text === 'string')) {
    if (value.every((v) => 'code' in v && 'charType' in v)) {
      // Page-file word objects; the Dart test reconstructs them by loading
      // the relevant quran-pages-v1/<page>.json files and selecting by id.
      return { '@pageWordIds': value.map((v) => v.id) };
    }
    // A contiguous run of reference words taken from the canonical asset;
    // the Dart test reconstructs it from quran-reference-v1.json + index.
    const contiguous = value.every((v, i) => i === 0 || v.id === value[i - 1].id + 1);
    if (contiguous) {
      return { '@refWords': 'quran-reference-v1.json', startId: value[0].id, count: value.length };
    }
  }
  return value;
}

function record(instance, className, method, args, result) {
  let id = ids.get(instance);
  if (id === undefined) {
    id = nextId++;
    ids.set(instance, id);
    const ctorArgs = (instance.__ctorArgs ?? []).map(compress);
    appendFileSync(outFile, JSON.stringify({ i: id, ctor: className, args: ctorArgs }) + '\n');
  }
  appendFileSync(outFile, JSON.stringify({ i: id, class: className, method, args: args.map(compress), result: compress(result ?? null) }) + '\n');
}

let depth = 0;
function wrap(klass, className, methods) {
  for (const name of methods) {
    const original = klass.prototype[name];
    if (typeof original !== 'function') continue;
    klass.prototype[name] = function (...args) {
      // Internal calls (ctor → addReferenceWords, update → getSnapshot) would
      // appear out of order relative to their outer record — suppress them.
      const topLevel = depth === 0;
      depth += 1;
      try {
        const result = original.apply(this, args);
        if (topLevel) {
          try { record(this, className, name, args, result); } catch (e) { console.error('conformance record failed:', e); }
        }
        return result;
      } finally {
        depth -= 1;
      }
    };
  }
}

wrap(alignment.QuranTranscriptAligner, 'QuranTranscriptAligner', ['update', 'addReferenceWords', 'getSnapshot', 'skipHeldWord']);
wrap(reference.RecitationReferenceWindow, 'RecitationReferenceWindow', ['take']);
wrap(locator.QuranRecitationLocator, 'QuranRecitationLocator', ['accept', 'getSnapshot']);
wrap(journal.ReaderSessionJournal, 'ReaderSessionJournal',
  ['restore', 'getSnapshot', 'prepare', 'begin', 'locateStart', 'recordHints', 'recordFinal', 'recordTashkeel', 'checkpoint']);
