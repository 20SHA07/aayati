// Dev-only "second reader" triage: aligns offline sherpa-onnx transcripts from a
// benchmark-recitation-worker report against an OpenAI transcription to find
// where our model systematically misses. Never ships in the app; no new deps.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeArabic, orthographicForms } from '../../../packages/recitation-core/src/recitation-alignment.ts';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(scriptDir, '..');
const args = process.argv.slice(2);
function option(name, fallback) { const index = args.indexOf(name); return index < 0 ? fallback : args[index + 1]; }

const reportPath = option('--report', null);
const expectedRange = option('--expected', null);
const model = option('--model', 'gpt-4o-transcribe');
const language = option('--language', 'ar');
const offline = args.includes('--offline');
const selfTest = args.includes('--self-test');
const defaultOutput = () => path.resolve(`research/voice-improvement/triage/${reportPath ? path.basename(reportPath, path.extname(reportPath)) : 'report'}.triage.json`);
const outputPath = path.resolve(option('--output', defaultOutput()));
const cachePath = path.resolve(option('--cache', 'research/voice-improvement/triage/transcript-cache.json'));

export function tokens(text) {
  return text.normalize('NFKC').split(/[^\u0621-\u063a\u0640-\u065f\u0670-\u06d3\u06d6-\u06ed\u06fa-\u06fc]+/u).map(normalizeArabic).filter(Boolean);

}

// Levenshtein with backtrace. A hyp token matches expected word i iff it is one
// of the accepted orthographic forms. Tie-break prefers match > sub > del/ins.
export function alignWords(expected, hypTokens) {
  const forms = expected.map(word => orthographicForms(word.text));
  const dp = Array.from({ length: expected.length + 1 }, (_, i) => { const row = new Array(hypTokens.length + 1).fill(0); row[0] = i; return row; });
  for (let j = 0; j <= hypTokens.length; j++) dp[0][j] = j;
  const match = (i, j) => forms[i - 1].has(hypTokens[j - 1]);
  for (let i = 1; i <= expected.length; i++) for (let j = 1; j <= hypTokens.length; j++) {
    dp[i][j] = Math.min(dp[i - 1][j - 1] + (match(i, j) ? 0 : 1), dp[i - 1][j] + 1, dp[i][j - 1] + 1);
  }
  const ops = [];
  const inserted = [];
  let i = expected.length; let j = hypTokens.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && match(i, j) && dp[i][j] === dp[i - 1][j - 1]) { ops.unshift({ kind: 'match', index: i - 1, heard: hypTokens[j - 1] }); i--; j--; }
    else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) { ops.unshift({ kind: 'sub', index: i - 1, heard: hypTokens[j - 1] }); i--; j--; }
    else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) { ops.unshift({ kind: 'del', index: i - 1, heard: null }); i--; }
    else { inserted.unshift(hypTokens[j - 1]); j--; }
  }
  return { ops, inserted };
}

const BUCKETS = ['agree-correct', 'model-miss', 'ref-miss', 'both-miss-same', 'both-miss'];

export function classify(expected, oursText, refText) {
  const ours = alignWords(expected, tokens(oursText));
  const ref = alignWords(expected, tokens(refText));
  const words = expected.map((word, index) => {
    const oursOp = ours.ops[index]; const refOp = ref.ops[index];
    let bucket;
    if (oursOp.kind === 'match' && refOp.kind === 'match') bucket = 'agree-correct';
    else if (oursOp.kind !== 'match' && refOp.kind === 'match') bucket = 'model-miss';
    else if (oursOp.kind === 'match' && refOp.kind !== 'match') bucket = 'ref-miss';
    else if (oursOp.heard !== null && oursOp.heard === refOp.heard) bucket = 'both-miss-same';
    else bucket = 'both-miss';
    return { key: word.key, text: word.text, ours: { kind: oursOp.kind, heard: oursOp.heard }, ref: { kind: refOp.kind, heard: refOp.heard }, bucket };
  });
  const counts = Object.fromEntries(BUCKETS.map(bucket => [bucket, 0]));
  for (const word of words) counts[word.bucket]++;
  return { words, counts, oursInserted: ours.inserted, refInserted: ref.inserted };
}

function runSelfTest() {
  const expected = [{ key: '1:1:1', text: 'بسم' }, { key: '1:1:2', text: 'الله' }, { key: '1:1:3', text: 'الرحمن' }, { key: '1:1:4', text: 'الرحيم' }];
  const full = 'بسم الله الرحمن الرحيم';
  let result = classify(expected, full, full);
  assert.deepEqual(result.counts, { 'agree-correct': 4, 'model-miss': 0, 'ref-miss': 0, 'both-miss-same': 0, 'both-miss': 0 });
  assert.deepEqual(result.oursInserted, []); assert.deepEqual(result.refInserted, []);
  result = classify(expected, 'بسم الله الرحيم', full);
  assert.equal(result.words[2].bucket, 'model-miss'); assert.equal(result.words[2].ours.kind, 'del');
  result = classify(expected, full, 'بسم الله الرحمان الرحيم');
  assert.equal(result.words[2].bucket, 'ref-miss'); assert.equal(result.words[2].ref.kind, 'sub'); assert.equal(result.words[2].ref.heard, 'الرحمان');
  result = classify(expected, 'بسم الله الرحمان الرحيم', 'بسم الله الرحمان الرحيم');
  assert.equal(result.words[2].bucket, 'both-miss-same');
  result = classify(expected, 'بسم الله الرحيم', 'بسم الله الرحمان الرحيم');
  assert.equal(result.words[2].bucket, 'both-miss');
  result = classify(expected, `${full} إضافي`, full);
  assert.deepEqual(result.oursInserted, ['اضافي']); assert.equal(result.counts['agree-correct'], 4);
  console.log('Triage self-test: alignment, classification buckets, and insertion accounting pass.');
}

function canonicalWords() {
  const canonical = [];
  for (let page = 1; page <= 604; page++) {
    const data = JSON.parse(fs.readFileSync(path.join(app, `public/quran-pages-v1/${page}.json`), 'utf8'));
    canonical.push(...data.words.filter(word => word.charType === 'word').map(word => ({ key: `${word.chapterId}:${word.verseId}:${word.position}`, text: word.text, chapterId: word.chapterId, verseId: word.verseId })));
  }
  return canonical;
}

async function transcribe(apiKey, wavBytes, name) {
  const backoffs = [2000, 5000, 10000];
  for (let attempt = 0; ; attempt++) {
    const form = new FormData();
    form.append('file', new Blob([wavBytes], { type: 'audio/wav' }), `${name}.wav`);
    form.append('model', model);
    form.append('language', language);
    form.append('response_format', 'json');
    const response = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form });
    if (response.ok) return (await response.json()).text;
    const body = await response.text();
    if ((response.status === 429 || response.status >= 500) && attempt < backoffs.length) {
      console.error(`  ${name}: HTTP ${response.status}, retrying in ${backoffs[attempt] / 1000}s`);
      await new Promise(resolve => setTimeout(resolve, backoffs[attempt]));
      continue;
    }
    throw new Error(`Transcription failed for ${name}: HTTP ${response.status} ${body}`);
  }
}

async function main() {
  assert.ok(reportPath, '--report <path> is required unless --self-test');
  const report = JSON.parse(fs.readFileSync(path.resolve(reportPath), 'utf8'));
  const wavScenarios = report.scenarios.filter(scenario => scenario.source?.path);
  if (!wavScenarios.every(scenario => scenario.source.chapterId && Array.isArray(scenario.source.verseIds))) {
    assert.ok(expectedRange, 'Report lacks source.chapterId/source.verseIds; pass --expected <chapter>:<first>-<last>');
    assert.equal(wavScenarios.length, 1, '--expected is only valid when the report has exactly one WAV scenario');
    assert.ok(/^\d+:\d+-\d+$/.test(expectedRange), '--expected must look like 2:1-5');
  }
  const apiKey = process.env.OPENAI_API_KEY;
  if (!offline && !apiKey) { console.error('OPENAI_API_KEY is not set. Try: node --env-file=.env --experimental-strip-types apps/web/scripts/triage-recitation-transcripts.mjs ...'); process.exit(1); }
  const canonical = canonicalWords();
  const basmala = canonical.filter(word => word.chapterId === 1 && word.verseId === 1);
  const expectedFor = scenario => {
    const source = scenario.source;
    let expected;
    if (source.chapterId && Array.isArray(source.verseIds)) {
      expected = canonical.filter(word => word.chapterId === source.chapterId && source.verseIds.includes(word.verseId));
      if (source.expectedPrefix === 'basmala') expected = [...basmala, ...expected];
    } else {
      const [, chapterId, firstVerse, lastVerse] = /^(\d+):(\d+)-(\d+)$/.exec(expectedRange).map(Number);
      expected = canonical.filter(word => word.chapterId === chapterId && word.verseId >= firstVerse && word.verseId <= lastVerse);
    }
    if (Number.isInteger(source.repeat) && source.repeat > 1) expected = Array.from({ length: source.repeat }, () => expected).flat();
    assert.ok(expected.length, `Scenario ${scenario.name} has no canonical expected words`);
    return expected;
  };
  const cache = fs.existsSync(cachePath) ? JSON.parse(fs.readFileSync(cachePath, 'utf8')) : {};
  let cacheDirty = false;
  const writeCache = () => { if (!cacheDirty) return; fs.mkdirSync(path.dirname(cachePath), { recursive: true }); fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2)); cacheDirty = false; };
  const scenarios = [];
  let skipped = 0;
  for (const scenario of report.scenarios) {
    if (!scenario.source?.path) { console.log(`Skipping ${scenario.name}: no source.path (built-in synthetic scenario)`); skipped++; continue; }
    const wavPath = scenario.source.path;
    const wavBytes = fs.readFileSync(wavPath);
    const wavSha256 = createHash('sha256').update(wavBytes).digest('hex');
    const cacheKey = `${wavSha256}:${model}:${language}`;
    let referenceText = cache[cacheKey]?.text ?? null;
    let cached = referenceText !== null;
    if (referenceText === null && !offline) {
      referenceText = await transcribe(apiKey, wavBytes, scenario.name);
      cache[cacheKey] = { text: referenceText, createdAt: new Date().toISOString() };
      cacheDirty = true; writeCache();
    }
    const expected = expectedFor(scenario);
    const classification = referenceText === null ? null : classify(expected, scenario.finalText, referenceText);
    if (referenceText === null) skipped++;
    const counts = classification?.counts ?? Object.fromEntries(BUCKETS.map(bucket => [bucket, 0]));
    console.log(JSON.stringify({ name: scenario.name, counts }));
    scenarios.push({
      name: scenario.name, wavPath, wavSha256, oursText: scenario.finalText, referenceText, cached,
      counts, oursInserted: classification?.oursInserted ?? [], refInserted: classification?.refInserted ?? [],
      modelMisses: (classification?.words ?? []).filter(word => word.bucket === 'model-miss').map(word => ({ key: word.key, text: word.text, oursHeard: word.ours.heard, refHeard: word.ref.heard })),
      words: classification?.words ?? [],
    });
  }
  writeCache();
  const totals = Object.fromEntries(BUCKETS.map(bucket => [bucket, scenarios.reduce((sum, scenario) => sum + scenario.counts[bucket], 0)]));
  const output = {
    createdAt: new Date().toISOString(), reportPath: path.resolve(reportPath), reportLabel: report.label ?? null, model, language,
    method: 'OpenAI transcription as a second reader aligned word-by-word against canonical expected words; no canonical prompt sent; GPT transcription is a second reader with a known bias toward canonical Quran text, not ground truth.',
    totals: { ...totals, scenarios: scenarios.length, skipped },
    scenarios,
  };
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(output, null, 2));
  const misses = scenarios.flatMap(scenario => scenario.modelMisses.map(word => ({ scenario: scenario.name, ...word })));
  if (misses.length) {
    const headers = ['scenario', 'key', 'expected', 'ours heard', 'gpt heard'];
    const rows = misses.map(word => [word.scenario, word.key, word.text, word.oursHeard ?? '-', word.refHeard ?? '-']);
    const widths = headers.map((header, column) => Math.max(header.length, ...rows.map(row => String(row[column]).length)));
    console.log(headers.map((header, column) => header.padEnd(widths[column])).join(' | '));
    for (const row of rows) console.log(row.map((cell, column) => String(cell).padEnd(widths[column])).join(' | '));
  }
  console.log(`Saved ${outputPath}`);
}

if (selfTest) runSelfTest();
else main().catch(error => { console.error(error.message); process.exit(1); });
