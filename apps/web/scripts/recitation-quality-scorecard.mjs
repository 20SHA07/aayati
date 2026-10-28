// Offline measurement only. Reuses production alignment/session logic without
// modifying it, executing recordings, or inferring acoustic labels from ASR.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { QuranTranscriptAligner, normalizeArabic, orthographicForms } from '../../../packages/recitation-core/src/recitation-alignment.ts';
import { RecitationReferenceWindow, referenceOrdinal } from '../../../packages/recitation-core/src/recitation-reference.ts';
import { ReaderSessionJournal } from '../../../packages/recitation-core/src/reader-session.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const round = value => Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null;
const ratio = (numerator, denominator) => denominator ? round(numerator / denominator) : null;
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const referenceKnowledge = new WeakMap();

export function distribution(values) {
  const sorted = values.filter(finite).sort((a, b) => a - b);
  const percentile = p => sorted.length ? round(sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]) : null;
  return { samples: sorted.length, p50: percentile(.5), p95: percentile(.95), max: sorted.length ? round(sorted.at(-1)) : null };
}

/** Conventional word Levenshtein counts against the spoken occurrence sequence.
 * Never use the selected passage as ASR truth for skip/repeat/unrelated cases. */
export function transcriptScore(expectedText, heardText) {
  const expected = expectedText.map(text => orthographicForms(text));
  const heard = heardText.normalize('NFKC').split(/[^\u0621-\u063a\u0640-\u065f\u0670-\u06d3\u06d6-\u06ed\u06fa-\u06fc]+/u).map(normalizeArabic).filter(Boolean);
  const matrix = Array.from({ length: expected.length + 1 }, () => new Uint32Array(heard.length + 1));
  for (let i = 0; i <= expected.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= heard.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= expected.length; i++) for (let j = 1; j <= heard.length; j++) {
    matrix[i][j] = Math.min(matrix[i - 1][j - 1] + Number(!expected[i - 1].has(heard[j - 1])), matrix[i - 1][j] + 1, matrix[i][j - 1] + 1);
  }
  let i = expected.length, j = heard.length, substitutions = 0, deletions = 0, insertions = 0, matches = 0;
  while (i || j) {
    const match = i > 0 && j > 0 && expected[i - 1].has(heard[j - 1]);
    if (i && j && matrix[i][j] === matrix[i - 1][j - 1] + Number(!match)) { if (match) matches++; else substitutions++; i--; j--; }
    else if (i && matrix[i][j] === matrix[i - 1][j] + 1) { deletions++; i--; }
    else { insertions++; j--; }
  }
  return { expectedOccurrences: expected.length, predictedOccurrences: heard.length, matches, substitutions, deletions, insertions, wordErrorRate: ratio(substitutions + deletions + insertions, expected.length) };
}

function labelsFor(fixture, annotation, text) {
  if (!annotation || !['constructed-control', 'human-verified', 'provisional'].includes(annotation.truth)) throw new Error(`Explicit truth annotation required for ${fixture.id}`);
  if (!Array.isArray(fixture.expectedWordKeys) || !fixture.expectedWordKeys.length || !Array.isArray(fixture.spokenWordKeys)) throw new Error(`Explicit expected/spoken word keys required for ${fixture.id}`);
  for (const key of [...fixture.expectedWordKeys, ...fixture.spokenWordKeys, ...(annotation.spokenWordSequence ?? []), ...(annotation.omittedWordKeys ?? [])]) referenceOrdinal(key);
  const target = new Set(fixture.expectedWordKeys);
  if (fixture.spokenWordKeys.some(key => !target.has(key))) throw new Error(`Spoken credit keys must be within target: ${fixture.id}`);
  const spoken = new Set(fixture.spokenWordKeys);
  const omitted = annotation.omittedWordKeys ?? [];
  if (omitted.some(key => !target.has(key) || spoken.has(key))) throw new Error(`Invalid omission labels: ${fixture.id}`);
  const sequence = annotation.spokenWordSequence;
  if (sequence && sequence.some(key => !text[referenceOrdinal(key)])) throw new Error(`Missing spoken reference text: ${fixture.id}`);
  if (annotation.recovery && (!finite(annotation.recovery.afterAudioSeconds) || !Array.isArray(annotation.recovery.targetWordKeys) || !annotation.recovery.targetWordKeys.length || annotation.recovery.targetWordKeys.some(key => !target.has(key)))) throw new Error(`Invalid repeat recovery labels: ${fixture.id}`);
  for (const [key, value] of Object.entries(annotation.wordEndSeconds ?? {})) {
    if (!spoken.has(key) || !finite(value)) throw new Error(`Invalid acoustic word boundary: ${fixture.id}`);
  }
  return { annotation, target, spoken, omitted, sequence };
}

function replayScenario(run, fixture, annotation, text, knownWords, clockKind = 'simulated-worker') {
  const labels = labelsFor(fixture, annotation, text);
  const reference = new RecitationReferenceWindow(text, fixture.expectedWordKeys[0]);
  const aligner = new QuranTranscriptAligner([], { continuePastIssues: true, knownWords });
  const journal = new ReaderSessionJournal(() => 'scorecard-segment');
  const clock = ms => ({ monotonicMs: ms, iso: new Date(Date.UTC(2026, 0, 1) + ms).toISOString() });
  journal.begin({ sessionId: fixture.id, segmentId: 'scorecard-segment', kind: 'recitation', wordKey: fixture.expectedWordKeys[0], memorization: true, resume: false }, clock(0));
  const firstVisible = new Map(), everFlagged = new Set(), issueKinds = new Map(), delays = [], resultEvents = [];
  let firstCreditMs = null, firstTextMs = null, firstFinalMs = null, recovery = null, lastClock = 0;
  let sawCredit = false, sawText = false, sawFinal = false;
  const completedUtterances = new Set();
  for (const [index, result] of run.results.entries()) {
    if (typeof result.text !== 'string' || typeof result.isFinal !== 'boolean' || result.utteranceId === undefined || result.utteranceId === null) throw new Error(`Invalid transcript event ${index}: ${fixture.id}`);
    const available = clockKind === 'paced-worker' ? result.receivedMs : result.simulatedAvailableMs;
    const at = finite(available) ? available : null;
    if (at !== null && at < lastClock) throw new Error(`Non-monotonic result timestamps: ${fixture.id}`);
    lastClock = at ?? lastClock;
    const utteranceId = String(result.utteranceId);
    if (completedUtterances.has(utteranceId)) throw new Error(`Event after completed utterance ${utteranceId}: ${fixture.id}`);
    if (result.isFinal) completedUtterances.add(utteranceId);
    aligner.addReferenceWords(reference.take(aligner.getSnapshot().nextWordKey));
    const snapshot = aligner.update({ utteranceId, text: result.text, isFinal: result.isFinal });
    if (result.text.trim() && !sawText) { firstTextMs = at; sawText = true; }
    if (result.isFinal && result.text.trim() && !sawFinal) { firstFinalMs = at; sawFinal = true; }
    if (snapshot.confirmedWordKeys.length && !sawCredit) { firstCreditMs = at; sawCredit = true; }
    if (at !== null) {
      for (const key of [...snapshot.tentativeWordKeys, ...snapshot.confirmedWordKeys]) if (!firstVisible.has(key)) firstVisible.set(key, at);
      if (finite(result.audioSeconds) && at >= result.audioSeconds * 1000) delays.push(at - result.audioSeconds * 1000);
    }
    if (result.isFinal) {
      const saved = journal.recordFinal(snapshot, clock(lastClock));
      for (const flag of saved.reviewWords) { everFlagged.add(flag.key); if (flag.issueKind) issueKinds.set(flag.key, flag.issueKind); }
      if (!recovery && annotation.recovery && finite(result.audioSeconds) && result.audioSeconds >= annotation.recovery.afterAudioSeconds && snapshot.matchedWordKeys.some(key => annotation.recovery.targetWordKeys.includes(key))) {
        recovery = { resultIndex: index, audioFedSeconds: result.audioSeconds, availableMs: at, fromRepeatEndMs: at === null ? null : round(at - annotation.recovery.afterAudioSeconds * 1000) };
      }
    }
    resultEvents.push({ utteranceId, isFinal: result.isFinal, audioFedSeconds: result.audioSeconds ?? null, availableMs: at, matchedWordKeys: snapshot.matchedWordKeys, tentativeWordKeys: snapshot.tentativeWordKeys, issueWordKeys: snapshot.issues.map(issue => issue.wordKey) });
  }
  const saved = journal.getSnapshot();
  const confirmed = new Set(saved.confirmedWordKeys);
  const unresolved = saved.reviewWords.filter(word => !word.resolvedAt && !word.dismissedAt);
  const falseCredit = [...confirmed].filter(key => !labels.spoken.has(key));
  const missed = [...labels.spoken].filter(key => !confirmed.has(key));
  const falseFlagsEver = [...everFlagged].filter(key => labels.spoken.has(key));
  const falseFlagsUnresolved = unresolved.filter(word => labels.spoken.has(word.key)).map(word => word.key);
  const detectedOmissions = labels.omitted.filter(key => everFlagged.has(key) && issueKinds.get(key) === 'skipped');
  const missedOmissions = labels.omitted.filter(key => !detectedOmissions.includes(key));
  const recoveryMeasurable = annotation.recovery ? run.results.some(result => finite(result.audioSeconds)) : null;
  const wordDelays = [], missedTimedWordKeys = [];
  for (const [key, end] of Object.entries(annotation.wordEndSeconds ?? {})) {
    const visible = firstVisible.get(key);
    if (visible === undefined || visible < end * 1000) missedTimedWordKeys.push(key);
    else wordDelays.push(visible - end * 1000);
  }
  const verified = annotation.truth !== 'provisional';
  const failures = [];
  if (verified) {
    if (falseCredit.length) failures.push('credit-for-unspoken-words');
    if (missed.length) failures.push('missed-spoken-words');
    if (falseFlagsEver.length) failures.push('false-review-flags');
    if (missedOmissions.length) failures.push('missed-labeled-omissions');
    if (annotation.recovery && recoveryMeasurable && !recovery) failures.push('no-forward-recovery-after-repeat');
  }
  if (run.errors?.length) failures.push('worker-errors');
  const audioMs = fixture.durationSeconds * 1000;
  return {
    name: fixture.id, clockKind, truth: annotation.truth, labelNote: annotation.note,
    status: verified ? failures.length ? 'fail' : 'pass' : failures.length ? 'error' : 'provisional', failures,
    audioSha256: fixture.sha256 ?? run.source?.sha256 ?? null,
    counts: { targetWords: labels.target.size, spokenUniqueWords: labels.spoken.size, confirmedUniqueWords: confirmed.size, correctlyConfirmedUniqueWords: [...confirmed].filter(key => labels.spoken.has(key)).length, falseCredit: falseCredit.length, missedSpoken: missed.length, falseFlaggedUniqueWordsEver: falseFlagsEver.length, falseFlaggedUniqueWordsUnresolved: falseFlagsUnresolved.length, labeledOmissions: labels.omitted.length, detectedOmissions: detectedOmissions.length },
    wordKeys: { falseCredit, missedSpoken: missed, falseFlagsEver, falseFlagsUnresolved, detectedOmissions, missedOmissions, unresolved: unresolved.map(word => ({ key: word.key, reason: word.reason, issueKind: word.issueKind ?? null })) },
    transcript: labels.sequence ? transcriptScore(labels.sequence.map(key => text[referenceOrdinal(key)]), run.results.filter(result => result.isFinal).map(result => result.text).join(' ')) : null,
    timing: { clockKind, firstTextAvailableMs: firstTextMs, firstFinalAvailableMs: firstFinalMs, firstCreditAvailableMs: firstCreditMs, resultDelayFromLatestFedAudioMs: distribution(delays), wordEndToAlignmentAvailableMs: Object.keys(annotation.wordEndSeconds ?? {}).length ? { ...distribution(wordDelays), missingOrEarlyWordKeys: missedTimedWordKeys } : null, processingWallMs: run.processingWallMs ?? null, computeToAudioRatio: finite(audioMs) && audioMs > 0 && finite(run.processingWallMs) ? round(run.processingWallMs / audioMs) : null, maxVirtualChunkDelayMs: run.maxSimulatedBacklogMs ?? null, pacedMaxQueuedSeconds: run.maxQueuedSeconds ?? null, pacedMaxAcknowledgementMs: run.maxAcknowledgementMs ?? null },
    recoveryAfterRepeat: annotation.recovery ? recovery : null, recoveryMeasurable,
    finalReviewWords: unresolved, resultEvents,
  };
}

export function buildScorecard(report, manifest, annotations, text, paced = []) {
  if (!Array.isArray(report.scenarios) || !report.scenarios.length || !Array.isArray(manifest.fixtures)) throw new Error('Report/fixtures are empty or malformed');
  const byId = new Map(manifest.fixtures.map(fixture => [fixture.id, fixture]));
  if (byId.size !== manifest.fixtures.length || new Set(report.scenarios.map(run => run.name)).size !== report.scenarios.length) throw new Error('Duplicate fixture or scenario IDs');
  let knownWords = referenceKnowledge.get(text);
  if (!knownWords) { knownWords = new Set(text.flatMap(word => [...orthographicForms(word)])); referenceKnowledge.set(text, knownWords); }
  const score = (run, clockKind) => {
    const fixture = byId.get(run.name);
    if (!fixture) throw new Error(`Unknown fixture ${run.name}`);
    return replayScenario(run, fixture, annotations.fixtures?.[fixture.id], text, knownWords, clockKind);
  };
  const scenarios = report.scenarios.map(run => score(run, 'simulated-worker'));
  const missingFixtures = manifest.fixtures.filter(fixture => !report.scenarios.some(run => run.name === fixture.id)).map(fixture => fixture.id);
  const trusted = scenarios.filter(run => run.truth !== 'provisional');
  const pacedScenarios = paced.map(run => score(run, 'paced-worker'));
  const trustedPaced = pacedScenarios.filter(run => run.truth !== 'provisional');
  const sum = field => trusted.reduce((total, run) => total + run.counts[field], 0);
  return {
    version: 1, workerSha256: report.workerSha256 ?? null, packVersion: report.packVersion ?? null, model: report.model ?? null, environment: report.environment ?? null, bias: report.bias ?? null,
    method: 'Production aligner and ReaderSessionJournal replay, continue-past-issues mode, selected start and growing reference; no automatic locator or UI rendering. Unique canonical credit is separate from spoken transcript occurrence WER. No pronunciation assessment.',
    summary: { status: missingFixtures.length || !trusted.length ? 'incomplete' : trusted.some(run => run.status !== 'pass') || scenarios.some(run => run.status === 'error') ? 'fail' : 'pass', evaluatedScenarios: scenarios.length, trustedScenarios: trusted.length, provisionalScenarios: scenarios.length - trusted.length, missingFixtures, trustedCounts: { spokenUniqueWords: sum('spokenUniqueWords'), correctlyConfirmedUniqueWords: sum('correctlyConfirmedUniqueWords'), falseCredit: sum('falseCredit'), missedSpoken: sum('missedSpoken'), falseFlaggedUniqueWordsEver: sum('falseFlaggedUniqueWordsEver'), falseFlaggedUniqueWordsUnresolved: sum('falseFlaggedUniqueWordsUnresolved'), labeledOmissions: sum('labeledOmissions'), detectedOmissions: sum('detectedOmissions') } },
    scenarios, pacedScenarios,
    pacedSummary: { status: !pacedScenarios.length ? 'not-run' : pacedScenarios.some(run => run.status === 'error') || trustedPaced.some(run => run.status !== 'pass') ? 'fail' : trustedPaced.length ? 'pass' : 'provisional', trustedScenarios: trustedPaced.length, provisionalScenarios: pacedScenarios.length - trustedPaced.length },
    limitations: ['Constructed controls test the known audio assembly; they are not human pronunciation labels or population accuracy.', 'Provisional recordings are excluded from pass/fail quality totals.', 'Without independent word-end timestamps, acoustic word-highlight delay is unavailable, not zero.', 'Simulated worker result/chunk delay is not measured live browser latency. Paced Node replay excludes microphone capture, browser rendering and physical-phone performance.', 'Offline and paced harnesses have different partial scheduling and bias-feedback paths (last confirmed cursor versus next-word cursor). Their difference is not an isolated scheduling-only experiment.', 'Worker transcript WER reported by the original harness may use the selected passage; this scorecard recomputes against explicit spoken occurrence labels.', 'False review flags are durable final-transcript journal entries; tentative UI holds and sounds are not reproduced.', 'Unique coverage does not count repeated recitation as new memorized words; occurrence WER separately evaluates repeats.'],
  };
}

export function markdown(card) {
  const cell = text => String(text ?? 'unavailable').replaceAll('|', '\\|').replaceAll('\n', ' ');
  const seconds = ms => ms === null ? '—' : `${round(ms / 1000)}s`;
  const lines = ['# Recitation quality scorecard', '', `Generated: ${card.createdAt ?? 'test'} · worker: \`${card.workerSha256}\` · pack: \`${card.packVersion}\``, '', `**Control result: ${card.summary.status.toUpperCase()}** — ${card.summary.trustedScenarios} trusted scenarios; ${card.summary.provisionalScenarios} provisional scenarios excluded from quality gates.`, '', card.method, '', '| Fixture | Labels | Credit: correct / spoken | False credit | False flags ever / unresolved | Omission detection | Result |', '| --- | --- | --- | --- | --- | --- | --- |'];
  for (const run of card.scenarios) {
    const c = run.counts;
    lines.push(`| ${cell(run.name)} | ${run.truth} | ${c.correctlyConfirmedUniqueWords}/${c.spokenUniqueWords} | ${c.falseCredit} | ${c.falseFlaggedUniqueWordsEver}/${c.falseFlaggedUniqueWordsUnresolved} | ${c.labeledOmissions ? `${c.detectedOmissions}/${c.labeledOmissions}` : 'not labeled'} | ${run.status} |`);
  }
  lines.push('', '## Transcript and processing measurements', '', 'Transcript WER uses the explicitly labeled spoken occurrence sequence, including allowed repeats and excluding deliberately omitted words. It measures ASR text, separately from canonical tracker credit.', '', '| Fixture | Transcript WER | S / D / I | First text available | First credit available | Result-delay p50 / p95 | Compute / audio |', '| --- | --- | --- | --- | --- | --- | --- |');
  for (const run of card.scenarios) {
    const t = run.timing, score = run.transcript;
    lines.push(`| ${cell(run.name)} | ${score?.wordErrorRate ?? 'unlabeled'} | ${score ? `${score.substitutions}/${score.deletions}/${score.insertions}` : '—'} | ${seconds(t.firstTextAvailableMs)} | ${seconds(t.firstCreditAvailableMs)} | ${seconds(t.resultDelayFromLatestFedAudioMs.p50)} / ${seconds(t.resultDelayFromLatestFedAudioMs.p95)} | ${t.computeToAudioRatio ?? '—'} |`);
  }
  lines.push('', '**Timing boundary:** this table uses the offline harness’s virtual worker availability clock. It is not measured microphone-to-highlight latency. Compute/audio > 1 identifies processing pressure in this harness, not proof of live failure. Per-word acoustic delay is unavailable unless independently labeled word-end timestamps were supplied.', '', '## Findings to investigate', '');
  for (const run of card.scenarios) {
    const issues = [];
    if (run.wordKeys.falseCredit.length) issues.push(`unspoken credited keys: ${run.wordKeys.falseCredit.join(', ')}`);
    if (run.wordKeys.missedSpoken.length) issues.push(`unconfirmed labeled words: ${run.wordKeys.missedSpoken.join(', ')}`);
    if (run.wordKeys.falseFlagsEver.length) issues.push(`false review flags against labels: ${run.wordKeys.falseFlagsEver.join(', ')}`);
    if (run.wordKeys.missedOmissions.length) issues.push(`unflagged omissions: ${run.wordKeys.missedOmissions.join(', ')}`);
    if (issues.length) lines.push(`- **${cell(run.name)}${run.truth === 'provisional' ? ' (provisional labels)' : ''}:** ${issues.join('; ')}.`);
  }
  if (card.summary.missingFixtures.length) lines.push(`- Missing fixture runs: ${card.summary.missingFixtures.join(', ')}.`);
  if (card.pacedScenarios.length) {
    lines.push('', '## Real-clock Node worker replay', '', `**Paced controls: ${card.pacedSummary.status.toUpperCase()}**`, '', '| Fixture | Labels | Credit against labels | False credit / false flags ever | First text received | First credit received | Max queued audio | Max acknowledgement |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const run of card.pacedScenarios) lines.push(`| ${cell(run.name)} | ${run.truth} | ${run.counts.correctlyConfirmedUniqueWords}/${run.counts.spokenUniqueWords} | ${run.counts.falseCredit}/${run.counts.falseFlaggedUniqueWordsEver} | ${seconds(run.timing.firstTextAvailableMs)} | ${seconds(run.timing.firstCreditAvailableMs)} | ${run.timing.pacedMaxQueuedSeconds ?? '—'}s | ${seconds(run.timing.pacedMaxAcknowledgementMs)} |`);
    lines.push('', 'Real-clock delivery preserves worker scheduling/coalescing. It still excludes browser capture/rendering and phone hardware. Paced control results are reported separately; a failing trusted paced control also fails `--check`. Provisional recordings do not enter the control gates.');
  }
  lines.push('', '## Limits', '', ...card.limitations.map(note => `- ${note}`), '', 'No model-training cause, recognition confidence calibration, or production readiness is inferred from this small fixture set.', '');
  return lines.join('\n');
}

async function main() {
  const { values } = parseArgs({ options: { report: { type: 'string' }, fixtures: { type: 'string' }, annotations: { type: 'string' }, output: { type: 'string' }, provenance: { type: 'string' }, paced: { type: 'string', multiple: true }, check: { type: 'boolean' } } });
  for (const key of ['report', 'fixtures', 'annotations', 'output']) if (!values[key]) throw new Error('Use --report <worker.json> --fixtures <manifest.json> --annotations <truth.json> --output <scorecard.json> [--provenance <before.json>] [--paced <fixtureId=report.json>] [--check]');
  const report = readJson(values.report), manifest = readJson(values.fixtures), annotations = readJson(values.annotations);
  for (const fixture of manifest.fixtures) {
    const audio = path.resolve(path.dirname(values.fixtures), fixture.path);
    const digest = sha256(fs.readFileSync(audio));
    const run = report.scenarios.find(run => run.name === fixture.id);
    if (fixture.sha256 && fixture.sha256 !== digest || run?.source?.sha256 && run.source.sha256 !== digest) throw new Error(`Fixture audio hash mismatch: ${fixture.id}`);
    fixture.sha256 = digest;
  }
  const paced = (values.paced ?? []).map(spec => {
    const equal = spec.indexOf('=');
    if (equal < 1) throw new Error('--paced requires fixtureId=report.json');
    return { ...readJson(spec.slice(equal + 1)), name: spec.slice(0, equal) };
  });
  const text = readJson(path.join(root, 'packages/quran-data/assets/quran-reference-v1.json')).words;
  const card = buildScorecard(report, manifest, annotations, text, paced);
  card.createdAt = new Date().toISOString();
  card.inputs = Object.fromEntries(['report', 'fixtures', 'annotations'].map(key => [key, { path: path.resolve(values[key]), sha256: sha256(fs.readFileSync(values[key])) }]));
  card.pacedInputs = (values.paced ?? []).map(spec => { const equal = spec.indexOf('='); const filename = path.resolve(spec.slice(equal + 1)); return { fixtureId: spec.slice(0, equal), path: filename, sha256: sha256(fs.readFileSync(filename)) }; });
  card.evaluatorSha256 = sha256(fs.readFileSync(fileURLToPath(import.meta.url)));
  if (values.provenance) {
    const provenance = readJson(values.provenance);
    const changed = provenance.files.filter(file => sha256(fs.readFileSync(path.resolve(root, file.path))) !== file.sha256).map(file => file.path);
    if (changed.length || provenance.workerSha256 !== card.workerSha256) throw new Error(`Benchmark provenance changed: ${changed.join(', ') || 'worker snapshot mismatch'}`);
    card.provenance = { ...provenance, checkedAt: new Date().toISOString(), unchanged: true };
  }
  const output = path.resolve(values.output), md = output.replace(/\.json$/i, '') + '.md';
  if (!/\.json$/i.test(output) || fs.existsSync(output) || fs.existsSync(md)) throw new Error('Output must be a new .json/.md pair; choose a fresh output path');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(card, null, 2) + '\n', { flag: 'wx' });
  fs.writeFileSync(md, markdown(card), { flag: 'wx' });
  console.log(JSON.stringify({ output, markdown: md, ...card.summary }));
  if (values.check && (card.summary.status !== 'pass' || card.pacedSummary.status === 'fail')) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error.message); process.exitCode = 1; });
