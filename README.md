# Quran app build

A Quran reading and memorization app with practice tools, saved recitation sessions,
and on-device speech recognition. The repository is an npm-workspaces monorepo;
project plans and research are included alongside it.

## Layout

```
apps/web/                  the web app (@hifz/web; vinext/Vite + React)
  app/                     routes, components, hooks
  public/                  static assets (shared sets are mirrored; see below)
  scripts/                 web-only tests, benchmarks, worker/WASM smokes
packages/recitation-core/  @hifz/recitation-core — pure-TS recitation logic
  src/                     aligner, locator, reference, quran word index
  test/                    node:test suites for the above
packages/quran-data/       @hifz/quran-data — Quran text/pages/fonts/search
  assets/                  quran/, quran-en/, quran-pages-v1/, quran-fonts/, JSON
  scripts/                 mushaf sync/generation/validation (also a Dart package)
packages/voice-pack/       @hifz/voice-pack — on-device ASR model + runtime
  offline-recitation/      models/, runtime/, licenses/, manifest, sample.wav
  scripts/                 download/prepare/sample/smoke + requirements
  build/                   gitignored scratch (upstream models, venv, PoCs)
```

## Run locally

Requirements: Node.js 22.13 or later, npm, and Git LFS.

```sh
git lfs install
git clone https://github.com/Hadher-Alameemi/Quran-app-build.git
cd Quran-app-build
git lfs pull
npm ci
npm run dev
```

The IndoPak pages, translations and tafsirs are not committed (licence review
pending). To use them, fetch them once before `npm run dev`:

```sh
npm run fetch:tarteel -w @hifz/quran-data
```

Open the local address printed by the development server (default
http://localhost:3000).

`packages/*` assets reach the web app through `apps/web/scripts/sync-shared-assets.mjs`,
which hard-links them into `apps/web/public/` before dev/build/test (`predev`,
`prebuild`, `pretest` hooks). Served URLs are unchanged (`/quran/…`,
`/offline-recitation/model-manifest.json`, …).

## Production build

```sh
npm run build
npm start
```

Microphone access and offline storage require HTTPS when deployed; localhost can
be used for local testing. Offline app caching is enabled in production builds.

## Checks

```sh
npm run verify    # lint + typecheck + all workspace tests + quran validation + build
```

## Speech recognition assets

The required ONNX model files are stored with Git LFS under
`packages/voice-pack/offline-recitation/models/`. Use a Git LFS-enabled clone and
`git lfs pull` to retrieve them before running the app. Model preparation caches,
dependencies, and generated build output are excluded from the repository.

See [voice-pack setup](packages/voice-pack/scripts/offline-recitation-README.md),
[offline recitation](apps/web/docs/offline-recitation.md), and
[asset attribution](packages/voice-pack/offline-recitation/NOTICE.md) for details.

## Project documentation

- [Quran app build plan](QURAN_APP_BUILD_PLAN.md)
- [Product build plan](PRODUCT_BUILD_PLAN.md)
- [Recitation sessions](apps/web/docs/recitation-sessions.md)
- [Practice tools](apps/web/docs/tarteel-inspired-practice.md)
- [Agent commands](AGENTS.md)

Test and validation commands are listed in each package's `package.json` and in
`AGENTS.md`.
