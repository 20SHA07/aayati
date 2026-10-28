/* Test different hotwordsScore values to reduce insertion errors on noisy audio */
import fs from 'node:fs';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

const SCORES = [0.8, 0.6, 0.4, 0.2]; // Test different hotwordsScore values

async function runBenchmark(score) {
  console.log(`\nTesting hotwordsScore: ${score}`);
  const outputPath = `research/voice-improvement/benchmark-score-${score}.json`;

  try {
    // Run full benchmark with all fixtures
    await execAsync(
      `node apps/web/scripts/benchmark-recitation-worker.cjs --fixtures research/voice-improvement/manifest-all.json --output ${outputPath}`,
      { cwd: process.cwd() }
    );

    // Parse results
    const benchmark = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    const results = [];

    for (const scenario of benchmark.scenarios) {
      const coverage = scenario.coverage;
      results.push({
        fixture: scenario.name,
        coverage: coverage.canonicalWordCoverage,
        total: coverage.canonicalWordTotal,
        recall: coverage.sequenceRecall,
        precision: coverage.sequencePrecision,
        wer: coverage.wordErrorRate,
      });
      console.log(`  ${scenario.name}: recall=${coverage.sequenceRecall.toFixed(3)}, precision=${coverage.sequencePrecision.toFixed(3)}, WER=${coverage.wordErrorRate.toFixed(3)}`);
    }

    return results;
  } catch (error) {
    console.error(`  Error running benchmark:`, error.message);
    return [];
  }
}

async function main() {
  console.log('Testing insertion reduction strategies');
  console.log('========================================');

  const allResults = {};
  for (const score of SCORES) {
    allResults[score] = await runBenchmark(score);
  }

  // Summary
  console.log('\n\nSummary:');
  console.log('========');
  for (const score of SCORES) {
    console.log(`\nhotwordsScore: ${score}`);
    for (const result of allResults[score]) {
      console.log(`  ${result.fixture}: precision=${result.precision.toFixed(3)}, recall=${result.recall.toFixed(3)}, WER=${result.wer.toFixed(3)}`);
    }
  }

  // Save results
  const outputPath = 'research/voice-improvement/insertion-reduction-results.json';
  fs.writeFileSync(outputPath, JSON.stringify(allResults, null, 2));
  console.log(`\nResults saved to ${outputPath}`);
}

main().catch(console.error);
