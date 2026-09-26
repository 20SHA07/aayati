# Voice worker benchmark

Candidate **v4** is the first tested candidate with all expected word occurrences and no inserted words across the six fixtures. It uses the unchanged model on the application host. These are controlled fixture results, not a guarantee of microphone, speaker-population, pronunciation, or memorization accuracy.

## Baseline → v4

Values in each cell show baseline → v4. First text/final are positions in supplied audio, not wall-clock availability. Processing excludes model initialization.

| Fixture | Expected words retained (output words) | First text / first final, audio s | Processing wall s | Longest decoded window s | Max virtual chunk delay s |
|---|---|---|---:|---:|---:|
| normal | 10/10 (10 output) → 10/10 (10 output) | 2 / 17.4 → 0.8 / 11.6 | 12.84 → 11.70 | 17.34 → 11.56 | 2.54 → 3.11 |
| quiet04 | 5/10 (5 output) → 10/10 (10 output) | 2 / 17 → 0.8 / 11.6 | 10.68 → 12.40 | 16.86 → 11.56 | 2.93 → 4.05 |
| quiet02 | 3/10 (3 output) → 10/10 (10 output) | 2 / 2.2 → 0.8 / 11.6 | 2.21 → 12.30 | 3.84 → 11.56 | 0.56 → 4.14 |
| continuous | 22/30 (22 output) → 30/30 (30 output) | 2 / 30.2 → 0.8 / 11.6 | 46.02 → 37.89 | 30.00 → 11.56 | 12.62 → 4.68 |
| Alafasy_128kbps-112-complete | 15/15 (15 output) → 15/15 (15 output) | 2 / 13.6 → 0.8 / 5.2 | 13.04 → 8.24 | 13.56 → 7.16 | 3.89 → 1.89 |
| Husary_128kbps-112-complete | 15/15 (15 output) → 15/15 (15 output) | 2 / 6.4 → 2 / 5 | 21.78 → 13.38 | 13.12 → 6.52 | 4.79 → 1.56 |

## Interpretation

- Normal-volume early text moves from 2.0 to 0.8 seconds of audio. Its first final moves from 17.4 to 11.6 seconds while retaining all ten words. Single-run maximum virtual chunk delay increases from 2.54 to 3.11 seconds; this is not an across-the-board latency improvement.
- Quiet 0.04/0.02-amplitude recall improves from 5/10 and 3/10 to 10/10. More useful speech is decoded, so these cases consume more processing than the incomplete baseline. An early baseline final does not imply complete recognition.
- The 48.412-second repeated-sample stress test improves from 22/30 to 30/30 occurrences. Processing drops from 46.02 to 37.89 seconds and maximum virtual chunk delay from 12.62 to 4.68 seconds. First final moves from 30.2 to 11.6 seconds.
- Both additional Ikhlas reciters retain all fifteen canonical words. First final arrives at 5.2 seconds for Alafasy and 5.0 for Husary. Candidate v3 had emitted the unexpected tail “نهاية الدرس” after Alafasy; v4 removes this insertion in the measured run.
- Intermediate candidates are retained for audit: v1 regressed the quiet02 case to no nonempty final; v2 fixed gain sensitivity but retained long-window problems; v3 improved continuous recall to 26/30 but had the extra Alafasy tail. Their immutable snapshots and raw JSON remain alongside the baseline and v4.

## Method and boundaries

- Actual worker source and vendored WASM execute in a Node VM. Feed ordered 200 ms mono 16 kHz PCM chunks, followed by two seconds of silence, with no real-time sleeps. Deferred zero-delay jobs drain between chunks so partials are not artificially suppressed.
- Virtual chunk delay assumes one chunk arrives every 200 ms and includes its current decode service time. The JSON field is named `maxSimulatedBacklogMs`; it is virtual arrival-to-completion delay, not measured browser queue length. Browser rendering, microphone transport, and burst coalescing benefits are not modeled.
- The harness bypasses the live hook’s 12-second unacknowledged-PCM fail-stop. Worker-only completion does not prove the live application would complete a case crossing that delay. Every result retains audio position and predicted availability; every native decode retains window length, wall time, and process CPU time.
- Quiet cases scale the original clean sample by 0.04 and 0.02 (about −28/−34 dB), with no added noise. Continuous repeats its ten words three times, capping runs below .003 RMS at 100 ms. This is a synthetic cost/repetition stress case, not natural continuous recitation.
- Additional recordings are existing local EveryAyah clips for Mishary Rashid Alafasy and Mahmoud Khalil Al-Husary, 112:1–4. The fixture manifest preserves provenance, conversion details, and hashes. No additional audio or model was downloaded.
- Scoring uses exact normalized-word LCS with narrow Quran dagger-alif spelling variants. It reports occurrence recall, precision, word error rate, and unique canonical keys. This is a transcript metric, not the app aligner’s confirmation count or pronunciation grading. Baseline rescoring corrected an Uthmani spelling mismatch without changing raw audio, transcripts, or timing.
- Timings are single passes on an Intel Core i7-13700H, Windows x64, Node v22.18.0. CPU frequency, temperature, load, and caches vary substantially. Treat decode window sizes and retained words alongside timings. No physical-phone or tablet validation is claimed.

## Raw model timing fields

The model returns token timestamps, tokens, and per-token log probabilities; `durations` and `words` arrays are empty. Example tokens `[" بس", "م", " الله", " الرحمن", " الرحيم"]` have timestamps `[0.24, 0.56, 0.8, 1.44, 1.92]`. These are model output, not independently verified acoustic word boundaries; they were not used to cut or replay audio.

## Reproduce

From `app/`, with the existing model files present:

```sh
node scripts/benchmark-recitation-worker.cjs --self-test
node scripts/benchmark-recitation-worker.cjs --worker ../research/voice-improvement/recognizer-worker-baseline.js --output ../research/voice-improvement/baseline-rerun.json --label baseline-rerun
node scripts/benchmark-recitation-worker.cjs --worker public/offline-recitation/recognizer-worker.js --fixtures ../research/voice-improvement/fixtures/manifest.json --cases normal,quiet04,quiet02,continuous,Alafasy_128kbps-112-complete,Husary_128kbps-112-complete --output ../research/voice-improvement/current.json --label current
npx eslint scripts/benchmark-recitation-worker.cjs
```

Use `--cases normal,quiet04,quiet02` for a shorter run; `--fixtures` accepts a local manifest and defaults to all its entries when no cases are supplied. Worker snapshots and JSON include SHA-256 identities. The scorer self-test covers spelling normalization, repeated occurrences, empty output, insertions, and fixture bounds. Independent read-only audit checked the measurement/scoring interpretation.
