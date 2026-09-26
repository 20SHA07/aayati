# Localhost voice improvement verification

Verified on 2026-09-11 in this computer's Codex localhost browser at `http://localhost:3000/`, using the existing voice pack and final v4 worker. No microphone recording from the user was captured for these checks.

## Browser behavior

- The built-in recorded sample produced live pending word highlights while the confirmed count remained zero. With verses hidden, the pending words became visible; later final results confirmed the words. Evidence: `live-pending-words.png` and `browser-live-observations.json`.
- A completed sample saved ten confirmed words across three verses, with the last word at 1:3:2 and next word at 1:4:1.
- Leaving the reader while a sample was active saved a paused session with the same ten confirmed words. The pending audio was finalized during normal navigation. Evidence: `browser-paused-sample.txt`.
- Removed all three sample sessions created by these checks through the app. Preserved the existing Al-Baqarah 2:30 practice record (59 seconds, 17 confirmed words, review at word 18). Restored visible verses and the reader to page 6.

These checks exercise recorded audio through the live app, including provisional display and final persistence. They do not establish accuracy for this user's microphone, voice, or room noise. The observations were collected at intervals and are not a precise end-to-end latency measurement.

## Automated checks

- Lint, TypeScript checking, and the production build passed.
- Recitation tests passed: 33 alignment, 7 protocol, 23 capture/segmentation checks, plus audio conversion and continuity checks.
- Session tests: 30 passed. Offline asset tests: 23 passed.
- The benchmark scorer self-test passed. The actual bundled WASM engine recovered all expected word occurrences without inserted words in all six final v4 fixtures, using the unchanged model. See `benchmark-report.md` for baseline comparisons, timing boundaries, and reproduction instructions.

The quiet fixtures reduce the amplitude of a clean recording; they do not simulate background noise. Benchmark timing is a single pass on this computer and excludes model initialization. Normal-volume worst virtual chunk delay did not improve, even though first partial text became available from a shorter audio prefix. Avoid interpreting these results as a universal latency or accuracy guarantee.
