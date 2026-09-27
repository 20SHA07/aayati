# Offline recognizer "stream-like" benchmark — 2026-09-27

Worker: `apps/web/public/offline-recitation/recognizer-worker.js`
Benchmark: `node scripts/benchmark-recitation-worker.cjs --fixtures ../../research/voice-improvement/fixtures/manifest.json`
Artifacts: `baseline.json`, `after-vad.json` (VAD-only mode, superseded), `after-vad-commit.json` (final).

## What changed

1. **Silero VAD augments the energy detector** (`sherpa-onnx-vad.js` glue +
   `models/silero_vad.onnx`, MIT © Silero Team). Segment-level mode: the glue
   exposes `isDetected()`/`front()`/`pop()`, not per-window probabilities, so
   the VAD is wired as:
   - `speech = energySpeech || vad.isDetected()` — onset rescue for quiet PCM
     the adaptive floor would reject (verified by the `0.0008`-tone test).
   - The energy rule still drives `trailingSilence`, so pause timing is
     unchanged. The VAD vetoes only the short-phrase 640 ms endpoint (a VAD
     "still speech" suppresses it); the long-phrase 280 ms valley endpoint is
     intentionally **not** vetoed — benchmarks showed VAD segments persist
     through consonant valleys and even room hiss, which otherwise merged
     phrases into 30 s windows and degraded the decoder.
   - Finished VAD segments are drained and logged (`vad-segment` diagnostic);
     a pop is not itself a boundary. `vad-fallback` diagnostic fires when the
     model is absent.
3. **VAD-rescue level guard.** A phrase whose onset came from the VAD alone
   (`energySeen` never true) is decoded only if `phrasePeakRms` ≥
   `0.3 × sessionVoiceLevel` (the loudest voice level observed this session,
   which survives phrase resets), else ≥ `4 × noiseFloor` before any voice has
   been seen. Failing phrases reset silently with a `vad-rescue-rejected`
   diagnostic. This kills the `نهاية الدرس` hallucination: without it, a stale
   Silero segment (still `isDetected()` through the phrase reset) onset on the
   fixture's trailing room tone (peak RMS 0.0095–0.028 vs voiced median
   ~0.074) and decoded ~0.8 s of noise at gain 22–32 into a phantom final.
   Native sherpa-onnx 1.13.8 returns `''` on that span at 1×/4×/0.25× gain;
   the hallucination is specific to feeding the WASM path near-noise audio.
   Note: the guard's first version compared against per-phrase `voiceLevel`
   and the recalibrated `noiseFloor`, both of which are reset/relearned at the
   endpoint — the session-level reference is what makes it effective.
2. **Timestamp-based phrase commit.** After a partial decode on a phrase ≥
   `commitAfterSeconds` (6 s), the worker commits at the largest token
   boundary `t ≤ phraseEnd − 1 s` that is (a) a real word boundary — next
   token begins with ` `/`▁`, (b) a ≥ 0.12 s token-time gap, and (c)
   acoustically quiet in the ~110 ms before the cut (`isQuietAt`, same
   adaptive threshold as pause endpoints). It emits `isFinal:true` with the
   committed tokens, increments `utteranceId`, drops `phrase[0..cut)`, keeps
   the tail, and immediately decodes the tail as the new utterance's first
   partial. Diagnostic `commit {cutSeconds, committedTokens, remainingSeconds}`.

## Results (sequence recall / precision) — `after-vad-commit-guard.json`

| case | baseline | final | first final (s) base → now | max backlog (ms) now |
|---|---|---|---|---|
| normal | 1.000 / 1.000 | **1.000 / 1.000** | 11.6 → 11.6 | 1267 |
| quiet04 | 1.000 / 1.000 | **1.000 / 1.000** | 11.6 → 11.6 | 1294 |
| quiet02 | 1.000 / 1.000 | **1.000 / 1.000** | 11.6 → 11.6 | 1263 |
| continuous | 1.000 / 1.000 | **1.000 / 1.000** | 11.6 → 11.6 | 1417 |
| Alafasy 112 | 1.000 / 1.000 | **1.000 / 1.000** | 5.2 → 5.2 | 835 |
| Husary 112 | 1.000 / 1.000 | **1.000 / 1.000** | 5.0 → 5.0 | 870 |
| Alafasy 112 nopause | 1.000 / 1.000 | **1.000 / 1.000** | 5.0 → 5.0 | 968 |
| Alafasy 112×3 nopause | 1.000 / 1.000 | **1.000 / 1.000** | 5.0 → 5.0 | 1013 |

Finals spacing on the two no-pause fixtures: ≤ 7.2 s (well under the 10 s
acceptance bar). All eight cases meet recall and precision ≥ baseline.

Intermediate artifacts kept for the record: `after-vad.json` (naive VAD mode,
regressions), `after-vad-commit.json` (energy-clock + commit, phantom
finals on room-tone tails before the level guard).

## Earlier VAD-only mode (superseded, kept for the record)

`after-vad.json` measured the naive mode where `isDetected()` replaced the
per-block speech boolean and pops were endpoints: normal 1.0, quiet02 0.9,
continuous 0.8, Alafasy 0.933, Husary 0.933→(recall) and merged 30 s phrases.
Silero holds `isDetected()` through <500 ms pauses and tape hiss on these
mp3-sourced fixtures, so it cannot drive endpoints alone — hence the
energy-clock + veto design above.

## Fixtures added

`make-fixtures.py` generated `Alafasy_112_nopause.wav` (internal silences
>150 ms shortened to 120 ms, energy-detected at the file's noise floor) and
`Alafasy_112x3_nopause.wav` (3× concatenated); both appended to
`research/voice-improvement/fixtures/manifest.json` with sha256/duration.

## Verification

- `node --test scripts/test-recitation-segmentation.cjs` — 17/17 pass.
- `scripts/offline-recitation-worker-smoke.cjs` — all assertions pass;
  sample transcript unchanged.
- Pack manifest bumped (`packVersion` → new entry; `speechDetector: 'silero'`
  recorded in `recognitionTuning`); per-file sha256 verification means an
  old cached pack is only replaced after the complete new pack verifies —
  a failed upgrade keeps the previous pack.
