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

## Track B unblocked — custom sherpa-onnx WASM with hotwords (2026-10-23)

### Build

- Toolchain: emscripten **3.1.53** (`packages/voice-pack/build/wasm-build/emsdk`),
  pip cmake **4.4.4**, ninja **1.13.2**, Git Bash.
- Source: sherpa-onnx **v1.12.28** (`86d3d00`); shipped runtime was ~v1.12.15.
- Build: `build-wasm-simd-vad-asr` variant, `SHERPA_ONNX_ENABLE_WASM_VAD_ASR=ON`,
  C API on, SIMD on. `wasm/vad-asr/CMakeLists.txt` edited in scratch to drop the
  mandatory `assets/` check + `--preload-file` (worker writes models into MEMFS;
  no `.data` shipped).
- Windows fix: emsdk's `llvm-ar`/`llvm-ranlib` are blocked by Device Guard —
  substituted Android NDK 28.2's LLVM 19 tools.
- **Root cause of the hotword abort** (was: `Aborted()` at recognizer create):
  `ssentencepiece::Ssentencepiece` constructed a `ThreadPool` with
  `hardware_concurrency()` threads — unsupported under Emscripten. Patched
  `_deps/simple-sentencepiece-src/.../ssentencepiece.h` in the build tree to
  skip `pool_` under `__EMSCRIPTEN__` (single-string `Encode` path used by
  `EncodeHotwords` never uses the pool). NOTE: the dep is re-fetched on a fresh
  build — the patch must be re-applied.
- Scratch-only diagnostic breadcrumbs (`DBG` prints to stderr) remain in the
  build tree: `c-api.cc`, `offline-recognizer-impl.cc`,
  `offline-recognizer-transducer-impl.h`, `-nemo-impl.h`, `utils.cc`.

### Artifacts (`wasm-build/`)

- `pack/runtime/sherpa-onnx-wasm-main-asr.{js,wasm}` — glue 118,130 B,
  wasm **11,727,168 B** (shipped: ~7.4 MB), renamed from `-vad-asr` output
  names. `pack/model-manifest.json` hashes refreshed; models are the shipped
  QUInt8 pack + `models/bpe.vocab` + `models/hotwords.txt` (MEMFS files).
- Hotword code verified in binary: `ContextGraph`, `EncodeHotwords`×2,
  `SherpaOnnxCreateOfflineStreamWithHotwords`, `hotwords`×15 string hits.
- Export diff vs shipped wasm: **+`_SherpaOnnxCreateOfflineStreamWithHotwords`,
  +`_SherpaOnnxOfflineRecognizerSetConfig`** (the latter makes the JS
  `recognizer.setConfig()` actually callable — it's stubbed-but-missing in the
  shipped wasm).

### Smoke

- Greedy: recognizer loads, full 15-file parity run clean — hud 50/0
  identical to shipped.
- Beam + 21,211-word hotwords: `DBG` trace shows `encoded 21211`, context
  graph built, recognizer created — **no abort**. Track B blocker resolved.

### Benchmark matrix (15-file set; conf/issues via aligner replay)

| config | 0930 conf/iss | hud conf/iss | 1905 conf/iss | diag decode med vs wasm-greedy |
|---|---|---|---|---|
| shipped greedy (baseline) | 97/0 | 50/0 | 86/0 | 1.00x |
| **custom wasm greedy** | 97/0 | 50/0 | 86/0 | **~0.85x (faster!)** |
| beam2 no hotwords | 97/0 | 50/0 | 86/0 | ~1.35x |
| beam2 hw 1.0 | 97/0 | 49/**1** (`اخذي`) | 69/**8** (`الا`×8 loop) | ~1.3x |
| beam2 hw 1.5 | 96/1 | 34/**17** (`وقيل`×16 loop) | DNF 35min+ | ~1.5x |
| beam4 hw 1.5 | — | DNF 55min+ | — | pathological |
| beam2 hw 2.0 | — | 11 fixtures only, then pathological | — | pathological |

- **beam2-no-hotwords**: accuracy identical to greedy on all diags
  (97/50/86, 0 issues), ~35-45% slower. Not justified on its own.
- **Whole-vocabulary hotwords regress**: the 21k-word context graph causes
  (a) repetition degeneration — `وقيل` repeated 16x on hud, `الا` repeated 8x
  on 1905; (b) wrong-word pulls — hud 11:44:6 heard `اخذي` (still flagged
  `different`; greedy/beam heard `اخرعي` which Track C confirms);
  (c) pathological decode time at score >= 1.5 on long utterances.
- **One real win**: `Alafasy_112x3_nopause` (repeated surah) goes 12 conf/3
  issues → **15 conf / 0 issues** at every hotword score — biasing helps
  exactly where the model loses its place on repetition.
- `فاستجبتم` (1905) is correct in greedy + beam2-control; lost under hw10.

### Per-stream hotwords — feasibility: YES, promising

`SherpaOnnxCreateOfflineStreamWithHotwords(recognizer, const char* hotwords)`
IS exported by the new wasm; the shipped `sherpa-onnx-asr.js` wrapper just
lacks a JS binding (would need ~10 lines: stringToUTF8 ptr + call). A small
per-stream graph of **expected next words** (e.g. the 20-40 words ahead of
the aligned position) would avoid the whole-vocabulary degeneration and cost
— the right design for our use case. Not implemented; needs the custom
runtime shipped first.

### Verdict

Custom runtime works and is faster at greedy than shipped, but whole-vocab
hotwords are a net regression — do NOT ship that config. Options forward:
(1) ship custom runtime for the greedy speedup alone, (2) pursue per-stream
expected-word hotwords, (3) beam2 as-is adds cost for no accuracy gain.

## Reproducible runtime build (packages/voice-pack/scripts/wasm-runtime/)

- `build.sh` — Git Bash; pins sherpa-onnx v1.12.28 + emsdk 3.1.53; installs
  emsdk + pip cmake/ninja into `packages/voice-pack/build/` if missing;
  applies `patches/` via `git apply`; builds vad-asr SIMD with no asset
  preload; collects into `build/wasm-build/pack/runtime/`; verifies the
  hotword export in the JS glue and ContextGraph in the wasm.
- `patches/`: `vad-asr-cmakelists.patch` (export `_SherpaOnnxCreateOfflineStreamWithHotwords`
  + `_SherpaOnnxOfflineRecognizerSetConfig`, drop mandatory assets+preload),
  `ssentencepiece-emscripten-threadpool.patch` (`__EMSCRIPTEN__` thread-pool guard — the
  original hotword abort), applied to the FetchContent-populated dep.
- Windows workaround documented in `scripts/wasm-runtime/README.md`:
  Device Guard blocks emsdk llvm-ar/llvm-ranlib → NDK 28.2 LLVM tools via
  `CMAKE_AR`/`CMAKE_RANLIB` + PATH shims.
- From-clean run (deleted sherpa-onnx checkout, kept emsdk): full 238-step
  build + install + collect succeeded; artifacts
  `sherpa-onnx-wasm-main-asr.wasm` 11,723,387 B / glue 90,847 B.
  Verified: worker smoke passes 11 checks on the clean artifacts.
- npm script: `npm run build:wasm-runtime -w @hifz/voice-pack`.

## Per-stream expected-word biasing (experiment)

New wrapper binding (experiment pack's `sherpa-onnx-asr.js` only):
`createStreamWithHotwords(hotwords)` -> `_SherpaOnnxCreateOfflineStreamWithHotwords`,
UTF8 malloc/free, phrases '/'-separated. Scratch worker
`model-experiments/beam/worker-beam2-bias.js`: beam2 + bpe, no global
hotwordsFile, `bias` message -> `createStreamWithHotwords` per decode;
harness `--bias <window> --bias-score <S>` feeds the next N canonical words
from the manifest's expected range (dedup), updated after each final.

Matrix (15 files, aligner replay conf/issues, decode med ms):

| config | 0930 | hud | 1905 | 112np | 112x3 | diag med |
|---|---|---|---|---|---|---|
| custom greedy | 97/0 | 50/0 | 86/0 | 15/0 | 15/0 | 1206/2025/2027 |
| beam2 ctrl | 97/0 | 50/0 | 86/0 | 15/0 | 12/3 | 1657/2986/2918 |
| bias40 s0.8 | 97/0 | 49/1 | 84/2 | 15/0 | 15/0 | 1773/3064/2845 |
| bias40 s1.2 | 96/1 | 49/1 | 84/2 | 15/0 | 15/0 | 1714/3102/3015 |
| bias40 s1.6 | 91/7 | 50/0 | 77/9 | 15/0 | 15/0 | 1907/3281/2947 |
| bias15 s0.8 | 97/0 | 49/1 | 86/0 | 15/0 | 15/0 | 1800/3176/2941 |

- Reports: `wasm-build/bias40-s{0.8,1.2,1.6}.json`, `bias15-s0.8.json`;
  controls `wasm-greedy-parity.json`, `wasm-beam2-control.json`.
- Max decode wall anywhere ~4.1 s — no pathological decode under per-stream
  bias (context graph ~15-40 phrases vs 21,211).
- What bias does: pulls the stream toward canonical text — recovered words
  greedy dropped (`+قَالَ` verse-initial, `جيد->جديد`, `ودرزوا->وبرزوا`,
  `فلا تلوموني`), better vocalization, raw matched 45/45 on 112x3; but it
  also attracts near-miss biased forms (`جبل->جبله` flag on hud at all
  windows/scores tried) and over-bias (s1.6) reintroduces loops (`الا`x6
  skip block on 1905, 14:20 skip block on 0930).
- Verdict vs acceptance: best config (w15 s0.8) = greedy parity on 14/15
  files, one `different` on hud; decode med +45-57% vs greedy (~beam2
  cost). Fixes beam2's own 112x3 regression but beats greedy nowhere under
  the aligner. Recommendation: not a clean ship; the mechanism (canonical
  pull helps dropped-word cases, hurts near-miss/reciter-deviation cases)
  suggests bias should be gated to low-confidence windows only, or used
  only at find-my-place where expected-position certainty is high.
