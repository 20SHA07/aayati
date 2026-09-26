# Verification baseline — 2026-09-27

Machine: Windows (Git Bash), Node v24.15.0, npm 11.12.1. `npm ci` clean (504 pkgs; eslint deprecation warning; 13 audit vulns — not fixed).

| Command | Result |
|---|---|
| npm run test:recitation | PASS — 145 total (69 align + 7 protocol + 69 runner files; audio suite passed) |
| npm run test:sessions | PASS — 120 |
| npm run test:practice | PASS — 35 |
| npm run test:offline | PASS — 23 |
| recorded transcripts replay | PASS — 6/6 |
| benchmark-recitation-worker --self-test | PASS |
| offline-recitation-worker-smoke | PASS — 9/9 checks (see worker-smoke-result.json) |
| npm run validate:quran | PASS — 604 pages / 77,429 words / 6,236 ayahs |
| npx tsc --noEmit | PASS |
| npm run lint | PASS — clean |
| npm run build | PASS — vinext build, 3 envs built |

Voice-pack assets vs model-manifest.json: all 7 matched size + SHA-256.

No deviations from expected baseline (Node 22.18 run). No Node-24 issues observed with --experimental-strip-types.
