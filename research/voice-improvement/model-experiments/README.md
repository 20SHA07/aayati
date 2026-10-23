# Model experiments — int8 quantization + biased beam search

Benchmark set: 12 reciter fixtures (`../manifest-all.json`, merged fixtures +
3 diagnostic WAVs under `wavs/`) run through the actual worker + vendored WASM
via `apps/web/scripts/benchmark-recitation-worker.cjs` (new `--pack <dir>`
option overrides model files + manifest without touching the shipped pack).

"Confirmed" = words confirmed after replaying the worker's full result stream
through `QuranTranscriptAligner` (`tmp-shots/align-bench.mjs`), not raw
coverage; raw `canonicalWordCoverage` is shown for reference.

## Track A — int8 dynamic quantization (encoder only, decoder/joiner fp32)

Sizes: fp32 encoder 458.6 MB -> QUInt8/QInt8 174.3 MB (-62%).
The ORT-wasm 1.17.1 runtime loads both int8 graphs and decodes normally
(no MatMulInteger/DynamicQuantizeLinear rejection). MatMul+Gemm produces
bit-identical output to MatMul-only (encoder has zero Gemm ops; top ops:
MatMul 205, Add 267, Constant 1236) — skipped.

| scenario | base med | quint8 med | qint8 med | base p90 | quint8 p90 | qint8 p90 | base conf/iss | quint8 conf/iss | qint8 conf/iss |
|---|---|---|---|---|---|---|---|---|---|
| diag-ibrahim-0930 | 1513 | 1430 | **1054** | 3036 | 3053 | 2400 | 97 / 0 | 97 / 0 | 97 / 1 extra |
| diag-hud-1515 | 2395 | 2417 | 2241 | 3478 | 3076 | 3040 | 50 / 0 | 50 / 0 | 50 / 0 |
| diag-ibrahim-1905 | 2449 | 2253 | 2102 | 3253 | 2848 | 2601 | 86 / 1 extra | 86 / 0 | 86 / 0 |
| all-fixture decodes | 1561 | 1381 | 1114 | — | — | — | identical | identical | identical |
| pooled diag decodes | 2159 | 1912 | 1668 | — | — | — | | | |

- QUInt8: -11% pooled diag median, -12% overall. Accuracy: no confirmed words
  lost anywhere; the baseline's 1 `extra` on 1905 disappears.
- QInt8: -23% pooled diag median, -29% overall (ibrahim-0930 -30%); small
  decodes -40-50%. Accuracy: gains 1 `extra` (الذين at 14:21:7) on 0930.
- Neither clears ">=25% faster on diagnostics" cleanly; QInt8 is the better
  latency candidate but gains one issue. Both verified loadable in wasm.

## Track B — Quran-vocabulary biased beam search

- `beam/tokenizer.model` extracted from `streaming_v11_epoch7.nemo`;
  `bpe.vocab` (1024 pieces + scores) verified 1:1 against `models/tokens.txt`
  (tokens.txt has one extra trailing line).
- `beam/hotwords.txt`: 21,211 distinct reference word forms from
  `quran-reference-v1.json`.
- **Blocker:** hotwords are not supported by this vendored ORT-wasm sherpa
  build — `sherpa-onnx-wasm-main-asr.wasm` contains zero hotword code.
  `hotwordsFile` and `hotwordsBuf` both abort recognizer creation:
  `Aborted(). Build with -sASSERTIONS for more info.` (reproduced with a
  2-line file, so size is not the cause). `modified_beam_search` itself and
  `modelingUnit:'bpe'`+`bpeVocab` each work fine alone.
- Beam-only control (`modified_beam_search`, maxActivePaths 4, no hotwords):

| scenario | base med | beam med | base conf | beam conf | notes |
|---|---|---|---|---|---|
| diag-ibrahim-0930 | 1513 | 2779 | 97 | 97 | equal |
| diag-hud-1515 | 2395 | 5229 | 50 | 46 | beam merges أقلعي into سماءي; -4 conf |
| diag-ibrahim-1905 | 2449 | 4300 | 86 | 85 | +1 skipped issue |

  ~2x slower, neutral-to-worse accuracy. Without hotwords, beam fails hard.
  1905's max decode (53 s) is a machine-sleep artifact in the report JSON.

## Track C — confusion-aware near-match (implemented, shipped code)

See diff: `recitation-alignment.ts` (+`confusionDistance`, `knownWords`
option), mirrored `alignment.dart`, wired in `reader.tsx` and
`session_controller.dart`. Hud diagnostic: 49 -> 50 confirmed, 0 issues.
All three replays 0 issues.

## Artifacts

- `baseline.json`, `int8/quint8-matmul.json`, `int8/qint8-matmul.json`,
  `beam/beam-control.json` — full benchmark reports (decodes, transcripts).
- `int8/models/encoder-{quint8,qint8}-matmul.onnx`,
  `int8/pack-{quint8,qint8}-matmul/` — pack dirs usable via `--pack`.
- `beam/{tokenizer.model,bpe.vocab,hotwords.txt,pack/,worker-*.js}` —
  beam/hotword harness for when a hotwords-capable wasm lands.
- `quantize.py`, `../manifest-all.json`, `wavs/` — inputs.
