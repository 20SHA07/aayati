# Sequential word following and warning feedback

Verified 2026-09-12 on this computer. Recognition model and audio worker are unchanged; this update changes transcript alignment, reader feedback, and session persistence.

- Word following holds at the first unmatched word. Exact later context can identify a likely omission or one-token substitution, but never credits words beyond the gap. A revised partial can retract the hold; a final correction or new utterance can supply the missing word. Later words must be recited again.
- A narrow complete istiatha/basmala opener can precede the selected range only before any progress, with at least two exact expected words following it. This does not bypass an existing gap or accept fuzzy spellings.
- A settled microphone result with a likely omission plays one gentle two-note warning per unresolved word. Partial guesses, sample playback, stop-time audio draining, and inactive readers remain silent. Stop releases the output AudioContext. Settings previews use the same sound.
- Pausing and resuming preserve the missed word. Legacy sessions return to their earliest unresolved skip while retaining historical evidence.

## Checks

- 49 alignment tests, including all 77,429 canonical Quran words.
- Seven protocol tests and 35 capture, segmentation, and warning tests; audio conversion/continuity checks also pass.
- 40 session and reader integration tests. The reader tests execute actual ReaderPage JSX, aligner, journal, and storage using in-memory test data and injected recognition messages, without microphone access or modifying user records.
- Six stored actual-worker transcript replays retain expected coverage: 10/10 normal, 10/10 in both quiet cases, 30/30 across three explicitly reselected stress-test ranges, and 15/15 for both Ikhlas reciters. Four uncertain partials retract with final evidence. This is transcript replay, not new inference or a new microphone accuracy measurement.
- Lint, TypeScript checking, and production build pass.
- Browser checked the live localhost Mistake Feedback screen, enabled sound preference, Bounce preview, and absence of browser warning/error logs after preview.
- Browser inspected actual ReaderPage markup from the deterministic held-word fixture at 390 × 844, 820 × 1180, and the default desktop viewport. Book and Quran Text layouts reveal the missed word and keep later words hidden. The repeat prompt sits below the Quran page, without covering its text. Saved phone/tablet screenshots are alongside this note.

The static visual fixtures are explicitly simulated recognition states rendered from production reader code. They do not demonstrate recognition of a physical microphone recording. No claim of perfect recognition or pronunciation assessment is made; the neutral prompt acknowledges that the recognizer may have missed a correctly spoken word.

## Reproduce

From `app/`:

```sh
npm run test:recitation
npm run test:sessions
node --experimental-strip-types --test scripts/test-recitation-recorded-transcripts.mjs
node --experimental-strip-types scripts/test-reader-word-hold.mjs --visual
npm run lint
npx tsc --noEmit
npm run build
```

The optional visual command writes `reader-held-book.html` and `reader-held-flow.html` in this directory. Serve this directory locally while the main app is available at port 3000 for canonical fonts. These files are test artifacts and are not app routes.
