# Aligner recovery: later re-anchor, early-stop rescue, modern hamza spelling

Candidate: the frozen 2026-10-27 worker, pack, harness and fixtures with only
`packages/recitation-core/src/recitation-alignment.ts` changed
(`provenance-candidate.json` pins every other file to the frozen hashes).

## What changed

1. **Later re-anchor on finals (follow mode).** A final that hits unexplained
   tokens no longer discards the rest of the utterance. It steps to the nearest
   later token that opens three consecutive exact words, at or ahead of the
   cursor within the follow-jump bound. Crossed words are reported; a mid-utterance
   insertion is an added word; leading carry-over audio is stepped over silently.
2. **Early-stop rescue.** When a final stops early, the unbroken run of words its
   own partials heard from the stop point is confirmed (two or more). The cursor
   never passes an unheard word, so the overlapping next utterance can still
   supply it. An earlier version that adopted past gaps regressed the offline
   clip (51 → 50) and was replaced.
3. **Modern spelling of a final hamza on waw.** `ٱلضُّعَفَٰٓؤُاْ` now also matches
   `الضعفاء` (12 distinct words, 16 occurrences); `ٱلۡمَلَؤُاْ`-type endings also
   match `ـأ`. `ٱمۡرُؤٌاْ` and `لُؤۡلُؤٗا` are unchanged.

4. **No flag from unexplained tokens alone.** The session journal and reader no
   longer mark the next word "uncertain" whenever a final has an unmatched token
   (usually a phrase cut mid-word). Offline "flags ever" on the natural clip drop
   4 → 2; a later live session (14:19:1–14:22:19, 72 words) replays with zero flags.
   Reciting now marks only mistakes, as red text with no underline (web and mobile).

## Results (same transcripts, old aligner → new)

| Run | Credit | Unresolved false flags |
| --- | --- | --- |
| Frozen real-time natural clip (`paced-user-frozen.json`) | 29/53 → 49/53 | 24 → 4 |
| Fresh real-time natural clip (`paced-user-rerun.json`) | 48/53 → 51/53 | 5 → 2 |
| Offline natural clip (`worker-benchmark-frozen.json`) | 51/53 → 51/53 | 2 → 2 (ever 3 → 4) |
| Live Edge session 14:19–22, laptop mic (owner's diagnostic, not stored here) | 56 → 64 words | 9 → 1 |

All constructed controls still pass offline and real-time: no false credit,
2/2 deliberate omissions detected, repeats earn no extra credit, unrelated
Al-Fatihah earns nothing.

The remaining open flags are ASR substitutions (`فخارض` for `فقال`, `إلا` for
`لله`, `الذين` for `للذين`) or words absent from the transcript (`جديد`). The
aligner cannot recover those without acoustic evidence.

The live diagnostic also showed browser inference at 39.1 s for 54.6 s of audio
(≈0.72× real time, max queue 1.5 s) on this laptop in Edge, so throughput was
not the limiting factor there. All labels remain provisional single runs.

## Real per-word latency from QUL word timestamps

`qul-word-timing.mjs` turns QUL's Alafasy word timings (api.quran.com recitation 7,
already in `packages/quran-data/assets/recitation-segments/alafasy.json`) into spoken
times for the three Al-Ikhlas fixtures. Each ayah is located in the joined audio by an
exact sample match (`clip-offsets.json`); QUL onsets agree with the audio within
20-60 ms and word ends within about 0.1-0.3 s. Delay is measured from the moment the
reciter finished each word to (a) the word first appearing, tentative or confirmed, and
(b) a final transcript confirming it. Real-clock replay, frozen worker and pack, one run
each on this laptop (single run; not a population measure).

| Fixture | Shown after word end (p50 / p90) | Credited after word end (p50 / p90) |
| --- | --- | --- |
| ikhlas-control | 0.7 s / 1.4 s | 2.3 s / 3.9 s |
| ikhlas-repeat-verse2 | 1.5 s / 2.8 s | 3.9 s / 6.0 s |
| ikhlas-skip-verse2 | 3.0 s / 4.3 s | 5.2 s / 6.4 s |
| **All 43 words** | **1.4 s / 3.7 s** | **3.8 s / 6.0 s** |

No word was shown before the reciter finished it, so nothing is following live yet.
The slow clip makes only 8 long decodes (10.0 s of compute, up to 3.2 s of audio
queued); the fast one makes 23 short decodes (5.3 s). Latency tracks the length of the
phrase window being decoded. The first run of the skip clip overlapped other CPU work and
is kept as `paced-skip-overlapped.json` only to show how sensitive timing is.

### Experiment: commit phrases sooner (3 s / 4.5 s instead of 5 s / 7 s)

Scratch worker copy in `exp/` (frozen worker untouched). Credit stayed correct (no false
credit, 2/2 omissions) but latency got worse overall: shown p50 1.4 s -> 2.3 s, credited
p50 3.8 s -> 4.2 s. Only the already-slow skip clip improved slightly. Committing
earlier adds decodes and overlap re-decoding faster than it shortens windows, so the
bottleneck is decode throughput, not the cut point. Not adopted.

### Next (not started)

Confirm words from stable partials while the phrase is still open, and cut decode cost
(shorter re-decode windows or incremental decoding), then re-measure with this script.

## Words settle before the phrase ends (stablePartialUpdates)

New opt-in aligner option `stablePartialUpdates: 2` (hold-back 1): a word that stayed
matched through two consecutive distinct partials of one utterance, and is not the newest
word of the matched run, is reported in `stableWordKeys`. The web reader and the Flutter
session controller count and colour those words as followed at once and reveal them in
hidden mode; saved credit and review flags still come only from the final transcript.

Before building it, a prototype replayed 7 recordings (three live Edge sessions plus four
real-clock replays, about 330 words): no word settled from partials was ever rejected by the
final, for every setting tried (1-3 partials, hold-back 0-3). 400 randomized fuzz sessions
(inserted garbage, skipped words, double garbles; checked on every partial and final) also
produced no settled word that was absent from the transcript. Neither test can detect a
recognizer that invents an expected word, which equally affects finals.

Per-word delay against QUL timestamps (real-clock replay, one run each, this laptop):

| Fixture | Followed after word end, p50 | Saved credit, p50 |
| --- | --- | --- |
| ikhlas-control | 1.5 s | 2.3 s |
| ikhlas-repeat-verse2 | 2.8 s | 3.9 s |
| ikhlas-skip-verse2 | 4.3 s | 5.2 s |
| **All 43 words** | **2.7 s** | **3.8 s** |

The live browser sessions settled words 3-4 s ahead of their finals (the Node replay decodes
slower than the browser). The remaining delay is how late partial text arrives (words first
appear 1.4 s after they end), so the next gain has to come from decode speed, not from the
settle rule.

## Mistake alarm before the phrase ends: tested, not viable yet

Tarteel (owner's demo video, hidden-words mode) keeps pace with the voice. To see whether the
mistake sound could fire mid-phrase, hold-mode partials were replayed on the same 7 recordings
(all clean recitations, so every alarm the final does not confirm is false):

| Rule | Result |
| --- | --- |
| Same blocked word in 1 partial | 5 alarms, 3 false |
| Same blocked word in 2 consecutive partials | 2 alarms, 1 false |
| Same blocked word in 3 consecutive partials | 1 alarm, 1 false |
| 2-3 later words settled and the expected word never matched | 0 false alarms, but only 1 of 8 final-flagged mistakes caught, 0.4 s early |

Partial transcripts are not reliable enough to sound an alarm. The sound therefore still waits for
the final transcript (every 5-7 s). Making it faster needs a lower-latency recognizer, not a rule.

## Stop-and-wait with Skip word

`QuranTranscriptAligner.skipHeldWord()` (TS and Dart, recorded in conformance) releases a held word
without crediting it; the position moves past it and the open phrase keeps following. The web reader
shows a "Say the highlighted word again / Skip word" bar while it waits, records the word as a hint
and keeps its review flag. `followPastMistakes` now defaults to false (stop and wait), and the
recitation start sheet offers "When I make a mistake: Stop and wait / Keep going".

## Decode cadence experiment (partialMinSeconds 0.6 → 0.3), 2026-10-29

Why: diagnostics show each partial re-decodes the whole phrase, so inference
grows ~100 ms per second of phrase (190 ms at 0 s, 570 ms at 5 s, 755 ms at 7 s;
real-time factor p50 0.11) and partials land roughly every 0.7 s. The WASM
runtime has no pthreads (`numThreads: 1`), so more threads would need a rebuild.
A shorter cadence was the only cheap lever, so the three Ikhlas clips were
replayed on the real clock with a scratch worker (frozen worker untouched).

| clip | shown p50 | followed p50 | saved credit p50 |
| --- | --- | --- | --- |
| control (0.6 s → 0.3 s) | 716 → 782 ms | 1491 → 1798 ms | 2251 → 3248 ms |
| repeat | 1489 → 725 ms | 2849 → 2185 ms | 3862 → 4095 ms |
| skip | 2977 → 979 ms | 4296 → 2320 ms | 5206 → 4916 ms |
| overall | 1386 → 810 ms | 2709 → 2034 ms | 3763 → 3735 ms |

Result: not adopted. The clean control clip got slower, saved credit did not
move, and the repeat/skip gains come from single runs whose baselines vary a lot
run to run (the skip baseline was measured under load earlier). A shorter
cadence also doubles decode work on phones. Real gains need a cheaper decode
(tail-window partials with a cached prefix, or a streaming model), not a timer
change. Raw runs: `exp/paced-*-fast.json`.

## Tail-window partial decoding, 2026-10-29

Scratch worker `exp3/worker-tail.js` (built by `exp3/make-tail-worker.mjs`, frozen
worker untouched): once 2.5 s of uncommitted audio follows a quiet cut, the text up
to that cut is decoded once and cached, and each partial decodes only the audio
after it (`cached text + tail text`). Finals still decode the whole phrase, so
credit semantics are unchanged. Back-to-back real-clock replays on the three
Ikhlas clips, run twice each, alternating with the current worker (`exp3/run.sh`):

| | shown p50 | followed p50 | saved credit p50 |
| --- | --- | --- | --- |
| current worker, run 1 / 2 | 692 / 706 ms | 1897 / 1791 ms | 2959 / 2906 ms |
| tail-window, run 1 / 2 | 603 / 677 ms | 1826 / 1813 ms | 2907 / 2898 ms |

Credit stayed 15/15, 15/15, 13/13. The 31 s natural clip gave the same 52
confirmed words and the same acknowledgement delay (905 ms vs 906 ms, queue peak
1 s in both).

Result: no measurable win, not adopted. On this desktop the worker already keeps
up (decode is ~0.1x real time, queue <= 1 s), so cheaper partials do not move the
user-visible latency; it is bounded by the 0.6 s partial cadence, the word having
to be spoken, and waiting for the phrase final. These runs also show the earlier
0.3 s cadence numbers were mostly run-to-run noise (this session's repeat of the
unchanged worker was ~0.8 s faster on saved credit than the earlier baseline).
Tail-window decoding could still matter on a slow phone where the queue grows;
that needs a device measurement, not another desktop replay.
