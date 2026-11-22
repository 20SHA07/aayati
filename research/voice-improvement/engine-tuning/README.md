# Current engine: bias spelling and decode-window cap (2026-11-21)

Base: the shipped worker on `feat/voice-engine-recovery` @ 1477d77 (main checkout).
`make-variants.py` writes one-change copies into the gitignored
`packages/voice-pack/build/engine-variants/`; each was run with
`apps/web/scripts/benchmark-recitation-worker.cjs --worker <variant>` over
`manifest-all.json` (15 fixtures), sequentially. The shipped worker was not edited.

## Finding: bias words are sent in a script the model cannot write

The reader sends the next 40 reference words from `quran-reference-v1.json`, in
Uthmani spelling (ٱ, ۡ, dagger alef ٰ, small waw/yeh, ۢ …). None of those
characters is in the model's `tokens.txt`, and the model's own output uses
imla'i spelling (ذلك with no dagger alef, ْ for sukun). The `imlai` variant maps
the words to the model's script before building hotwords (both spellings when a
dagger alef is present).

## Results (WER; recall / precision on real mic)

| Fixture | shipped, no bias | shipped, bias 40 | imla'i bias 40 | imla'i bias 40 + 3.5/5 s commit |
|---|---|---|---|---|
| 10 studio | 0 on 8; Alafasy/Husary complete 0.067, Husary 112004 0.2 | same | same | Husary 0.5–0.6 (insertions) |
| nopause / ×3 | 0.2 / 0.2 | 0.2 / 0.133 | 0.2 / 0.2 | 0.2 / 0.2 |
| ibrahim-0930 | 0.474 (0.969 / 0.671) | 0.474 | 0.474 | 0.629 |
| hud-1515 | 1.034 (0.695 / 0.410) | 1.034 | 1.034 | 1.305 |
| ibrahim-1905 | 0.485 (0.742 / 0.679) | 0.485 | 0.485 | 0.577 |

- **Bias is inert either way.** With the hybrid decoder the bias is applied only
  to finals (`contextual-beam`), and finals come out the same. Fixing the
  spelling changes nothing measurable. It is still the correct form to send if
  bias is ever made active on partials.
- **A tighter forced-commit window hurts.** 3.5 s / 5 s cuts land inside
  words more often and the overlap re-emits them (precision drops on Husary and
  all real-mic fixtures). Keep 5 / 7 s.
- Backlog differences between columns track host load (RTF 0.8–1.2 between
  runs), not the variant.

## Regression check: October worker vs shipped (`regress-*.json`)

Real-mic fixtures only, no bias, each worker run twice alternately.

| Worker | ibrahim-0930 | hud-1515 | ibrahim-1905 | RTF |
|---|---:|---:|---:|---:|
| c3fd014 (main, Oct 25) | 0.495 | 0.966 | 0.423 | 1.2–2.4 |
| shipped (1477d77) | 0.485 | 1.034 | 0.485 | 0.77–1.67 |

- Transcripts are identical across repeat runs despite up to 2× RTF swings, so
  accuracy numbers are load-independent.
- No meaningful accuracy regression between the two workers; the shipped one is
  faster (multi-threaded WASM, 7b3b22c).
- The lower real-mic WER in `after-new-runtime.json` (0.361 / 0.932 / 0.278,
  Oct 23) predates c3fd014 and is not reproduced by either worker today; its
  setup differed. Do not use it as the baseline.

## Conclusion

Neither lever improves the current engine. Its real-mic weakness is insertions
(precision 0.41–0.68), not the bias or the window size. Next candidates:
dropping immediate repeats / low-confidence words in the worker, and the
cache-aware fine-tune path (see `../streaming-nemotron/`).

## Insertion filters (2026-11-21, base: feat/voice-engine-recovery @ ce4dabd)

The base worker moved during the session (another session committing); the
control was rerun at ce4dabd. Variants (`make-variants.py`, results `ins-*.json`):

- `probe`: finals carry per-word confidence (mean/min token log-prob from
  sherpa's `ys_log_probs`). Same text as control except one studio clip
  (Alafasy complete P 0.94 vs 1.00) — decode timing under load is not fully
  deterministic, so treat ±1 word on a single run as noise.
- `dedupe`: after a forced commit, drop the next utterance's leading 1–2 words
  when they exactly repeat (no diacritics) the committed final's last words —
  the re-decoded 1 s overlap.
- `conf<T>`: drop words with mean token log-prob < T.

Real-mic insertions by kind (probe finals): genuine reciter repeats/restarts
(real speech, the aligner's job), overlap duplicates at forced cuts, misheard
Quran words (اسْتَكْرَبَ, مغرورات) and a few hallucinations on silence/chatter
("نهاية الدرس", "عشان"). Words not in the recited verses: 87 of 456. Mean
log-prob separates them weakly: < −0.5 removes 19/87 foreign words but 11/369
real ones; < −0.8 removes 5 and 1.

| Variant | Studio mean WER (min recall) | ibrahim-0930 R/P/WER | hud-1515 | ibrahim-1905 |
|---|---|---|---|---|
| control | 0.033 (1.00) | 0.969 / 0.671 / 0.474 | 0.695 / 0.414 / 1.034 | 0.742 / 0.679 / 0.485 |
| dedupe | **0.007 (1.00)** | 0.969 / 0.681 / 0.454 | unchanged | 0.742 / 0.686 / 0.474 |
| conf −0.5 | 0.040 (**0.93**) | 0.948 / 0.687 / 0.443 | 0.678 / 0.444 / 0.966 | 0.722 / 0.729 / 0.433 |
| dedupe + conf −0.5 | 0.013 (0.93) | 0.948 / 0.692 / 0.433 | 0.678 / 0.444 / 0.966 | 0.722 / 0.737 / 0.423 |
| conf −0.8 | 0.033 (1.00) | 0.969 / 0.676 / 0.464 | 0.695 / 0.418 / 1.034 | 0.742 / 0.686 / 0.474 |
| **dedupe + conf −0.8** | **0.007 (1.00)** | 0.969 / 0.681 / 0.454 | 0.695 / 0.427 / **1.000** | 0.742 / 0.692 / 0.464 |

Recommendation: **dedupe + conf −0.8** — never loses a correct word on any
fixture, studio WER 0.033 → 0.007, real-mic WER down 2–3 points each. The −0.5
cut loses studio words (Husary recall 0.93) and is rejected. Gains on real mic
are modest: most remaining errors are mishearings, a model limit.

## Patch (2026-11-22)

`voice-filter.patch`: the recommended dedupe + conf −0.8 change as clean
production code (no probe metadata), committed as 64f145b on the local branch
`voice-filter-patch` (cut from feat/voice-engine-recovery @ b4f4b4f). Verified:
benchmark reproduces the experiment (studio mean WER 0.007, min recall 1.0;
real mic 0.454 / 1.000 / 0.464; 0 errors); `test:recitation` (7 + 107) and
`test:offline` (23 + 17) pass; `git apply --check` is clean against the main
checkout. Apply with `git am` from the repo root, or merge the branch.
