#!/usr/bin/env bash
# Build the sherpa-onnx WebAssembly VAD+ASR runtime WITH offline hotword
# (contextual biasing) support — the vendored runtime was built without it.
#
# Pins: sherpa-onnx v1.12.28 + emsdk 3.1.53 (same emsdk the upstream wasm
# scripts recommend). Outputs land in build/wasm-build/pack/runtime/
# under the worker-expected sherpa-onnx-wasm-main-asr.* names.
#
# Run from Git Bash:  bash packages/voice-pack/scripts/wasm-runtime/build.sh
# or from the repo root:  npm run build:wasm-runtime -w @hifz/voice-pack
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACK_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"                    # packages/voice-pack
BUILD_ROOT="$PACK_DIR/build/wasm-build"
SHERPA_TAG="v1.12.28"
EMSDK_VER="3.1.53"
SHERPA_SRC="$BUILD_ROOT/sherpa-onnx"
BUILD_DIR="$SHERPA_SRC/build-wasm-simd-vad-asr"
OUT_DIR="$BUILD_ROOT/pack/runtime"

say() { echo ""; echo "=== $* ==="; }

# ---------------------------------------------------------------- toolchain
find_python() {
  for c in "${HIFZ_PYTHON:-}" python python3 py; do
    [ -n "$c" ] || continue
    if command -v "$c" >/dev/null 2>&1; then
      if [ "$c" = py ]; then echo "py -3"; else command -v "$c"; fi
      return 0
    fi
  done
  for p in \
    "$PACK_DIR/build/venv/Scripts/python.exe" \
    "$LOCALAPPDATA/Programs/Python/Python313/python.exe" \
    "$LOCALAPPDATA/Programs/Python/Python312/python.exe" \
    "$LOCALAPPDATA/Programs/Python/Python311/python.exe"; do
    [ -x "$p" ] && { echo "$p"; return 0; }
  done
  return 1
}

PY="$(find_python)" || { echo "ERROR: no python found (set HIFZ_PYTHON)"; exit 1; }
PY_BIN="$(dirname "$PY")"
say "python: $PY"

# --- emsdk ------------------------------------------------------------------
if [ ! -d "$BUILD_ROOT/emsdk" ]; then
  say "cloning emsdk"
  mkdir -p "$BUILD_ROOT"
  git clone --depth 1 https://github.com/emscripten-core/emsdk "$BUILD_ROOT/emsdk"
fi
cd "$BUILD_ROOT/emsdk"
# emsdk + emscripten .bat wrappers exec 'python' from PATH / EMSDK_PYTHON.
export EMSDK_PYTHON="$PY"
export PATH="$PY_BIN:$PATH"
if [ ! -x upstream/emscripten/emcc.bat ] || ! grep -q "$EMSDK_VER" upstream/emscripten/emscripten-version.txt 2>/dev/null; then
  say "emsdk install + activate $EMSDK_VER"
  ./emsdk install "$EMSDK_VER"
  ./emsdk activate "$EMSDK_VER"
fi
# emsdk_env.sh puts emscripten + bundled node/python on PATH.
source ./emsdk_env.sh >/dev/null
export PATH="$PY_BIN:$BUILD_ROOT/venv/Scripts:$PATH"
emcc --version | head -1

# --- cmake + ninja (pip, no admin) -------------------------------------------
if [ ! -x "$PACK_DIR/build/venv/Scripts/cmake.exe" ]; then
  say "installing cmake+ninja into the voice-pack venv"
  if [ ! -x "$PACK_DIR/build/venv/Scripts/python.exe" ]; then
    "$PY" -m venv "$PACK_DIR/build/venv"
  fi
  "$PACK_DIR/build/venv/Scripts/python.exe" -m pip install --quiet cmake ninja
fi
export PATH="$PACK_DIR/build/venv/Scripts:$PACK_DIR/build/venv/Lib/site-packages/cmake/data/bin:$PATH"
cmake --version | head -1
ninja --version

# --- Device Guard workaround --------------------------------------------------
# Some Windows Application Control policies block emsdk's upstream/bin
# llvm-ar.exe / llvm-ranlib.exe (WinError 4551) while permitting the Android
# NDK's installed LLVM tools. Use those directly for archive commands
# (override the install directory via HIFZ_LLVM_BIN).
ARCHIVE_ARGS=()
if ! "$BUILD_ROOT/emsdk/upstream/bin/llvm-ar.exe" --version >/dev/null 2>&1; then
  LLVM_BIN="${HIFZ_LLVM_BIN:-}"
  if [ -z "$LLVM_BIN" ]; then
    for d in "${ANDROID_HOME:-$LOCALAPPDATA/../../Android/Sdk}"/ndk/*/toolchains/llvm/prebuilt/windows-x86_64/bin; do
      [ -x "$d/llvm-ar.exe" ] && LLVM_BIN="$d" && break
    done
  fi
  [ -n "$LLVM_BIN" ] || { echo "ERROR: emsdk llvm-ar blocked and no NDK llvm found (set HIFZ_LLVM_BIN)"; exit 1; }
  say "using Android LLVM archive tools at $LLVM_BIN"
  # Executable policies can depend on the install path: invoke the installed
  # tools directly rather than copying them into the emsdk directory.
  NATIVE_AR="$(cygpath -m "$LLVM_BIN/llvm-ar.exe")"
  NATIVE_RANLIB="$(cygpath -m "$LLVM_BIN/llvm-ranlib.exe")"
  ARCHIVE_ARGS=(
    "-DCMAKE_C_ARCHIVE_CREATE=<CMAKE_COMMAND> -E rm -f <TARGET>;\"$NATIVE_AR\" qc <TARGET> <LINK_FLAGS> <OBJECTS>"
    "-DCMAKE_C_ARCHIVE_FINISH=\"$NATIVE_RANLIB\" <TARGET>"
    "-DCMAKE_CXX_ARCHIVE_CREATE=<CMAKE_COMMAND> -E rm -f <TARGET>;\"$NATIVE_AR\" qc <TARGET> <LINK_FLAGS> <OBJECTS>"
    "-DCMAKE_CXX_ARCHIVE_FINISH=\"$NATIVE_RANLIB\" <TARGET>"
  )
fi

# ---------------------------------------------------------------- source
if [ -d "$SHERPA_SRC" ]; then
  say "removing previous sherpa-onnx checkout (clean rebuild)"
  rm -rf "$SHERPA_SRC"
fi
say "cloning sherpa-onnx $SHERPA_TAG"
git clone --depth 1 --branch "$SHERPA_TAG" https://github.com/k2-fsa/sherpa-onnx "$SHERPA_SRC"
cd "$SHERPA_SRC"

say "applying wasm patches"
git apply "$SCRIPT_DIR/patches/vad-asr-cmakelists.patch"
git apply "$SCRIPT_DIR/patches/nemo-shared-decoders.patch"

# ---------------------------------------------------------------- configure
say "cmake configure"
export SHERPA_ONNX_IS_USING_BUILD_WASM_SH=ON
export EMSCRIPTEN="$BUILD_ROOT/emsdk/upstream/emscripten"
mkdir -p "$BUILD_DIR"
cd "$BUILD_DIR"
cmake -G Ninja \
  "${ARCHIVE_ARGS[@]}" \
  -DCMAKE_INSTALL_PREFIX=./install \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_TOOLCHAIN_FILE="$EMSCRIPTEN/cmake/Modules/Platform/Emscripten.cmake" \
  -DSHERPA_ONNX_ENABLE_PYTHON=OFF \
  -DSHERPA_ONNX_ENABLE_TESTS=OFF \
  -DSHERPA_ONNX_ENABLE_CHECK=OFF \
  -DBUILD_SHARED_LIBS=OFF \
  -DSHERPA_ONNX_ENABLE_PORTAUDIO=OFF \
  -DSHERPA_ONNX_ENABLE_JNI=OFF \
  -DSHERPA_ONNX_ENABLE_TTS=OFF \
  -DSHERPA_ONNX_ENABLE_C_API=ON \
  -DSHERPA_ONNX_ENABLE_WEBSOCKET=OFF \
  -DSHERPA_ONNX_ENABLE_GPU=OFF \
  -DSHERPA_ONNX_ENABLE_WASM=ON \
  -DSHERPA_ONNX_ENABLE_WASM_VAD_ASR=ON \
  -DSHERPA_ONNX_ENABLE_BINARY=OFF \
  -DSHERPA_ONNX_LINK_LIBSTDCPP_STATICALLY=OFF \
  ..

# ---------------------------------------------------------------- dep patch
# simple-sentencepiece is FetchContent'd during configure: patch AFTER.
SSP_SRC="$BUILD_DIR/_deps/simple-sentencepiece-src"
if [ -d "$SSP_SRC" ]; then
  say "patching simple-sentencepiece (__EMSCRIPTEN__ thread-pool fix)"
  (cd "$SSP_SRC" && patch -p1 --forward < "$SCRIPT_DIR/patches/ssentencepiece-emscripten-threadpool.patch")
else
  echo "WARNING: $SSP_SRC not populated — hotword path may abort at runtime"
fi

# ---------------------------------------------------------------- build
say "ninja build"
ninja -j"$(nproc 2>/dev/null || echo 4)"
ninja install

# ---------------------------------------------------------------- collect
say "collecting runtime artifacts -> $OUT_DIR"
mkdir -p "$OUT_DIR"
cp -fv "$BUILD_DIR/bin/sherpa-onnx-wasm-main-vad-asr.js"   "$OUT_DIR/sherpa-onnx-wasm-main-asr.js"
cp -fv "$BUILD_DIR/bin/sherpa-onnx-wasm-main-vad-asr.wasm" "$OUT_DIR/sherpa-onnx-wasm-main-asr.wasm"
cp -fv "$SHERPA_SRC/wasm/asr/sherpa-onnx-asr.js"           "$OUT_DIR/sherpa-onnx-asr.js"
cp -fv "$SHERPA_SRC/wasm/vad/sherpa-onnx-vad.js"           "$OUT_DIR/sherpa-onnx-vad.js"

say "verifying hotword code is present"
# Export names are minified inside the .wasm (e.g. wasmExports["S"]); the
# real name only appears in the JS glue's Module["_SherpaOnnx..."] binding.
if ! grep -q "SherpaOnnxCreateOfflineStreamWithHotwords" "$OUT_DIR/sherpa-onnx-wasm-main-asr.js"; then
  echo "ERROR: hotword export missing from built wasm glue"; exit 1
fi
if ! grep -q "ContextGraph" "$OUT_DIR/sherpa-onnx-wasm-main-asr.wasm"; then
  echo "ERROR: ContextGraph (hotword decode) missing from built wasm"; exit 1
fi
echo "hotword export + ContextGraph: present"
ls -lh "$OUT_DIR"
say "DONE"
