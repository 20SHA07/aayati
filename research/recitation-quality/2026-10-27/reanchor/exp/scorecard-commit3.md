# Recitation quality scorecard

Generated: 2026-10-28T08:20:35.229Z · worker: `41c964b094eb8567b8426793330d3a7116fa7cc6974d5d8cc8ff78f88fac2d21` · pack: `arabic-fastconformer-v1.1-offline-phrase-6-9d5590ebfac0`

**Control result: PASS** — 4 trusted scenarios; 1 provisional scenarios excluded from quality gates.

Production aligner and ReaderSessionJournal replay, continue-past-issues mode, selected start and growing reference; no automatic locator or UI rendering. Unique canonical credit is separate from spoken transcript occurrence WER. No pronunciation assessment.

| Fixture | Labels | Credit: correct / spoken | False credit | False flags ever / unresolved | Omission detection | Result |
| --- | --- | --- | --- | --- | --- | --- |
| tarteel-recording | provisional | 51/53 | 0 | 2/2 | not labeled | provisional |
| ikhlas-control | constructed-control | 15/15 | 0 | 0/0 | not labeled | pass |
| ikhlas-skip-verse2 | constructed-control | 13/13 | 0 | 0/0 | 2/2 | pass |
| ikhlas-repeat-verse2 | constructed-control | 15/15 | 0 | 0/0 | not labeled | pass |
| unrelated-fatiha | constructed-control | 0/0 | 0 | 0/0 | not labeled | pass |

## Transcript and processing measurements

Transcript WER uses the explicitly labeled spoken occurrence sequence, including allowed repeats and excluding deliberately omitted words. It measures ASR text, separately from canonical tracker credit.

| Fixture | Transcript WER | S / D / I | First text available | First credit available | Result-delay p50 / p95 | Compute / audio |
| --- | --- | --- | --- | --- | --- | --- |
| tarteel-recording | 0.358 | 9/0/10 | 2.677s | 7.608s | 57.116s / 128.548s | 5.812 |
| ikhlas-control | 0 | 0/0/0 | 2.388s | 5.402s | 3.346s / 6.567s | 1.351 |
| ikhlas-skip-verse2 | 0.231 | 0/3/0 | 2.282s | 5.64s | 2.671s / 7.134s | 1.467 |
| ikhlas-repeat-verse2 | 0.118 | 0/0/2 | 2.349s | 5.673s | 3.547s / 10.044s | 1.485 |
| unrelated-fatiha | 0.3 | 1/2/0 | 1.243s | — | 4.491s / 8.736s | 1.465 |

**Timing boundary:** this table uses the offline harness’s virtual worker availability clock. It is not measured microphone-to-highlight latency. Compute/audio > 1 identifies processing pressure in this harness, not proof of live failure. Per-word acoustic delay is unavailable unless independently labeled word-end timestamps were supplied.

## Findings to investigate

- **tarteel-recording (provisional labels):** unconfirmed labeled words: 14:21:2, 14:21:6; false review flags against labels: 14:21:2, 14:21:6.

## Real-clock Node worker replay

**Paced controls: PASS**

| Fixture | Labels | Credit against labels | False credit / false flags ever | First text received | First credit received | Max queued audio | Max acknowledgement |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ikhlas-control | constructed-control | 15/15 | 0/0 | 2.649s | 5.733s | 2.6s | 2.537s |
| ikhlas-repeat-verse2 | constructed-control | 15/15 | 0/0 | 2.238s | 6.14s | 3.2601875s | 4.261s |
| ikhlas-skip-verse2 | constructed-control | 13/13 | 0/0 | 2.653s | 6.143s | 3s | 2.943s |

Real-clock delivery preserves worker scheduling/coalescing. It still excludes browser capture/rendering and phone hardware. Paced control results are reported separately; a failing trusted paced control also fails `--check`. Provisional recordings do not enter the control gates.

## Limits

- Constructed controls test the known audio assembly; they are not human pronunciation labels or population accuracy.
- Provisional recordings are excluded from pass/fail quality totals.
- Without independent word-end timestamps, acoustic word-highlight delay is unavailable, not zero.
- Simulated worker result/chunk delay is not measured live browser latency. Paced Node replay excludes microphone capture, browser rendering and physical-phone performance.
- Offline and paced harnesses have different partial scheduling and bias-feedback paths (last confirmed cursor versus next-word cursor). Their difference is not an isolated scheduling-only experiment.
- Worker transcript WER reported by the original harness may use the selected passage; this scorecard recomputes against explicit spoken occurrence labels.
- False review flags are durable final-transcript journal entries; tentative UI holds and sounds are not reproduced.
- Unique coverage does not count repeated recitation as new memorized words; occurrence WER separately evaluates repeats.

No model-training cause, recognition confidence calibration, or production readiness is inferred from this small fixture set.
