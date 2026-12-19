# Hugging Face checker models on spliced mistakes (2026-12-19)

Question: do any of three downloaded models catch wrong vowels better than the app does today?

**Yes. Best pairing: align-v2 (26 MB) + Hisnlabs tajweed-v2 (23 MB), flagging only when both object.**

## Test
`build-cases.mjs` splices one word of an 8-word window with the same reciter saying something else, from the
`follow-eval` clips (Alafasy, Husary, Sudais), never at a pause:
- `v`: 290 other vowellings, 187 of them exactly one changed vowel (the headline number)
- `w`: 130 near-miss words (one letter apart, sampled from 513)
- `s`: 150 same word, same vowels: a control for the splice itself
Wrong flags are counted on words 2-7 of every unspliced window (about 3,400; windows overlap).

| Engine | Method | One-vowel swaps caught | Wrong flags | Near-miss words at 2% / 5% wrong flags | 6 s window* |
|---|---|---|---|---|---|
| App today (real worker + tashkeel.ts) | transcript | 20% | 5% | - | - |
| App's encoder + follow CTC head | comparison | 21% | 1% | - | 586 ms |
| align-v2 int8 | comparison | 76% | 1% | 72% / 79% | 85 ms |
| V6 int8 | comparison | 76% | 1% | 38% / 47% | 584 ms |
| Hisnlabs int8 | comparison | 84% | 1% | 65% / 80% | 335 ms |
| **align-v2 + Hisnlabs, both must object** | comparison | **83%** | **0.6%** | - | - |

\* Model only, native ONNX Runtime, 2 threads on the dev laptop. Not browser or phone speed.

"Comparison" = CTC likelihood of the Quran text against every one-vowel change of it (`score.py`); no transcript involved.
With thresholds set on the other two reciters, the pair caught 82-86% and wrongly flagged 0.1% (Alafasy), 0.3% (Husary)
and 3.1% (Sudais, the fastest). Full figures: `results.txt`, `pair-results.txt`.

## What it does not show
- Three professional studio reciters, who may well be in these models' training data. No learners, phones or noise.
- Mistakes are edits, not people making mistakes. Same-word splices are flagged 2-3% by the pair (6% by Hisnlabs
  alone at its 1% threshold), so a little of the catch rate is the edit; some are real joining differences.
- Single-model thresholds were set on the same clips they are reported on (the per-reciter figures are not).
- Only vowels the text writes are tested; sukun, shadda and long vowels are not proposed as alternatives.
- Hisnlabs' tajweed remarks (madd, ghunnah, qalqalah) were not graded: no clips with labelled tajweed mistakes.
- Hisnlabs: 2 vowel cases skipped (its Quran text splits words differently).

## Shipping notes
- align-v2: Apache-2.0. Hisnlabs: Apache-2.0, but trained from a model whose own licence is now stricter; check first.
  It also needs the Python `quran-transcript` phonetic rules: port them, or precompute per-ayah phonetic text.
- V6: no licence stated; do not ship without the author's permission.
- align-v2 and Hisnlabs fail on clips over 30 s; `engines.py` splits them.

## Rerun
Models live in the gitignored `packages/voice-pack/build/hf-candidates/{align,v6,hisn}`, Python extras in `deps/` there.
1. `node --experimental-strip-types build-cases.mjs <root> <clips>` and again with `same same.json`; pick `run.json`
   (all vowel cases + 130 evenly spaced word cases) and `jobs.txt` (`name surah:ayah-ayah`, plus `-ok`).
2. `sh run-current-engine.sh <root> <clips>`; `python score.py align|v6|hisn|ours`
3. `node --experimental-strip-types grade-text.mjs <root> <clips>`; `python report.py`; `python pair.py`

## In the app

The two-model check runs in the web app as an opt-in prototype (see AGENTS.md,
"Closer vowel check"). `eval-browser-check.mjs` runs that exact code on every
second clip and `score-browser.py` scores it; output in `browser-results.txt`.

At the margins in use (letters > 0, sounds > -10):

| | Swapped vowel caught | Correct words wrongly marked |
|---|---|---|
| Phrase cut exactly | 78% (71/91) | 0 of 2,280 |
| 2 s of other speech on each side | 75% (68/91) | 0.3% (7 of 2,280), all Sudais |

The margins were chosen on these same clips, so expect somewhat worse. The
mistakes are splices of professional reciters, not learners.
