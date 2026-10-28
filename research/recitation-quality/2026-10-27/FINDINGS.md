# Baseline findings and next fixes

## What the scorecard establishes

The frozen 2026-10-27 offline suite has four constructed controls and one
provisional natural recording. The controls preserve **43/43 spoken unique
word credits**, flag **2/2 deliberately omitted words**, produce no false credit
or durable false review flags, and give no credit to unrelated speech.

The real-clock clean and repeat controls both preserve **15/15 unique word
credits**. This is evidence against changing unique memorization credit to count
every repetition as another memorized word. Spoken occurrences belong in the
separate ASR transcript metric, where allowed repeats are retained.

The scorer now has 15 focused tests, including deliberately false credit,
omission detection, partial-only evidence, repaired false flags, empty truth,
missing cases, clock separation and repeated utterance rejection.

## Highest-impact follow-up: explain the natural-clip replay gap

The same frozen worker/pack credits **51/53 reference-labeled words offline**
and **29/53 under real-clock Node replay**. In that paced run, first text was
received at 2.741 seconds, first durable credit at 7.251 seconds, queued audio
peaked at 7 seconds and acknowledgement delay at 9.793 seconds.

These are single runs on this desktop, excluding microphone capture, browser
rendering and phone performance. The recording's spoken labels came from its
visible passage, not independent acoustic review. The word counts and apparent
false flags are therefore provisional, not measured pronunciation accuracy.

The replay drivers also differ in bias feedback, not just partial coalescing:
offline uses the last confirmed unique key; paced uses the next-word cursor.
**This result does not isolate a scheduling bug, alignment defect, or model
training cause.** It identifies a concrete discrepancy worth investigating.

Recommended next experiment:

1. Make the two measurement drivers use the same production bias-update rule;
   retain their differing clock/coalescing behavior. Keep worker/pack bytes fixed.
2. Compare final transcript events, partial-word loss and journal outcomes at
   the same utterance boundaries. Then repeat with bias disabled in both drivers
   as a separate ablation. These are local measurements; no cloud service needed.
3. Acoustically verify the disputed natural-clip words before accepting a change
   as a false-mistake fix. Add independent first-occurrence word-end timestamps
   if evaluating actual highlight delay.
4. Validate the winning change in the browser and on a phone, retaining all
   constructed skip/repeat/unrelated controls. When production shared TS changes,
   re-record and replay Dart conformance as required by AGENTS.md.

## Measurement corrections already delivered

- Explicit spoken sequences avoid scoring a deliberate skip as an ASR deletion
  or a deliberate repeat as an ASR insertion merely because the selected passage
  contains it once. Genuine remaining ASR insertions/deletions still count.
- Production session-journal replay distinguishes final persisted flags from
  tentative matches and distinguishes repaired flags from still-open flags.
- Provisional labels do not make the suite pass or fail; an entirely provisional
  suite is incomplete.
- Snapshot pack/worker/harness hashes prevent concurrent edits from silently
  contaminating the baseline. The earlier unfrozen run was excluded after this
  check detected changes.
- Acoustic highlight delay stays unavailable without independent boundaries.

The scorecard is a working baseline, not a production-recognizer change. Its
main benefit is making the next optimization measurable without weakening
omission detection or rewarding unspoken words.
