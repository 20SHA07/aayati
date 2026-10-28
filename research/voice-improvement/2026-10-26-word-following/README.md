# Word-following experiments, 26–27 October 2026

The target is the user-provided Tarteel screen recording: about 27.4 seconds,
showing Ibrahim 14:19–21 progressively revealed. The visible passage supplies
53 reference words. This is not a manually transcribed acoustic ground truth
or a controlled comparison against Tarteel's internal recognition.

## Decisions

- Default to unbiased greedy decoding. Broad upcoming-word beam bias was slower
  on the recorded passage and did not establish better canonical following.
- Keep contextual and shared-model greedy/beam modes experimental, selected by
  an explicit manifest flag. Biased decoder scores are not calibrated confidence.
- Cache unchanged assets across pack upgrades only after checking the new
  manifest's full size and SHA-256. Promote only after successful initialization.
- Offer a same-computer native CPU server as an optional development backend.
  It uses the same acoustic weights, two CPU threads by default, and energy
  segmentation in place of browser Silero. It is not established as more accurate.
- A 1.2-second overlap recovered the rapid Ikhlas boundary but damaged the
  Al-Fatihah smoke transcript. It was rejected. The final 1.0-second overlap
  passes the exact Al-Fatihah smoke test and always discards some committed PCM.

The final rapid Ikhlas replay recovered all 15 words in an isolated run
(`final-nopause-evaluation.json`), but only 12 in the larger regression run
under concurrent verification. Timing-dependent forced boundaries remain a
known weakness; the overlap adjustment is not a complete solution.

## Measurements and limitations

`paced-*.json` uses real-clock 200 ms input to a separate Node worker thread.
These are single runs on an i7-1355U / 16 GB Windows laptop. Browser capture,
rendering and microphone acoustics are excluded. Desktop replay adds a test-only
Node HTTP helper startup per decode; the actual browser worker uses XHR directly.
Adaptive inference cadence makes word credit sensitive to CPU load and timing.
Do not interpret these measurements as population accuracy or robust averages.
The full regression run also experienced a long wall-clock interruption inside a decode;
its wall-clock and queue timings are invalid for performance comparisons.

| Experiment | Confirmed reference words | First text | First final | Max queued audio |
| --- | ---: | ---: | ---: | ---: |
| Original contextual browser, 0.8 s overlap | 17/53 | 2.43 s | 7.53 s | 7.2 s |
| Greedy prototype, 0.8 s overlap | 47/53 | 2.80 s | 6.78 s | 2.4 s |
| Native desktop prototype, 0.8 s overlap | 43/53 | 2.96 s | 8.04 s | 3.0 s |
| Rejected greedy 1.2 s overlap | 29/53 | 2.68 s | 6.88 s | 7.0 s |
| Final greedy 1.0 s overlap | 52/53 | 2.34 s | 7.09 s | 3.6 s |

The greedy prototype's dense replay had worse raw final-transcript word error
rate than the contextual baseline (0.358 vs 0.302), despite better tracking credit.
Partial evidence and final transcript quality must therefore be assessed separately.
The desktop backend and longer overlap are not automatically improvements.

`final-controls-evaluation.json` records the shipped overlap setting:
ordinary Ikhlas 15/15, omitted verse 2 credited 13/13 actually spoken words with
both missing keys flagged, repeated verse 2 credited 15 unique words, unrelated
Al-Fatihah credited zero Ikhlas words. `controls-overlap12-evaluation.json` retains the earlier experiment. These controls test false credit; they do
not validate pronunciation or every possible omission.

`archived-regression-evaluation.json` and `greedy-regression15-evaluation.json`
compare an older saved baseline to an intermediate greedy worker. The baseline
predates other active-session changes; timings were also affected by compilation.
They are historical triage evidence, not an exact before/after speed comparison.
The intermediate greedy worker missed rapid Ikhlas words, motivating the overlap
experiments. Final reports are named explicitly with `final-`.

## Reproduce locally

Audio is deliberately ignored and has not been uploaded. Prepare the controls
with `prepare-word-following-fixtures.mjs --recording <mono16k-pcm16.wav>` from
the repository root. The manifest records source hashes and spoken word keys.

```powershell
node --experimental-strip-types apps/web/scripts/replay-recitation-realtime.cjs --wav <recording.wav> --expected 14:19-21 --bias 40 --output <paced-report.json>
node apps/web/scripts/benchmark-recitation-worker.cjs --fixtures research/voice-improvement/2026-10-26-word-following/manifest.json --bias 40 --output <report.json>
node --experimental-strip-types research/voice-improvement/evaluate-word-following.mjs --report <report.json> --fixtures research/voice-improvement/2026-10-26-word-following/manifest.json --output <evaluation.json>
```

For desktop replay, start the local server and add
`--server http://127.0.0.1:8765/`. See the
[Windows setup guide](../../../apps/web/docs/desktop-voice-server.md).

Beating Tarteel requires a larger, held-out benchmark with diverse readers,
word-level human labels, omissions/substitutions/repeats, quiet speech, real phones,
end-to-end latency and false-positive rates. These experiments do not prove that
goal or provide Tajweed grading.

## Verification

`npm run verify` passed: lint (one pre-existing unused-variable warning), typecheck,
workspace tests, Quran data validation and production build. The real WASM worker
smoke passed all 13 checks. Three Python API tests passed. In the actual browser,
both engines connected, switching retained the saved browser pack, and the native
sample confirmed all 10 Al-Fatihah words without console errors or microphone access.

The final 15-case regression retained complete tracking on the ten ordinary reciter
fixtures and the three-repeat rapid fixture. Rapid single Ikhlas was 12/15 in
that run (15/15 in isolation). The three long microphone recordings confirmed
97/97, 49/59 and 80/97 words; the archived baseline was 97/97, 51/59 and 79/97.
These mixed results are why this is not an across-the-board accuracy claim.

One final paced attempt exceeded its deadline; the subsequent completed run is
`final-paced-browser.json`. It confirmed 52/53 visible-passage reference words,
with one missed key. This is a single replay, not a general accuracy percentage.
