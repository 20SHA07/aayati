# wasm-runtime — custom sherpa-onnx WASM build

Builds the offline VAD+ASR WebAssembly runtime **with contextual hotword
(biasing) support**. The vendored runtime
(`offline-recitation/runtime/sherpa-onnx-wasm-main-asr.wasm`, ~v1.12.15, from
the k2-fsa HF space) contains no hotword code — `hotwordsFile`/`hotwordsBuf`
aborted recognizer creation, and the per-stream
`SherpaOnnxCreateOfflineStreamWithHotwords` export was missing entirely.

## Usage

```sh
npm run build:wasm-runtime -w @hifz/voice-pack
# or directly
bash packages/voice-pack/scripts/wasm-runtime/build.sh
```

Requires Git Bash on Windows. Everything lives under
`packages/voice-pack/build/wasm-build/` (gitignored). The script always does a
clean `git clone --depth 1 --branch v1.12.28` of sherpa-onnx; emsdk and the
venv are reused when present.

Pins: sherpa-onnx **v1.12.28**, emsdk **3.1.53** (the version upstream's own
`build-wasm-simd-*.sh` scripts recommend), pip `cmake` + `ninja`.

## What the patches do

- `patches/vad-asr-cmakelists.patch` — applied to the sherpa-onnx checkout:
  - removes the mandatory `wasm/vad-asr/assets/{silero_vad.onnx,tokens.txt}`
    existence check and the `--preload-file` flag (the worker writes model
    files into MEMFS itself; no `.data` file is produced or needed);
  - adds `_SherpaOnnxCreateOfflineStreamWithHotwords` and
    `_SherpaOnnxOfflineRecognizerSetConfig` to `EXPORTED_FUNCTIONS`.
- `patches/ssentencepiece-emscripten-threadpool.patch` — applied to the
  FetchContent'd `simple-sentencepiece` source **after** `cmake` configure
  (the dep does not exist before configure populates `_deps/`). Skips the
  `ThreadPool` construction under `__EMSCRIPTEN__`; `std::thread` spawn is
  unsupported in this wasm build and was the root cause of the
  `Aborted()` crash when loading `bpe.vocab` for hotwords. The single-string
  `Encode` path used by `EncodeHotwords` never touches the pool.

## Windows notes

- **Device Guard / Application Control**: emsdk's `upstream/bin/llvm-ar.exe`
  and `llvm-ranlib.exe` may be blocked (`OSError: [WinError 4551] An
  Application Control policy has blocked this file`). The build script
  test-runs `llvm-ar` and, if it fails, uses archive commands pointing directly
  to the installed Android NDK tools from
  `$ANDROID_HOME/ndk/<ver>/toolchains/llvm/prebuilt/windows-x86_64/bin`.
  Override the source dir with `HIFZ_LLVM_BIN` if your NDK lives elsewhere.
- **python**: emscripten `.bat` wrappers exec `python` from PATH /
  `$EMSDK_PYTHON`. The script sets `EMSDK_PYTHON` to the first of
  `$HIFZ_PYTHON`, `python`, `python3`, the voice-pack `build/venv` python, or
  a standard `%LOCALAPPDATA%\Programs\Python` install.
- The emscripten cache (`emsdk/upstream/emscripten/cache`) is reused between
  builds — first build is slower while it compiles the sysroot libs.

## Outputs

`build/wasm-build/pack/runtime/`:

| file | source | note |
|---|---|---|
| `sherpa-onnx-wasm-main-asr.js` | `build-*/bin/*-vad-asr.js` | renamed — the worker requests the `-asr` name |
| `sherpa-onnx-wasm-main-asr.wasm` | `build-*/bin/*-vad-asr.wasm` | renamed; ~11.7 MB |
| `sherpa-onnx-asr.js` | `wasm/asr/` | JS API wrapper (OfflineRecognizer etc.) |
| `sherpa-onnx-vad.js` | `wasm/vad/` | VAD wrapper |

The build verifies the wasm contains `SherpaOnnxCreateOfflineStreamWithHotwords`
and `ContextGraph` before finishing.

To use with the benchmark harness, assemble a pack dir (model files +
`model-manifest.json` + this `runtime/`) and pass `--pack <dir>` —
`apps/web/scripts/benchmark-recitation-worker.cjs` overrides pack assets by
relative path. See `research/voice-improvement/model-experiments/` for the
experiment packs used.

## Shared-model decoder experiment

`nemo-shared-decoders.patch` adds `greedy_search_with_hotwords` to the NeMo
offline transducer implementation. Plain streams use a greedy decoder; streams
with context graphs use the existing beam decoder. Both hold the same model
pointer, so the encoder/decoder/joiner ONNX sessions are not duplicated. The
worker opts into this mode only for a manifest declaring
`recognitionDecoder: "greedy-with-context-verification-v1"`; default packs use
`greedy-v1`. Contextual verification remains experimental because it did not
improve the supplied recording's canonical tracking score.
