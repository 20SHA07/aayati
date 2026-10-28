# Count new audio at the forced commit limit

The worker retained up to one second of already-committed audio as acoustic
context. The decoder measured its seven-second hard bound using uncommitted
audio, but the scheduler measured the entire buffer. After a commit, retained
context could therefore bypass the adaptive interval and trigger expensive
recognition before the next hard bound was actually reached.

The scheduler now uses `phraseLength - overlapCarried`, matching the decoder.
Models, tuning constants, contextual bias, canonical matching and saved packs
are unchanged. No model download or Dart conformance regeneration is required.

## Evidence

The new deterministic regression failed on the previous worker: it decoded
three times when only two decodes were due. It passes with the fix and also
verifies that seven seconds of new audio still triggers a prompt commit.
All 34 segmentation tests and all 13 actual-WASM smoke checks pass.

Sequential real-clock replays of the supplied 27.4-second recording:

| Measurement | Before | After |
| --- | ---: | ---: |
| Reference words confirmed | 51/53 | 52/53 |
| First text | 2.435 s | 2.537 s |
| First final | 7.475 s | 8.336 s |
| Session elapsed | 31.950 s | 34.039 s |
| Maximum queued PCM | 3.4 s | 3.4 s |

This pair does **not** demonstrate a latency improvement on the short clip.
These are single Node worker runs, excluding browser capture/rendering and
microphone acoustics. Adaptive intervals depend on measured inference cost;
CPU load, power state and timing affect both scheduling and reference coverage.

In the separate dense Hud replay, the previous worker made 135 decode calls;
the candidate made 89. However, canonical credit fell from 49/59 to 45/59.
The four extra missed keys were present in earlier provisional transcripts but
not recovered by the clipped finals. Reducing computation is not automatically
an accuracy improvement. Neither run establishes human-rated acoustic accuracy.

## Regression coverage

The candidate's 15-case replay retained full canonical credit on the ten ordinary
reciter fixtures and the three-repeat rapid fixture. Single rapid Ikhlas was
14/15. The three microphone recordings confirmed 97/97, 45/59 and 79/97 reference
words. These labels describe the expected passage, not a human transcription of
every audible word or background conversation.

Synthetic controls still confirm 15 ordinary Ikhlas words, only the 13 actually
spoken words when verse 2 is omitted, 15 unique words after repetition, and zero
Ikhlas words for unrelated Al-Fatihah. No omitted word was credited in these
controls. Raw concatenated transcripts may include legitimate repeated overlap,
so raw insertion counts must not be equated with false canonical progress.

The full `npm run verify` passed, including lint, typecheck, workspace tests,
Quran validation and the production build. One pre-existing unused-variable
lint warning remains. Shared recitation-core sources were not changed.

## Reproduce

Run from the repository root, with the existing local fixture audio available:

```powershell
node --test apps/web/scripts/test-recitation-segmentation.cjs
node --expose-gc apps/web/scripts/offline-recitation-worker-smoke.cjs
node apps/web/scripts/benchmark-recitation-worker.cjs --fixtures research/voice-improvement/manifest-all.json --bias 40 --output <report.json>
node --experimental-strip-types research/voice-improvement/evaluate-word-following.mjs --report <report.json> --fixtures research/voice-improvement/manifest-all.json --output <evaluation.json>
```

For the previous implementation, replace the new scheduler condition's
`uncommittedLength` with `phraseLength`. The baseline hash is
`aa7b8254925c2f3feddb8bf7a425d0200e3a71329c4e5c5d22fec885b0351249`.
Reports record source hashes; no audio is included in this directory.

## Recording-speed check of the difficult Hud fixture

A further sequential real-clock pair preserved 50/59 reference words in both
versions. Before: 74.905 seconds elapsed, maximum queue 3.2 seconds, first final
13.669 seconds. After: 76.331 seconds elapsed, maximum queue 4.2 seconds, first
final 13.796 seconds. This pair does not show a latency gain either.

The change is retained as a correction to the hard-bound scheduling invariant,
with regression coverage against needless decode work. It is not claimed as
a new acoustic model, an across-the-board accuracy improvement, or proof of
Tarteel-level performance. Bigger gains require further model and real-device
evaluation; the expected reference passages need human acoustic labels before
being used as population-accuracy ground truth.
