# Agent commands

npm-workspaces monorepo. Run everything from the repository root unless a
package-specific command is listed. Node.js >= 22.13 required.

## Setup

```sh
git lfs pull   # required: packages/voice-pack/offline-recitation/models/*.onnx are LFS
npm ci         # installs all workspaces, links @hifz/* packages
```

## Develop / build

```sh
npm run dev        # vinext dev server on :3000
npm run build      # production build
npm start          # serve production build
```

`apps/web` `predev`/`prebuild`/`pretest` hooks run
`apps/web/scripts/sync-shared-assets.mjs`, which hard-links (copy fallback;
skips unchanged size+mtime; never deletes) `packages/quran-data/assets/*` into
`apps/web/public/` and `packages/voice-pack/offline-recitation/*` into
`apps/web/public/offline-recitation/`. Mirrored paths are gitignored; the web
app reads them only through `public/`. The worker `recognizer-worker.js` is
web-specific and stays tracked in `apps/web/public/offline-recitation/`.

## Verify

```sh
npm run verify          # lint + typecheck + npm test -ws + validate:quran + build
npm run lint            # eslint (apps/web)
npm run typecheck       # tsc --noEmit (apps/web)
npm test                # every workspace's test script
npm run test:core       # @hifz/recitation-core suites
npm run validate:quran  # 604 pages / fonts / ayah counts (packages/quran-data)
```

Per-suite web tests (from root, `-w @hifz/web`):
`test:recitation`, `test:sessions`, `test:practice`, `test:offline`.

## Dart port of recitation-core

`packages/recitation-core/dart` (`recitation_core`) mirrors the TS sources.
Behavioural parity is proven by recorded fixtures, not guesswork:

```sh
# Re-record fixtures after ANY change to packages/recitation-core/src:
cd packages/recitation-core
node --experimental-strip-types test/record-conformance.mjs

# Replay them against the Dart port:
cd dart && dart pub get && dart analyze && dart test
```

Rule: when changing recitation-core TS, re-record fixtures and run the Dart
conformance test. Fixtures live in `fixtures/conformance/*.jsonl.gz`; the Dart
tests read `packages/quran-data/assets` at runtime — never copy that data.

The shared sources now also cover the session layer (`recitation-sessions.ts`
— records, merge/tombstone rules, progress/streak derivation, and the
storage-abstracted `RecitationSessionStore` — and `reader-session.ts` —
`ReaderSessionJournal`). The web app's `app/recitation-sessions.ts` and
`app/reader-session.ts` are re-export shims; conformance records every journal
method and session function. The Dart port lives in
`dart/lib/src/{sessions,journal}.dart`; the mobile store
(`apps/mobile/lib/sessions/session_store.dart`) backs `SessionStorage` with
one JSON file per record under the app documents `sessions/` directory.

The same applies to the practice/review/goal layer (`src/practice.ts`,
`src/review.ts`, `src/goals.ts` — range validation, hint keys, the spot bag
and listening queue, review filters/actions/undo/export shape, and goal
schedule helpers). The web shims are `apps/web/app/practice-tools.ts` and
`apps/web/app/review-management.ts`; the Dart ports are
`dart/lib/src/{practice,review,goals}.dart`; mobile storage adds
`apps/mobile/lib/practice/spot_bag.dart` (`spot-bags.json`) and
`apps/mobile/lib/goals/goals_store.dart` (`goals.json`).

## Recognition tooling

```sh
cd apps/web
node scripts/benchmark-recitation-worker.cjs --wav <file.wav> --expected 112:1-4 \
  --label <name> --output ../../research/<dir>/replay.json
node scripts/offline-recitation-wasm-smoke.cjs
node --expose-gc scripts/offline-recitation-worker-smoke.cjs --output /tmp/smoke.json
```

Voice-pack preparation (Python; dedicated venv recommended):

```sh
cd packages/voice-pack
python -m pip install -r scripts/offline-recitation-requirements.txt
npm run download   # fetch pinned model + runtime, verify hashes
npm run prepare:pack
npm run smoke      # native sherpa-onnx smoke
```

`packages/voice-pack/build/` is the gitignored scratch area for upstream model
copies, the Python venv, and experiments (e.g. the streaming PoC). Never commit
its contents.

## Conventions

- Shared recitation logic lives in `packages/recitation-core/src` (pure TS, no
  build step). Web code imports `@hifz/recitation-core`; tests may also import
  `packages/recitation-core/src/<file>.ts` directly.
- Node runs `.ts` via `--experimental-strip-types`; internal package imports use
  explicit `.ts` extensions (`.js` only for real JS files like
  `quran-word-index.js`).
- Git LFS: `.gitattributes` marks `packages/voice-pack/offline-recitation/**` as
  `-text` and `models/*.onnx` for the LFS filter. Index entries must stay LFS
  pointers — verify with `git lfs ls-files`.
- `npm run fetch:tarteel -w @hifz/quran-data` imports translations, tafsirs,
  IndoPak word-by-word pages and revelation metadata from
  TarteelAI/quran-assets (pinned sha in scripts/fetch-tarteel-assets.mjs).
  Downloads land in the gitignored `packages/quran-data/build/` scratch dir;
  `--skip-download` regenerates assets from the cache. The generated
  `assets/translations/*.json` (except `catalog.json`) and
  `assets/tafsir/*/*.json` are Git LFS — run `git lfs pull` after checkout.
  They are NOT mirrored into `apps/web/public/` or the build output: dev
  serves them from the package via the `hifz-quran-resources` Vite plugin in
  `apps/web/vite.config.ts`, and production must either set
  `NEXT_PUBLIC_QURAN_RESOURCES_BASE` to a bucket/CDN holding
  `assets/translations` + `assets/tafsir` or build with
  `HIFZ_SYNC_LARGE_ASSETS=1` to bundle them.
  The `indopak` mushaf script (`kind: "text"`) has `fontFile: null` and renders
  through a system Nastaliq/Naskh stack; drop a QUL IndoPak font into
  `assets/quran-fonts/indopak/` and set `fontFile` to upgrade it.

## Mobile app (apps/mobile, Flutter `hifz_mobile`)

Requires Flutter stable on PATH (`C:\Users\shaha\dev\flutter\bin`),
`ANDROID_HOME=C:\Users\shaha\Android\Sdk`, `JAVA_HOME=C:\Users\shaha\dev\jdk-17`.

```sh
cd apps/mobile
flutter pub get
flutter analyze && flutter test
flutter build apk --debug
flutter run --dart-define=VOICE_PACK_URL=http://<lan-ip>:3000/offline-recitation/
```

The app downloads the voice pack from the web dev server (`npm run dev` at the
repo root serves `/offline-recitation/`). Default base URL targets the Android
emulator (`10.0.2.2`); physical phones need the LAN `--dart-define` above.
Scaffold gitignores cover `build/`, `.dart_tool/`, `*.iml`, `android/.gradle`,
and `android/local.properties`.

Shell layout: bottom tabs Home / Goals / Memorization / Activity / Sessions in
`lib/main.dart`; the reader is a pushed full-screen route that takes `resume`
(saved session record), `reviewWordKey` and `practiceRange` anchors. All local
preferences live in `lib/prefs.dart` (`prefs.json`, ChangeNotifier; the legacy
`reader-prefs.json` merges on first run) — do not reintroduce per-feature
prefs files. Settings detail pages are in `lib/screens/settings_screen.dart`;
the voice-pack manager stays in `lib/screens/pack_screen.dart`. Stores for the
tabs: `manual-sessions.json` (`lib/stores/manual_sessions.dart`) and
`memorization.json` (`lib/memorization/memorization_store.dart`), both with
`.at(File)` test seams. Diagnostics: `lib/diagnostics/diagnostics.dart` is
opt-in, in-memory only — never persist or upload; export only via the
Settings → "Save diagnostic files" share action.
