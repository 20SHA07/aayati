/* Test different hotwordsScore values by creating modified worker copies */
import fs from 'node:fs';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const execAsync = promisify(exec);

const SCORES = [0.8, 0.6, 0.4, 0.2];
const WORKER_PATH = 'apps/web/public/offline-recitation/recognizer-worker.js';

async function createModifiedWorker(hotwordsScore) {
  // Read current worker
  const workerSource = fs.readFileSync(WORKER_PATH, 'utf8');

  // Modify the TUNING hotwordsScore value
  const modified = workerSource.replace(
    /hotwordsScore: [\d.]+/,
    `hotwordsScore: ${hotwordsScore}`
  );

  // Write to a temporary copy
  const tempPath = `apps/web/public/offline-recitation/recognizer-worker-hotwords-${hotwordsScore}.js`;
  fs.writeFileSync(tempPath, modified);
  console.log(`Created modified worker: hotwordsScore = ${hotwordsScore}`);
  return tempPath;
}

async function cleanupWorkers() {
  for (const score of SCORES) {
    const tempPath = `apps/web/public/offline-recitation/recognizer-worker-hotwords-${score}.js`;
    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }
  }
  console.log('Cleaned up temporary workers');
}

async function runBenchmark(score) {
  console.log(`\n=== Testing hotwordsScore: ${score} ===`);
  const outputPath = `research/voice-improvement/benchmark-hotwords-${score}.json`;
  const workerPath = await createModifiedWorker(score);

  try {
    // Run benchmark with modified worker
    await execAsync(
      `node apps/web/scripts/benchmark-recitation-worker.cjs --worker ${workerPath} --fixtures research/voice-improvement/manifest-all.json --output ${outputPath}`,
      { cwd: process.cwd(), timeout: 300000 }
    );

    // Parse and extract key metrics
    const benchmark = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    const summary = {
      score,
      scenarios: benchmark.scenarios.map(s => ({
        name: s.name,
        recall: s.coverage.sequenceRecall,
        precision: s.coverage.sequencePrecision,
        wer: s.coverage.wordErrorRate,
        processingWallMs: s.processingWallMs,
      }))
    };

    // Focus on noisy recordings
    const noisyScenarios = summary.scenarios.filter(s =>
      s.name.includes('diag-') || s.name.includes('tarteel')
    );

    console.log('\nNoisy recordings:');
    for (const s of noisyScenarios) {
      console.log(`  ${s.name}: precision=${s.precision.toFixed(3)}, recall=${s.recall.toFixed(3)}, WER=${s.wer.toFixed(3)}`);
    }

    // Focus on clean recordings (to check for regression)
    const cleanScenarios = summary.scenarios.filter(s =>
      (s.name.includes('Alafasy') || s.name.includes('Husary')) && !s.name.includes('nopause')
    );

    console.log('\nClean recordings (regression check):');
    let cleanWer = 0;
    for (const s of cleanScenarios) {
      console.log(`  ${s.name}: WER=${s.wer.toFixed(3)}`);
      cleanWer += s.wer;
    }
    console.log(`  Average clean WER: ${(cleanWer / cleanScenarios.length).toFixed(3)}`);

    return summary;
  } catch (error) {
    console.error(`Error:`, error.message);
    return null;
  }
}

async function main() {
  console.log('Testing hotwordsScore tuning to reduce insertion errors');
  console.log('======================================================\n');

  const results = [];

  for (const score of SCORES) {
    const result = await runBenchmark(score);
    if (result) results.push(result);
  }

  // Cleanup temporary workers
  await cleanupWorkers();

  // Summary comparison
  console.log('\n\n=== SUMMARY ===');
  console.log('hotwordsScore | diag-ibrahim precision | tarteel precision | avg clean WER');
  console.log('--------------|----------------------|-------------------|---------------');

  for (const result of results) {
    const diag = result.scenarios.find(s => s.name === 'diag-ibrahim-0930');
    const tarteel = result.scenarios.find(s => s.name === 'tarteel-recording');
    const clean = result.scenarios.filter(s =>
      (s.name.includes('Alafasy') || s.name.includes('Husary')) && !s.name.includes('nopause')
    );
    const avgCleanWer = clean.reduce((sum, s) => sum + s.wer, 0) / clean.length;

    console.log(
      `${result.score.toFixed(1).padStart(13)} | ` +
      `${(diag?.precision ?? 0).toFixed(3).padStart(21)} | ` +
      `${(tarteel?.precision ?? 0).toFixed(3).padStart(18)} | ` +
      `${avgCleanWer.toFixed(3)}`
    );
  }

  // Save full results
  fs.writeFileSync(
    'research/voice-improvement/hotwords-tuning-results.json',
    JSON.stringify(results, null, 2)
  );
  console.log('\nFull results saved to research/voice-improvement/hotwords-tuning-results.json');
}

main().catch(async (error) => {
  console.error('Fatal error:', error);
  await cleanupWorkers();
  process.exit(1);
});
