# hifz_mobile

Flutter vertical slice of the on-device recitation engine. One screen:
download/verify the voice pack, stream microphone audio through the same
adaptive phrase segmentation as the web worker, and show partial/final
transcripts from sherpa-onnx's `OfflineRecognizer` (NeMo transducer).

## Prerequisites

- Flutter stable (3.47.x), Android SDK 36 + build-tools 36, JDK 17.
- The web dev server serves the voice pack: from the repo root run
  `npm run dev` (it listens on :3000 and serves
  `packages/voice-pack/offline-recitation/` mirrored at
  `/offline-recitation/`).

## Running on a phone over LAN

The app reads `VOICE_PACK_URL` at compile time (default
`http://10.0.2.2:3000/offline-recitation/`, the Android emulator loopback).
For a physical phone on the same network as the dev machine:

```sh
flutter run --dart-define=VOICE_PACK_URL=http://<dev-machine-lan-ip>:3000/offline-recitation/
```

or a one-off install:

```sh
flutter build apk --debug \
  --dart-define=VOICE_PACK_URL=http://<dev-machine-lan-ip>:3000/offline-recitation/
flutter install
```

Note: `vinext dev` binds to all interfaces by default; if the phone cannot
reach the pack URL, check the Windows firewall allows inbound :3000.

Cleartext HTTP on a local network requires the debug manifest's
`usesCleartextTraffic` (already set by `flutter create` for debug builds) —
if a future release build is attempted, pack hosting must move to HTTPS or a
network-security-config exception added.

## What works

- Manifest fetch + validation against `model-manifest.json` (same path/size/
  SHA-256 rules as the web worker), download with progress, integrity check,
  skip-already-verified.
- `OfflineRecognizer` (nemo_transducer, greedy search, 80-dim fbank @16 kHz,
  2 threads) on the same three .onnx files + tokens.txt as the web pack.
- Mic capture via `record` (PCM16, 16 kHz, mono, AEC/NS/AGC off), phrase
  segmentation ported 1:1 from `recognizer-worker.js` (20 ms energy blocks,
  adaptive noise floor, 640 ms endpoint / 280 ms long-phrase valley after 4 s,
  30 s cap, partial decode ≥0.8 s scaled by 2.5× last inference).
- "Test with sample" fetches `sample.wav` and transcribes it — expected
  Al-Fatihah 1:1–1:3.

## Not yet

- Word-level alignment/locating (`@hifz/recitation-core` is TS-only for now).
- Quran page UI, sessions, practice — this app is recognition plumbing only.
- iOS build (Info.plist is prepared; only Android was verified).
- Streaming `OnlineRecognizer` — pending the native/WASM streaming PoC.

## Tests

```sh
flutter test       # phrase-segmentation ports + widget smoke
flutter analyze    # clean
```
