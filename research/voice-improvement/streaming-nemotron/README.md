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
