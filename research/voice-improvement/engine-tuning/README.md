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
