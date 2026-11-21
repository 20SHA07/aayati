# Nemotron 3.5 ASR streaming — first Quran benchmark (2026-11-21)

Model: `onnx-community/nemotron-3.5-asr-streaming-0.6b-onnx-int4` (MIT / NVIDIA Open
Model License, ungated). Cache-aware FastConformer-RNNT, 560 ms chunks,
`lang_id=7` (ar-AR). Not Quran fine-tuned. Files (~790 MB) live in the gitignored
`packages/voice-pack/build/streaming-candidates/nemotron-3.5-int4/`.

Runner: `nemotron-stream.py` (numpy log-mel + onnxruntime 1.30 CPU, 4 threads,
greedy RNNT, chunk-by-chunk). Scoring mirrors `normalize()`/`score()` in
`apps/web/scripts/benchmark-recitation-worker.cjs`. Fixtures: `manifest-all.json`.
Baseline: `after-new-runtime.json` (current engine, no decode bias). Single run.

| Fixture | Current R / P / WER | Nemotron R / P / WER | Nemotron RTF |
|---|---|---|---:|
| 10 studio per-verse + complete | 1 / 1 / 0 (all) | 1 / 1 / 0 on 9; Husary complete 0.933 / 1 / 0.067 | 0.45–1.07 |
| Alafasy_112_nopause | 0.8 / 1 / 0.2 | 1 / 1 / 0 | 3.03 (outlier) |
| Alafasy_112x3_nopause | 0.8 / 1 / 0.2 | 0.911 / 1 / 0.089 | 0.71 |
| diag-ibrahim-0930 (real mic) | 0.938 / 0.734 / 0.361 | 0.948 / 0.829 / 0.216 | 0.91 |
| diag-hud-1515 (real mic) | 0.78 / 0.46 / 0.932 | 0.678 / 0.506 / 0.695 | 0.54 |
| diag-ibrahim-1905 (real mic) | 0.825 / 0.86 / 0.278 | 0.773 / 0.915 / 0.227 | 0.46 |

## Reading

- Accuracy is competitive with the current engine without any Quran fine-tune or
  decode bias: lower WER on all three real-mic recordings (fewer hallucinated
  insertions) and on the nopause cases, at the cost of lower recall on two diags.
  The current engine with bias-40 is still perfect on studio fixtures; Nemotron has
  no hotword biasing here.
- It genuinely streams: words come out per 560 ms chunk (latency ≈ chunk + compute),
  versus ~1.4 s display lag today. Per-word display latency was not measured.
- Cost is the blocker for shipping as-is: RTF 0.45–0.9 on a desktop CPU with 4
  threads (Python loop; one 3.0 outlier unexplained), ~790 MB int4 weights vs the
  current ~200 MB pack. Phones/WASM would need a smaller chunk-cost path or a
  smaller model.
- Unverified: feature extraction is a reimplementation (not checked for parity
  against the HF processor); first-chunk pre-encode cache is zero-filled.

## Round 2 — bias and per-word latency (2026-11-21)

Both engines with the reader's 40-word expected-text bias, all 15 fixtures, run
one after another (never in parallel). Current engine: shipped worker from the
main checkout (1477d77), `--bias 40` (score 1.2) → `current-bias40-all15.json`.
Nemotron: `--bias 40 --bias-score 1.2` / `2.5` → `nemotron-bias40-*.json`;
`nemotron-nobias.json` repeats round 1 (identical transcripts).

| Fixture | Current + bias WER (R / P) | Nemotron no bias | Nemotron + bias 1.2 | Nemotron + bias 2.5 |
|---|---|---|---|---|
| 10 studio | 0 on 8; Husary 112004 0.2, complete 0.067 (insertions) | 0 on 9; Husary complete 0.067 | **0 on all 10** | 0 on all 10 |
| nopause / ×3 | 0.2 / 0.2 | 0 / 0.089 | 0 / 0.089 | 0 / 0.089 |
| ibrahim-0930 | 0.485 (0.969 / 0.667) | 0.216 | 0.227 (0.948 / 0.821) | 0.216 |
| hud-1515 | 1.034 (0.695 / 0.41) | 0.695 | 0.695 (0.695 / 0.512) | 0.678 |
| ibrahim-1905 | 0.485 (0.742 / 0.679) | 0.227 | **0.196** (0.804 / 0.929) | 0.196 |

- Bias helps Nemotron a little (fixes the one studio miss, +3 pts recall on
  ibrahim-1905) without adding insertions. On the current engine the same bias
  feed raises real-mic WER vs its unbiased October run (0.36→0.49, 0.28→0.49)
  through insertions. With bias on both, Nemotron's real-mic WER is less than half.
- Recall is now level: ibrahim-0930 0.969 vs 0.948, hud equal, ibrahim-1905 0.742 vs 0.804.

### Per-word display latency (`latency.py` → `latency.json`)

Ten studio Ikhlas fixtures (60 words). Truth = word end times from
`recitation-segments/{alafasy,husary}.json`. A word counts as shown at the first
result whose transcript covers, in order, every word up to it. Nemotron studio
reruns with audio-time stamps: `nemotron-*-studio.json`.

| | Audio time only (algorithmic) median / p90 / max | With compute on this host median / p90 / max |
|---|---|---|
| Current + bias | 0.23 / 1.01 / 2.01 s | 1.19 / 3.35 / 4.22 s |
| Current, Oct run (no bias) | 0.35 / 1.21 / 1.63 s | 1.73 / 3.03 / 5.56 s |
| Nemotron no bias | 0.43 / 0.73 / 1.39 s | 1.32 / 2.34 / 2.93 s |
| Nemotron + bias 1.2 | 0.43 / 0.72 / 1.39 s | 1.38 / 2.87 / 3.87 s |

- Algorithmically the current engine emits sooner at the median (it re-decodes
  every 200 ms), Nemotron is steadier (560 ms chunks, tighter p90). The real lag in
  both is compute: the host was loaded during these runs — Nemotron RTF 1.0–1.6
  here vs 0.45–0.9 in round 1 for identical output — so "with compute" numbers
  include backlog for both and are not a clean comparison.
- On these short clips Nemotron's tail is shorter (p90 2.3 vs 3.4 s). The
  current engine's cost grows with phrase length (15–22 s backlog on the real-mic
  diags this run); a cache-aware model's per-chunk cost does not, but that only
  pays off once Nemotron itself runs below real time on the target device.

### Verdict

Nemotron + bias is the more accurate engine on every fixture class, most clearly
on real voices. Lag is not yet proven better: it hinges on compute, and this
Python/int4 path is ~1× real time on a desktop. Next gate: speed (sherpa-onnx
online transducer, int8, smaller chunk) measured on an unloaded machine.
