# Building and checking the local voice pack

The app has no speech-service API key or model package dependency. The pack
lives in `packages/voice-pack/offline-recitation/` and the web app mirrors it
into `public/offline-recitation` (see `apps/web/scripts/sync-shared-assets.mjs`);
the web-specific `recognizer-worker.js` is tracked under `apps/web/public/`.

From `packages/voice-pack`, in a dedicated Python environment if rebuilding:

```sh
python -m pip install -r scripts/offline-recitation-requirements.txt
python scripts/offline-recitation-download.py
python scripts/offline-recitation-sample.py
python scripts/offline-recitation-smoke.py
```

And from `apps/web`, after syncing shared assets (`npm run pretest`):

```sh
node scripts/offline-recitation-wasm-smoke.cjs
node --expose-gc scripts/offline-recitation-worker-smoke.cjs
```

The WASM runtime is built locally, not downloaded:

```sh
npm run build:wasm-runtime   # Git Bash; sherpa-onnx v1.12.28 + emsdk 3.1.53
# then copy build/wasm-build/pack/runtime/* into offline-recitation/runtime/
```

See `scripts/wasm-runtime/README.md` for the pinned toolchain, patches and
Windows workarounds. `offline-recitation-download.py` refuses to run until
`offline-recitation/runtime/` holds the locally-built files; it pins the model
commit, verifies known model hashes, retains licenses, then runs
`offline-recitation-prepare.py`.
Preparation stores an upstream encoder backup under `build/` (gitignored),
converts only the inference graph interface, then applies a deterministic
dynamic int8 quantization (`QUInt8`, MatMul ops only) to the converted encoder
before writing the checksum manifest — the converted fp32 encoder is kept under
`build/` and its hash is recorded in the manifest's `quantization` field.
Rerunning it starts from the pinned upstream backup, never an already converted
graph. Keep that backup when moving an existing build; a fresh download recreates
it from the original pinned model.

The conversion freezes empty cache inputs, exposes complete encoder output, removes
the first 160ms cache-history trim, and rewrites Boolean triangular masks into an
equivalent operator form supported by the pinned WASM. Trained weights and regular
attention bounds remain unchanged. NeMo feature normalization is performed by the
offline recognizer. The engine is deliberately **whole-phrase inference with
cumulative partials**, not low-latency cache streaming.

The smoke scripts recognize the actual PCM fixture; expected text appears only
in test assertions, never in the worker or model input. They also check that two
and eight seconds of silence produce no text. The Node test executes the exact
vendored WASM. The worker harness executes the unchanged worker source inside a
Node VM, checks fresh initialization with every network fetch disabled and cached
assets available, corrupt-cache rejection, stale sessions, invalid PCM, sample
results, silence, stop ordering, and removal limited to the app's voice caches.
These tests do not replace browser testing of download progress, storage,
cancel/retry, sample playback, microphone permission, or offline reload.

The optional sample is an attributed test recording. See the public `NOTICE.md`
for sources and rights. Additional native diagnostic records under the build
directory cover Surah Al-Ikhlas, two reciters, and short-prefix errors. These
diagnostics are not an accuracy benchmark or a claim of phone performance.

The worker consumes only mono 16kHz `Float32Array` PCM. It rejects non-finite values,
bounds each input to 12 seconds and each phrase to 30 seconds, returns an audio
sequence acknowledgement after handling the input, and never uploads audio.
Partials may predict words early or revise them; clients must treat them as
provisional. Even final recognition can contain mistakes.

Cache Storage uses `hifz-offline-recitation-bootstrap` plus a versioned pack cache.
The worker supports `clear-cache`; `dispose` closes the worker. App code should
terminate a worker to cancel a currently synchronous WASM inference immediately.
