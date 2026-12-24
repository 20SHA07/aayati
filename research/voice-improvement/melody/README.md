# Melody vs qari in the tajweed drill (2026-11-22)

Idea taken from nextayah ("See the Melody", a Pro feature). Built as
`melody-compare.patch` (commit 2305661 on the local branch `melody-compare`,
cut from feat/voice-engine-recovery @ b4f4b4f; applies cleanly there).

## Why there is no score

The first version scored similarity (mean semitone gap after time warping).
Checked on the studio fixtures before shipping it (scripts here, run from the
repo root with `node --experimental-strip-types`; they need the drill's
`apps/web/app/melody.ts` from the patch and the fixture wavs in the main
checkout's `research/voice-improvement/fixtures/`):

- Per word (`melody-real.mjs`): the same word by Alafasy and Husary 0.25–0.88
  semitones apart, two *different* words 0.29–0.98. No separation.
- Per ayah (`melody-ayah.mjs`): same ayah, two qaris 1.30–2.23; different
  ayahs 0.92–3.17. No separation.
- Shape correlation (`melody-align.mjs`): same ayah, two qaris −0.04…0.32;
  different ayahs −0.45…0.35.

Murattal melody is each qari's own style, not a property of the text, so a
similarity number would mark a perfect Husary-style reading as wrong against
Alafasy. The shipped feature draws both pitch lines (register-, octave- and
pace-normalised) with the caption "Pitch shape only, not a grade", for
learners copying their chosen qari.

## Verified

- `test-melody.mjs` (6 synthetic-voice tests), drill render tests (overlay,
  silence gaps, no score text, unclear/unavailable notes), word-audio test for
  protocol-relative pack urls; `npm run typecheck`, `npm run lint`,
  `npm test -w @hifz/web` all pass.
- Browser (dev server, cross-origin isolated): Alafasy + Husary clips decode
  via CORS in ~1 s and the overlay renders in the drill with a synthetic mic;
  no console errors. Not tried with a real microphone or on a phone.

## Also fixed in the patch

Husary word audio: `audioBase + url` turned `//mirrors.quranicaudio.com/…`
into `https://verses.quran.com///mirrors…` (404). URLs now resolve with
`new URL(url, audioBase)`.
