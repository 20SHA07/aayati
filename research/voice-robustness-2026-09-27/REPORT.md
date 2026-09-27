# Voice robustness experiment — pace / pitch / noise replay (2026-09-27)

**Status: exploratory. The engine change described below was REVERTED to HEAD
(`627fcbd`) and is not in the tree.** This document preserves the evidence so
the change can be re-briefed properly (measured, one-at-a-time) if desired.

## Motivation

Live microphone recitation reportedly tracks poorly even though the recorded
fixtures pass. The existing fixtures are clean studio recordings at native
pace; nothing measured how the pipeline copes with a slower/faster reader,
pitch shift, room noise, or quiet slow reading — the conditions a real phone
mic actually sees.

## Harness

`make-variants.sh` (this folder) generates variants of three source WAVs with
**ffmpeg** and replays each through the real worker + real model with
`apps/web/scripts/benchmark-recitation-worker.cjs` (whole-phrase offline
sherpa-onnx path, same as production):

- Sources: `Alafasy_128kbps-112-complete.wav` (112:1-4), `Husary_128kbps-112-complete.wav`
  (112:1-4) from `research/voice-improvement/fixtures/`, and
  `packages/voice-pack/offline-recitation/sample.wav` (1:1-3, labelled `fatihah`).
- Variants per source (11 + baseline = 12 → 36 cases):
  - `t1.00` pass-through (`anull`)
  - tempo: `atempo=0.60 | 0.80 | 1.30 | 1.60 | 2.00`
  - pitch: `asetrate=16000*0.85|1.18, aresample=16000, atempo=1/p` (pitch shift, tempo restored)
  - noise: pink noise `anoisesrc=color=pink:amplitude=0.005|0.015:seed=1`,
    mixed with `amix=normalize=0` so speech level is unchanged
  - combined: `atempo=0.70,volume=0.10` (`_t0.70_q0.10` — slow *and* quiet,
    the "amateur at home" case)
- Metrics per case: sequence recall, sequence precision, WER, final count,
  final text → `summary.tsv`. Raw replays in `replay/<case>.json`.

## BEFORE — current engine (worker sha cd1b2ac, `summary.tsv`)

| case | recall | precision | wer |
|---|---|---|---|
| alafasy112_* (all 12) | **1.0** | 1.0 (0.882 on n0.015) | 0–0.133 |
| fatihah_t1.00/n/p/t1.3+/t2.0 | **1.0** | 1.0 | 0 |
| fatihah_t0.70_q0.10 | **0.7** | 1.0 | 0.3 |
| fatihah_t0.80 | **0.6** | 1.0 | 0.4 |
| husary112_t0.80 / t1.00 / t1.30 / t1.60 / t2.00 / p0.85 | **1.0** | 1.0 | 0 |
| husary112_p1.18 | 0.933 | 0.933 | 0.067 |
| husary112_t0.60 | **0.733** | 0.786 | 0.267 |
| husary112_t0.70_q0.10 | **0.867** | 0.929 | 0.133 |
| husary112_n0.005 / n0.015 | 1.0 | **0.882** | 0.133 |

Two recurring failure modes:

1. **Slow/quiet speech drops whole words.** `fatihah_t0.80` scores 6/10 —
   `الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ` never appears in any final
   (`fatihah-t080-diag.json`): the phrase ran 14.4 s before the first final
   ("بِسْمِ اللَّهِ الرَّحِيم" — الرحمن itself missing), then a 20 s final of
   "الرَّحْمَنِ الرَّحِيمِ". The diagnostic replay shows the words were lost
   inside one over-long decode window, not skipped by the aligner.
2. **Spurious tail on noise.** Both `_n*` husary cases and `alafasy112_n0.015`
   append "نهاية الدرس" (a Tarteel demo tag the model hallucinates on noise),
   cutting precision to 0.882.
3. Husary at 0.60 tempo degrades hard (recall 0.733) — phoneme stretching
   shifts features out of the model's comfort zone; commit-related.

Note: `summary-before.tsv` is an earlier pass of the same BEFORE engine; four
rows differ slightly (fatihah_t0.60 0.7→1.0, husary n0.015 precision 1→0.882,
husary t0.60 0.8→0.733, q0.10 0.8→0.867). The benchmark's simulated-backlog
timing is not fully deterministic; treat ±1 word on the borderline cases as
noise.

## The experimental change (reverted)

Worker `recognizer-worker.js` (after-state sha256 `e2673a79…`, recorded in
`fixtures-after.json`) replaced the mid-phrase commit mechanism:

- **Dropped the token-timestamp commit.** The old rule cut a long phrase at
  word gaps derived from the *decode's own token timestamps* (≥6 s phrases).
  Hypothesis: on degraded audio the partial decode is late, sparse, or
  returns merged/missing tokens, so usable gaps never exist — the phrase
  keeps growing until the pause endpoint, and the oversized window is what
  drops words (the fatihah_t0.80 failure above). Energy valleys are
  measurable on ANY audio, independent of decode quality.
- **Added an energy-valley commit**: once a phrase reaches
  `commitAfterSeconds` (5 s), scan per-20 ms block RMS for the latest 200 ms
  window whose peak stays under `max(0.0002, noiseFloor×2.2,
  phraseVoiceLevel×0.2)`, between a 1 s lead-in and `phraseLength−0.8 s`
  (the tail always stays uncommitted — it needs right context). Commit the
  prefix as a final, shift the buffer, continue.
- **Forced commit past `forcedCommitSeconds` (12 s)**: if no window meets
  the quiet threshold, take the quietest window by mean energy anyway —
  bounds the decode window for an unbroken slow recitation instead of
  waiting indefinitely for a breath pause.
- **Speech-blip rule**: a short isolated burst of speech-like energy that
  never corroborates shouldn't qualify the phrase machinery (prevents breath
  taps/noise spikes from resetting endpoint clocks or seeding phantom
  phrases). Exact formulation should be re-derived from the reverted diff —
  it is no longer in the tree.

The Dart port (`apps/mobile/lib/phrase_segmenter.dart`), the segmenter tests,
`model-manifest.json` tuning, and `docs/offline-recitation.md` were updated
in step; all of that was reverted with the worker.

## AFTER — experimental engine (`summary-v1.tsv`)

| case | before → after |
|---|---|
| fatihah_t0.60 | 1.0 → 1.0 |
| fatihah_t0.70_q0.10 | **0.7 → 1.0** |
| fatihah_t0.80 | **0.6 → 1.0** |
| all other fatihah/alafasy cases | 1.0 → 1.0 |
| husary112_t0.60 | **0.733 → 0.667** |
| husary112_t0.70_q0.10 | **0.867 → 0.8** |
| husary112_t0.80 | **1.0 → 0.933** |
| husary112_n0.005 | **1.0 → 0.933** recall (نهاية الدرس tail persists) |
| husary112_n0.015 | 0.882 prec → 0.882 prec |

Net: the valley-commit fixes the fatihah slow/quiet misses entirely (0.6/0.7
→ 1.0) but regresses husary on the slowest/noisiest cases by roughly one
word (cuts land mid-word when the valley is ambiguous). The spurious
"نهاية الدرس" noise tail is unchanged — the blip rule did not stop it.

## Standard fixture benchmark

`fixtures-after.json` — the `research/voice-improvement/fixtures/manifest.json`
run under the changed worker: **all 12 scenarios 1.0 recall / 1.0 precision /
0 WER** (Alafasy 112:001–004 + complete, Husary 112:001–004 + complete,
nopause, 112x3_nopause). A matching BEFORE run under the reverted worker was
**not** produced inside this folder — the nearest baseline is
`research/voice-improvement/baseline.json` (older engine sha `9ec3df32`;
normal=1, quiet04=0.5, quiet02=0.3, continuous=0.733), which predates several
later fixes and is not directly comparable. A fresh baseline run is needed
before this change can be claimed neutral on the standard set.

## Reproduce

```sh
# Variants + variant replay (writes variants/, replay/, summary.tsv)
bash research/voice-robustness-2026-09-27/make-variants.sh

# Single variant manually
cd apps/web
node scripts/benchmark-recitation-worker.cjs \
  --wav ../../research/voice-robustness-2026-09-27/variants/fatihah_t0.80.wav \
  --expected 1:1-3 --label fatihah_t0.80 \
  --output ../../research/voice-robustness-2026-09-27/replay/fatihah_t0.80.json

# Standard fixture benchmark
node scripts/benchmark-recitation-worker.cjs \
  --worker public/offline-recitation/recognizer-worker.js \
  --fixtures ../../research/voice-improvement/fixtures/manifest.json \
  --output ../../research/voice-robustness-2026-09-27/fixtures-<tag>.json
```

## Recommendation for any re-brief

Split the change into independently measured steps: (a) energy-valley commit
alone (fixes fatihah slow cases — the strongest result here), (b) the forced
12 s fallback alone, (c) the blip rule alone (no evidence it helped — the
noise tail survived). Each needs a fresh standard-benchmark baseline first,
plus a husary-slow regression check, since v1 traded ~1 word on
`husary112_t0.60`/`q0.10`/`t0.80`/`n0.005`.
