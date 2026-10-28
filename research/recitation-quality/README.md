# Recitation quality measurements

Run all commands from the repository root. These tools use local fixtures and
the existing worker/WASM; they do not upload audio or contact recognition services.

The scorecard separates three questions:

1. **What did the ASR transcribe?** Normalized word Levenshtein error counts
   against an explicit **spoken occurrence sequence**. A deliberate omission is
   absent from that sequence; an allowed repeat appears twice. Unrelated speech
   has its own transcript reference, even when another surah is selected.
2. **What did the app credit or flag?** Replay the production
   `QuranTranscriptAligner` and `ReaderSessionJournal`. Only final transcripts
   persist credit/review evidence. Count false credits, missed spoken words,
   labeled omission detection, and false flags both ever recorded and still open.
   Repetition does not create extra unique memorization credit.
3. **When were results available?** Keep offline virtual availability separate
   from real-clock Node worker receipt times. Neither includes browser rendering
   or microphone capture. Acoustic word-highlight delay is unavailable until
   independent word-end timestamps are supplied; ASR timestamps are not truth.

The current offline and paced drivers differ in both partial scheduling and
bias feedback: the offline driver advances bias from the last confirmed unique
key, while the paced driver uses the next-word cursor. Their results therefore
compare complete replay paths, not an isolated scheduling-only change. A causal
experiment must hold bias-feedback behavior fixed as well.

The scorecard uses the default continue-past-issues setting, a selected start,
and growing reference. It does not reproduce automatic location, hold-mode UI,
sound feedback, tashkeel assessment, or every reader preference.

## Reproduce the 2026-10-27 baseline

The local snapshot under `2026-10-27/frozen/` contains copied pack/fixture bytes,
worker and harnesses. Large pack and audio files are gitignored. The snapshot
manifest records hashes and the limited harness path relocation. Existing
production code was not rewritten to make the scorecard pass.

```powershell
node --experimental-strip-types research/recitation-quality/2026-10-27/frozen/benchmark-recitation-worker.cjs --worker research/recitation-quality/2026-10-27/frozen/worker.js --pack research/recitation-quality/2026-10-27/frozen/pack --fixtures research/recitation-quality/2026-10-27/frozen/fixtures/manifest.json --bias 40 --output research/recitation-quality/2026-10-27/worker-rerun.json --label frozen-rerun

node --experimental-strip-types research/recitation-quality/2026-10-27/frozen/replay-recitation-realtime.cjs --wav research/recitation-quality/2026-10-27/frozen/fixtures/audio/tarteel-recording.wav --expected 14:19-21 --worker research/recitation-quality/2026-10-27/frozen/worker.js --pack research/recitation-quality/2026-10-27/frozen/pack --bias 40 --output research/recitation-quality/2026-10-27/paced-rerun.json

npm run scorecard:recitation -- --report research/recitation-quality/2026-10-27/worker-rerun.json --fixtures research/recitation-quality/2026-10-27/frozen/fixtures/manifest.json --annotations research/recitation-quality/2026-10-27/annotations.json --provenance research/recitation-quality/2026-10-27/frozen/provenance.json --paced tarteel-recording=research/recitation-quality/2026-10-27/paced-rerun.json --output research/recitation-quality/2026-10-27/scorecard-rerun.json --check

npm run test:quality
```

Always select new output paths. Scorecard output never overwrites existing
JSON/Markdown pairs. `--check` returns nonzero for failed or incomplete control
coverage. It is a **control check**, not a statistical performance comparison.
Paced scenarios are reported separately from offline control gates; a failing
trusted paced control also fails `--check`. Provisional paced recordings do not.

## Freeze a new candidate

```powershell
node research/recitation-quality/freeze-inputs.mjs --output research/recitation-quality/new-candidate --fixtures research/voice-improvement/2026-10-26-word-following/manifest.json
```

The destination must not exist. Add its `pack/` and fixture audio paths to a
local `.gitignore` before retaining results. Copy operations verify pack and
fixture hashes. `provenance.json` includes actual snapshot hashes plus live core
and Quran reference hashes. Passing `--provenance` to the scorer rejects a
changed evaluator dependency or mismatched worker rather than silently mixing
versions. It does not make elapsed timing repeatable under varying host load.

The first unfrozen run on 2026-10-27 was excluded because the shared harness and
pack manifest changed during measurement. `worker-benchmark.json`,
`paced-user-recording.json`, and `provenance-before.json` retain that attempt for
audit; use the `*-frozen.json` reports and `frozen/provenance.json` for the baseline.

## Annotation contract

`--fixtures` uses the existing worker manifest with explicit `expectedWordKeys`,
`spokenWordKeys`, audio path, hash and duration. Those keys describe canonical
target credit. `--annotations` is a separate JSON document:

```json
{
  "version": 1,
  "fixtures": {
    "case-id": {
      "truth": "constructed-control",
      "note": "Explain who labeled it and how the clip was assembled.",
      "spokenWordSequence": ["112:1:1", "112:1:2", "112:1:3", "112:1:4"],
      "omittedWordKeys": [],
      "wordEndSeconds": {}
    }
  }
}
```

- `truth`: `constructed-control`, `human-verified`, or `provisional`. Visible
  Quran text alone is provisional acoustic truth. Provisional cases are excluded
  from trusted quality gates; an entirely provisional suite is incomplete.
- `spokenWordSequence`: ordered, repeat-preserving ASR reference. Omit it when
  transcript truth is unknown; WER then stays unavailable. It can include words
  outside the selected target for unrelated-speech controls.
- `omittedWordKeys`: explicit omission targets. An unrelated recording does not
  mean every word in the selected passage is a reciter mistake.
- `wordEndSeconds`: optional independent first-occurrence word-end annotations.
  The report measures time until the aligner first exposes each word, excluding
  UI rendering. Early/unavailable words are reported separately.
- `recovery`: optional `{ "afterAudioSeconds": 8, "targetWordKeys": [...] }`
  for a known repeat boundary. Measures first durable forward match after that
  boundary; it is not a phoneme-level recovery/latency measurement.

Trusted control gates require no unspoken credit, no missed labeled spoken
words, no false review flags, every labeled omission detected, and forward
recovery where annotated. These are strict fixture expectations, not a claim of
population-level accuracy or pronunciation correctness. No cause such as model
training distribution is established by a small replay suite.
