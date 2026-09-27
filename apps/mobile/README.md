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

## Translation & tafsir downloads

The translation (~256 MB) and tafsir (~200 MB) corpora are too large to
bundle. In dev they are served by the same web dev server — `npm run dev`
exposes them at `/translations/` and `/tafsir/` via the `hifz-quran-resources`
Vite plugin — and the app downloads and caches them under
`<documents>/resources/` (cache-first, so downloaded content works offline).
Settings → Downloads → Translations / Tafsir pickers group the catalogs by
language; selecting a translation downloads it, and tafsir chapters download
when opened from the reader's long-press sheet.

The app reads `QURAN_RESOURCES_URL` at compile time (default
`http://10.0.2.2:3000/` — the voice-pack base minus `offline-recitation/`).
For a physical phone:

```sh
flutter run --dart-define=QURAN_RESOURCES_URL=http://<dev-machine-lan-ip>:3000/
```

In production, point it at a bucket/CDN holding `assets/translations` +
`assets/tafsir`. The bundled Saheeh International translation (`quran-en`)
and the IndoPak mushaf pages are packaged assets and need no download.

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
- Mic capture via `record` (PCM16, 16 kHz, mono; AEC/NS/AGC on by default,
  disabled by the Settings → Raw microphone toggle), phrase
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
- **Quran Text reading mode** (pack screen toggle, next to the script
  selector): flowing RTL Unicode text per page in Noto Naskh Arabic
  (`assets/fonts/NotoNaskhArabic.ttf`, OFL), with optional **tajweed
  colouring** from the bundled `tajweed-v1.json` (parsed off the UI isolate
  via `compute()`, palette identical to `apps/web/app/tajweed.ts`, legend in
  the pack screen). Recitation states render as background tints so the
  tajweed letter colours stay readable.
- **Correction card**: when the session holds at a word the reader shows a
  bottom card with the expected word (tajweed-coloured, large), its `c:v`
  reference, the "You said" fragment when the aligner captured one
  (`RecitationIssue.heardText`), and Play word / Play ayah / Show word
  (reveal only — no recognition credit). Tapping the held word also plays
  it. Audio is `just_audio` playing `audioBase+url` from
  `recitation-segments/<reciter>.json` clipped to the word's segment
  ±100 ms; capture is paused for playback and the SAME `SessionController`
  resumes afterwards.
- **Practice sheet** (reader bottom bar): pick a range (chapter + first/
  last verse, validated against real verse counts) — "Practise from memory"
  starts a fixed-range session (locator off, completes when the range's
  last word confirms), "Test me" draws a random verse from a persisted
  spot bag (`spot-bags.json`; a question is consumed only after the session
  actually starts — a cancelled/failed start restores it — and no verse
  repeats until the range is exhausted and the bag refills). The same sheet
  carries **listening**: reciter picker (Alafasy = quran.com recitation 7,
  Husary Murattal = 6), per-verse repeats ×1/×2/×3/×5/×10, whole-range
  repeats, speed 0.5–1.75 via `just_audio` `setSpeed`, and gaps of
  0/2/5/10 s between repeats — all sharing the per-word blue listening
  highlight and auto page turns; long-press any word → "Play from this
  word". Segment JSONs are bundled `quran_data` assets, loaded lazily via
  `compute()`. Reading-mode/tajweed/listening prefs persist in app
  documents (`reader-prefs.json`).
- **Review queue** (Sessions screen → Review): the shared
  `getReviewHistory`/`selectReviews`/`changeReview`/`undoReview` logic
  drives filter chips (Due today / All waiting / Reviewed / Not a mistake /
  All history), per-word cards (tajweed-coloured text, reference, kind,
  heard fragment, session date), and actions — Practice here (opens the
  reader at the exact word with locator off so reciting it resolves the
  flag), Mark reviewed, Not a mistake, Reopen, Today/Tomorrow/Next week —
  each with an Undo snackbar. JSON/CSV export goes through `share_plus`
  using the shared web export shape (no audio or full transcripts).
- **Goals** (Sessions screen → Goals): `goals.json` in app documents holds
  intentions (memorize/review/recite, quantity in pages or verses, every N
  days/weeks, start date, strict Quran order, range = whole Quran /
  Al-Baqarah / Juz Amma / selected pages); progress per goal uses the
  shared `getGoalProgress` accounting (samples, reading and listening never
  count).
- `SessionController` driving the Dart `recitation_core` locator → lock →
  replay → aligner flow exactly like the web `receiveTranscript`.
- **Sessions & progress**: the shared `ReaderSessionJournal`
  (`recitation_core` Dart port of `reader-session.ts`) records every
  microphone activation — paused draft before capture, `recordFinal` on
  finals, 5 s checkpoints while listening, `paused`/`interrupted`/
  `completed` statuses, exact-word resume (`resumeWordKey` keeps an open
  hold), and per-segment hints. `SessionStore` persists one JSON file per
  record under app documents `sessions/` (atomic temp+rename, tombstones,
  damaged records skipped) — the same `RecitationSessionStore` semantics as
  the web's localStorage store. The **Sessions** screen (bottom-bar menu →
  "Sessions & progress") lists sessions with a progress header (streak,
  today's minutes/words, lifetime unique words from `getProgressStats`) and
  Resume / Delete+Undo. Sample runs use `kind:'sample'` and never count
  toward progress.
- **Hidden verses (memorization mode)**: `hiddenVerses` pref (default on)
  masks unrevealed words as neutral placeholder bars in both the glyph and
  Quran Text views; `hideMarkers` also masks ayah-end markers. A word is
  revealed when tentative/confirmed/held or when hinted — tapping a hidden
  word or "Show word" on the correction card records a hint (revealed, but
  no unaided-memory credit). Toggles live in Settings → Hidden Verses.
- "Test with sample" fetches `sample.wav` and transcribes it — expected
  Al-Fatihah 1:1–1:3.
- **App shell**: bottom tabs Home / Goals / Memorization / Activity /
  Sessions (Community intentionally omitted — no backend). The reader opens
  as a full-screen route from any tab (Recite, recent/resume tiles, review
  "Practice here", manual-session rows, ayah-of-day).
- **Home dashboard**: streak card, today's minutes/words, continue-last-
  session tile, recent reads, top-goal progress, deterministic ayah of the
  day (local date → verse index), quick actions.
- **Memorization**: self-report marks per Chapter/Juz/Hizb in
  `memorization.json` (headline % counts chapter marks over 6,236 verses,
  same as the web) plus per-chapter recognized coverage as a separate figure.
- **Activity**: 12-week heat strip, per-day minutes/words from the shared
  derivation, and manual off-app session entry (`manual-sessions.json`,
  shared validation: past dates, 1–1440 min, valid verse range incl.
  cross-chapter).
- **Settings** (gear on Home): Recitation (find start, highlight to review,
  pause on mistake, corrected highlight, resume, Troubleshooting), Listening
  (reciter + speed), Mushaf Layout (Book/Text + script chooser), Hidden
  Verses, Marking (tajweed + legend, mistake history, similar phrases),
  Language, Theme (Auto/Light/Dark — applies app-wide), Reminders, Sounds &
  Haptics (mistake sound/vibrate; other categories show a not-available
  note), Downloads → Voice pack (download/remove/sample test migrated from
  the old pack screen), Account/Privacy placeholders. One `prefs.json` holds
  all of it (legacy `reader-prefs.json` merges on first run).
- **Diagnostics** (Settings → Recitation → Troubleshooting): opt-in
  `RecitationDiagnosticsRecorder` keeps PCM + structured events in memory
  for the session — nothing persisted or uploaded; "Save diagnostic files"
  shares JSON + WAV explicitly. **Raw microphone** toggles `record`'s
  AEC/NS/AGC flags (the plugin exposes them).
- Mistake feedback: system alert sound + haptic on each new unresolved hold
  (web's once-per-word dedupe).

## Not yet

- iOS build (Info.plist is prepared; only Android was verified).
- Streaming `OnlineRecognizer` — the PoC checkpoint does not stream; the
  whole-phrase offline model remains the production path.
- Account/sync, community, system reminders (preferences are stored; the
  backends are not connected).

## Tests

```sh
flutter test       # segmentation + tajweed/audio + session store/journal +
                   # spot bag + practice completion + review actions/undo +
                   # goals widget smoke + app shell (prefs, memorization,
                   # manual sessions, navigation)
flutter analyze    # clean
```
