# Quran app build

A Quran reading and memorization app with practice tools, saved recitation sessions,
and on-device speech recognition. The application lives in `app/`; project plans
and research are included alongside it.

## Run locally

Requirements: Node.js 22.13 or later, npm, and Git LFS.

```sh
git lfs install
git clone https://github.com/Hadher-Alameemi/Quran-app-build.git
cd Quran-app-build
git lfs pull
cd app
npm ci
npm run dev
```

Open the local address printed by the development server.

## Production build

From `app/`:

```sh
npm run build
npm start
```

Microphone access and offline storage require HTTPS when deployed; localhost can
be used for local testing. Offline app caching is enabled in production builds.

## Speech recognition assets

The required ONNX model files are stored with Git LFS. Use a Git LFS-enabled clone
and `git lfs pull` to retrieve them before running the app. Model preparation
caches, dependencies, and generated build output are excluded from the repository.

See [voice-pack setup](app/scripts/offline-recitation-README.md),
[offline recitation](app/docs/offline-recitation.md), and
[asset attribution](app/public/offline-recitation/NOTICE.md) for details.

## Project documentation

- [Quran app build plan](QURAN_APP_BUILD_PLAN.md)
- [Product build plan](PRODUCT_BUILD_PLAN.md)
- [Recitation sessions](app/docs/recitation-sessions.md)
- [Practice tools](app/docs/tarteel-inspired-practice.md)

The app's validation and test commands are listed in `app/package.json`.
