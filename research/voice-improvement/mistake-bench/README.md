# Mistake bench (scratch tooling, 2026-12-19)

Measures how well the engine catches wrong vowels / wrong words on real recitation audio.
Paths inside the scripts are absolute to the author's machine and point at the follow-eval clips in
`packages/voice-pack/build/follow-eval/`; edit them before reuse.

- `pairs.mjs` — words that share letters but differ in vowel marks, across the eval clips.
- `splice.mjs` — builds short clips where a word's audio is replaced by the other vowelling (`vNNN.wav`) plus an unspliced control (`vNNN-ok.wav`).
- `run-worker.sh` — runs the real recogniser worker per clip (`benchmark-recitation-worker.cjs --wav`).
- `score-vowels.mjs` — grades the worker's final text with `tashkeel.ts`; counts caught slots and wrong flags on controls.
- `jobs.mjs` + `second.py` — Whisper (tarteel-ai/whisper-base-ar-quran) second-opinion test on planted word swaps.

Baseline (2026-12-19): existing tashkeel check catches ~4 of ~13 genuine vowel-change cases (many "pairs" differ only by
pause/dagger marks and are not audible); 25 wrong flags on 222 graded correct words (11%). Whisper-base second opinion:
catches 100% swaps, 53-89% near-misses, false-flags 11-22%, ~5 s per window.
