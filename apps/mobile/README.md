# hifz_mobile

Flutter vertical slice of the on-device recitation engine. A Madani Mushaf
reader screen follows recitation word-by-word (QCF page fonts, tentative/
confirmed/hold/issue word states), backed by the same phrase segmentation
as the web worker; a pack-download/settings screen holds the voice-pack
download and the bundled sample.wav smoke test.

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
  2 threads) on the same three .onnx files + tokens.txt as the web pack,
  plus `silero_vad.onnx` (downloaded as part of the pack).
- Mic capture via `record` (PCM16, 16 kHz, mono, AEC/NS/AGC off), phrase
  segmentation ported 1:1 from `recognizer-worker.js` (20 ms energy blocks,
  adaptive noise floor, 640 ms endpoint / 280 ms long-phrase valley after 4 s,
  30 s cap, partial decode ≥0.8 s scaled by 2.5× last inference). As in the
  web worker: Silero VAD augments onset/endpoint decisions (energy still
  drives the pause clock, VAD vetoes only the short-phrase endpoint),
  VAD-only onsets are level-guarded against the session voice level
  (`vad-rescue-rejected`), and ≥6 s phrases commit at proven word gaps from
  token timestamps (`commit`).
- Madani Mushaf page rendering from bundled `quran_data` assets — 15-line
  RTL pages in the per-page QCF fonts, per-word recitation state colours,
  page swipe, tap-to-set start word, auto page advance. The mushaf script is
  pluggable via `assets/mushaf-manifest.json` (glyph scripts = per-page fonts,
  text scripts = one shared font + Unicode words); the pack screen has a
  script selector, persisted in app documents.
- `SessionController` driving the Dart `recitation_core` locator → lock →
  replay → aligner flow exactly like the web `receiveTranscript`.
- "Test with sample" fetches `sample.wav` and transcribes it — expected
  Al-Fatihah 1:1–1:3.

## Not yet

- Session persistence/journal, diagnostics export, raw-microphone toggle.
- iOS build (Info.plist is prepared; only Android was verified).
- Streaming `OnlineRecognizer` — the PoC checkpoint does not stream; the
  whole-phrase offline model remains the production path.

## Tests

```sh
flutter test       # phrase-segmentation ports + widget smoke
flutter analyze    # clean
```
