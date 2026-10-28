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
