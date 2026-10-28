# Voice input robustness and Tarteel public-model evaluation

Work started 2026-10-25. This is an input-processing improvement, not a
replacement acoustic model or a claim of parity with the current Tarteel app.

## Shipped change

The web worker previously chose phrase amplification from its single highest
sample. A short handling impulse could therefore prevent amplification of an
otherwise quiet phrase. The new estimator can disregard at most 0.1% of sample
peaks, and only if the exceptional peak is more than four times the retained
signal. It preserves the existing 32x maximum gain and DC correction, clamps
amplified impulses to [-1, 1], and never modifies captured/exported audio.
Sustained loud speech remains in the gain estimate. No alignment, fuzzy-match,
expected-word bias, or mistake-feedback thresholds were relaxed.

## Focused actual-model replay

`prepare-fixtures.mjs` deterministically derives four probes from the existing
16 kHz Al-Fatihah sample. Each pair has identical quiet speech; the click variant
adds three four-sample, alternating +/-0.8 impulses. These are synthetic
handling-noise probes, not recordings of new speakers or real-room noise.
The generated WAVs are ignored; the recipe, manifest and SHA-256 identities are
retained. `worker-baseline.js` is the immutable pre-change worker.

| Probe | Baseline retained/output words | Candidate retained/output words |
|---|---:|---:|
| quiet04-control | 10/10 | 10/10 |
| quiet04-click | 10/10 | 10/10 |
| quiet02-control | 10/10 | 10/10 |
| quiet02-click | 6/6 | 10/10 |

Raw results: `baseline.json`, `candidate.json`. A second independent replay
(`baseline-repeat.json`, `candidate-repeat.json`) reproduced 6/10 before and
10/10 after for quiet02-click. A retained word means a normalized
exact-word LCS match against the reference. It does not mean verified correct
pronunciation. No population-accuracy or mistake-detection claim follows from
these four short probes.

Wall times in this session include substantial apparent suspend/scheduling
artifacts and overlapping checks. They are unsuitable for speed claims. Decode
cadence adapts to measured inference cost, so replay scheduling can also change
phrase boundaries. Preserve raw timings for audit; measure browser/phone latency
in a separate controlled run.

## Broader recordings

`regression-baseline.json` contains all 15 existing fixtures: ten clean reciter
clips, two artificial no-pause/repetition cases, and three diagnostic microphone
recordings. `regression-candidate.json` repeats the 12 clean/derived cases. All 12 retain
exactly the baseline recall, precision and WER: the ten clean clips score WER 0,
and the two no-pause cases remain at recall 0.8 / precision 1.0 / WER 0.2.
Microphone baseline errors remain a separate acoustic-model problem; this
change does not establish an improvement on those three real recordings.

The two no-pause probes already lose repeated word occurrences in the baseline.
Do not equate aligner-confirmed unique word keys with full transcript occurrence
recall, or claim that this patch fixes repetition tracking.

## Tarteel resources inspected

- [tarteel-ml](https://github.com/TarteelAI/tarteel-ml): archived MIT-licensed
  experimental preprocessing/training scripts, including older DeepSpeech paths.
- [NeMo](https://github.com/TarteelAI/NeMo) and
  [Speech](https://github.com/TarteelAI/Speech): NVIDIA speech-toolkit forks.
  These are useful training/export infrastructure; they do not by themselves
  provide the current Tarteel product's trained Quran recognizer.
- [QUL](https://github.com/TarteelAI/quranic-universal-library): resource tooling
  already supported by this project's QUL imports. Its MIT code license is not
  a blanket license for every hosted audio, font or dataset.
- [Quran Whisper Base](https://huggingface.co/tarteel-ai/whisper-base-ar-quran):
  public Apache-2.0 model, evaluated separately using the pinned revision
  `5c3c53fdf9272c4f6ee0bee09a1e5a4a615ee25c`. The model card leaves training-data
  details incomplete, so its published WER cannot be compared directly with our
  fixtures. It is not evidence about the current commercial app.

`benchmark-tarteel-whisper.py` runs that model locally using the existing
research environment (tested with Python 3.12, torch 2.7.1 and transformers 4.49).
It uploads no recordings and supplies no expected Quran text to generation.
Weights and processors are cached under ignored `packages/voice-pack/build/`.
No new model, Python runtime or third-party dependency is shipped in the app.
The old checkpoint uses restricted weights-only loading with torch >= 2.6.

The experiment uses full recordings in 30-second chunks with 5-second strides,
Arabic transcription prompts, and greedy generation. It is an offline transcript
comparison, not browser/mobile streaming, Tajweed evaluation, or proof that real
mistakes remain detectable. Use recordings labelled by a qualified teacher,
including deliberate omissions, substitutions and vowel errors, before
considering a model switch.

## Public-model results and decision

Both engines were scored with the same normalized exact-word scorer. The
following baseline is our existing worker, not the commercial Tarteel app.

| Recording | Existing worker matches / reference words | Public Whisper matches / reference words | Worker WER | Whisper WER |
|---|---:|---:|---:|---:|
| Alafasy complete Ikhlas | 15/15 | 15/15 | 0 | 0 |
| Husary complete Ikhlas | 15/15 | 14/15 | 0 | 0.067 |
| Hud diagnostic microphone | 44/59 | 36/59 | 1.017 | 0.983 |

Raw output: `tarteel-whisper-base.json`. WER can exceed 1 because insertions
are counted. On Hud, Whisper emitted fewer extra words but also retained fewer
reference words; its slightly lower WER is not an across-the-board improvement.
These are canonical-reference transcript scores, not manually labelled
acoustic truth, mistake recall, or Tajweed scores. No speed conclusions are
valid from this session. Keep the current app model: the tested public model
has not earned a production replacement on this small set.

## Reproduce from the repository root

```powershell
node research/voice-improvement/2026-10-25-transient-gain/prepare-fixtures.mjs
node apps/web/scripts/benchmark-recitation-worker.cjs --fixtures research/voice-improvement/2026-10-25-transient-gain/manifest.json --worker research/voice-improvement/2026-10-25-transient-gain/worker-baseline.js --output research/voice-improvement/2026-10-25-transient-gain/baseline.json --label baseline
node apps/web/scripts/benchmark-recitation-worker.cjs --fixtures research/voice-improvement/2026-10-25-transient-gain/manifest.json --output research/voice-improvement/2026-10-25-transient-gain/candidate.json --label candidate
packages/voice-pack/build/venv/Scripts/python.exe research/voice-improvement/2026-10-25-transient-gain/benchmark-tarteel-whisper.py --threads 4 --output research/voice-improvement/2026-10-25-transient-gain/tarteel-whisper-base.json
node apps/web/scripts/benchmark-recitation-worker.cjs --fixtures research/voice-improvement/manifest-all.json --rescore research/voice-improvement/2026-10-25-transient-gain/tarteel-whisper-base.json
```

## Verification

- `npm run test:recitation -w @hifz/web` passed (including 27 segmentation/input tests).
- `npm run test:offline -w @hifz/web` passed.
- `npm run typecheck` and `npm run lint` passed.
- Actual-worker/WASM smoke passed all 11 checks (`worker-smoke.json`), including
  the exact sample, silence, invalid PCM, cache integrity and offline reload.
- Shared recitation-core sources were not modified; Dart fixture regeneration
  is not needed for this web-specific audio-processing change.
