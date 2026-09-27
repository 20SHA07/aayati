# Voice mapping check — 2026-09-27 (HEAD d7b3081 worker)

Question: does recited audio end up on the right canonical Quran word keys
(locator start → aligner confirmations → reader page follow)?

Method: the benchmark harness (`apps/web/scripts/benchmark-recitation-worker.cjs`)
captured the real worker's partial/final messages for every input
(`replay/*.json` = 33 pace/pitch/noise/volume variants of Alafasy 112,
Husary 112 and the Fatihah sample; `fixtures-head.json` = 12 attributed
fixtures; `builtin-head.json` = built-in samples). Those messages were then
replayed through `apps/web/scripts/replay-voice-mapping.mjs`, which drives
`QuranRecitationLocator` → `RecitationReferenceWindow` →
`QuranTranscriptAligner` exactly as `reader.tsx#receiveTranscript` does,
in both find-start and anchored-start modes. Output: `mapping-head.json`.

## Result: 89/98 replays fully covered; 0 mis-mappings

Every confirmed word key in all 98 replays was the correct canonical key
(no replay confirmed a wrong word). The 9 non-full replays are all ASR text
errors that the aligner surfaced as the intended correction issue:

| Replay | Mode | What happened | Layer |
|---|---|---|---|
| husary112_t0.60, husary112_t0.70_q0.10 | both | ASR turned «اللَّهُ الصَّمَدُ» into «عَنَّ»/«عَمَّا»; aligner blocked at 112:2:1 `skipped` | ASR (0.6–0.7× of an already slow reciter) |
| husary112_p1.18 | both | ASR heard «يَلِدُوا» for «يَلِدْ»; aligner blocked at 112:3:2 `different` | ASR (+18 % pitch) |
| fatihah_t0.60 | find-start | ASR final «بِسْمِ اللَّهِ الرَّحِيمِ» dropped الرحمن, then emitted «الرَّحْمَنِ الرَّحِيمِ» separately; locator started at 1:1:3 and every later key (through 1:3:2) was correct | ASR segmentation at 0.6× |
| Alafasy/Husary_128kbps-112002 | find-start | verse 112:2 is two words; the locator requires a 3-word phrase (design: two-word phrases such as «الله …» are not unique). Anchored mode passes. | by design |

Fixture text metrics (`fixtures-head.json`): recall 1.0 on all 12; precision
< 1 only where noise added a hallucinated tail. Native-pace, ±30 % pace,
±pitch and pink-noise variants map fully for all three sources.

Conclusion: the mapping layers (locator, aligner, reader wiring) behave
correctly on everything the worker produces; residual failures are model
robustness under extreme slow/quiet/pitch conditions, which surface to the
user as a correction prompt rather than a wrong highlight.
