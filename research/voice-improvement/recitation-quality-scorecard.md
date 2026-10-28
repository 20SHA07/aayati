# Recitation Quality Scorecard

> Update, 2026-10-27: the training-distribution explanation below is a
> hypothesis, not an established root cause. This report does not independently
> verify which acoustic conditions the model was trained on. A concrete worker
> scheduling defect was subsequently found: retained overlap could bypass the
> adaptive decode interval before new audio reached the hard commit bound.
> Also, concatenated final transcripts can include deliberate acoustic overlap;
> raw insertion counts are not the same as false canonical progress. Counting
> each canonical word key once is intentional, including when a reader repeats it.

**Date:** 2026-10-26
**Worker SHA256:** 4dc4e16a0f914ed760a9f8426a9d749da3e86d1634cc550d87471b72cb5c3822
**Pack Version:** arabic-fastconformer-v1.1-offline-phrase-6-9d5590ebfac0
**Test Mode:** Offline replay (not browser latency)

## Update 2026-10-26: Insertion Reduction Attempts

**Attempted fixes:**
1. **hotwordsScore tuning (0.8 → 0.6)**: No measurable impact on insertion errors
2. **Insertion rate filter (words/second threshold)**: Ineffective because insertion rate is normal (1.23 words/sec), words are just wrong
3. **Bias-match filter**: No impact in initial tests

**Root cause identified:** The current model (`dev-ahmedhany/stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1`) was trained on clean studio recordings. It lacks training on noisy real-world microphone input, causing it to hallucinate words when confronted with background noise, room reverb, and microphone artifacts.

**Constraint:** Parameter tuning (hotwordsScore, beam search, filters) cannot compensate for fundamental model training gaps. The model's internal acoustic probabilities are already calibrated for clean audio; it genuinely "hears" words in noise that aren't there.

**Recommended path forward:** The insertion error problem requires either:
- A model trained on noisy conditions (data augmentation or real-world recordings)
- Server-side higher-quality models (as discussed in optional server mode)
- Accepting current precision (0.67) and focusing on other improvements

This section documents the exploration; the worker remains unchanged.

## Executive Summary

The current worker achieves **excellent accuracy on clean reciter recordings** (WER 0 on 10/12 clean fixtures) but has **significant gaps on real-world conditions**:

| Category | Performance | Priority |
|----------|-------------|----------|
| Clean studio recordings (Alafasy/Husary) | WER 0, perfect recall/precision | ✅ Baseline |
| No-pause between verses | Recall 0.8, WER 0.2 | 🔴 High |
| Real microphone recordings | WER 0.474-1.017, many insertions | 🔴 High |
| User screen recording | WER 0.358, missed 5/53 words | 🟡 Medium |
| Verse skip/repeat controls | Correct behavior preserved | ✅ Pass |

## Detailed Results

### Clean Studio Recordings (Alafasy & Husary, Surah Al-Ikhlas)

| Recording | Words | Recall | Precision | WER | Processing (s) |
|-----------|-------|--------|-----------|-----|----------------|
| Alafasy 112:1 | 4 | 1.0 | 1.0 | 0 | 4.2 |
| Alafasy 112:2 | 2 | 1.0 | 1.0 | 0 | 3.6 |
| Alafasy 112:3 | 4 | 1.0 | 1.0 | 0 | 4.9 |
| Alafasy 112:4 | 5 | 1.0 | 1.0 | 0 | 5.8 |
| Alafasy complete | 15 | 1.0 | 1.0 | 0 | 21.6 |
| Husary 112:1 | 4 | 1.0 | 1.0 | 0 | 8.5 |
| Husary 112:2 | 2 | 1.0 | 1.0 | 0 | 5.4 |
| Husary 112:3 | 4 | 1.0 | 1.0 | 0 | 7.2 |
| Husary 112:4 | 5 | 1.0 | 1.0 | 0 | 9.6 |
| Husary complete | 15 | 1.0 | 1.0 | 0 | 28.6 |

**Assessment:** Perfect performance on ideal conditions. This is our baseline.

### No-Pause Edge Cases

| Recording | Words | Recall | Precision | WER | Issue |
|-----------|-------|--------|-----------|-----|-------|
| Alafasy no-pause (1x) | 15 | 0.8 | 1.0 | 0.2 | Misses repeated word occurrences |
| Alafasy no-pause (3x) | 45 | 0.8 | 1.0 | 0.2 | Same pattern, scaled |

**Assessment:** The aligner correctly prevents double-counting unique word keys, but this loses actual repeated word occurrences in the transcript. Users who repeat words for emphasis won't get credit for the repetition.

### Real Microphone Recordings

| Recording | Words | Recall | Precision | WER | Issue |
|-----------|-------|--------|-----------|-----|-------|
| diag-ibrahim-0930 | 97 | 0.948 | 0.672 | 0.474 | Many insertion errors (137 predicted vs 97 expected) |

**Issues identified:**
- 92/97 words correctly recognized (good recall)
- 45 extra words inserted (poor precision)
- High WER despite good recall due to insertions
- Processing time very high (352s for 111s audio) - severe backlog

**Assessment:** The model is over-confident on noisy input, inserting words that weren't spoken. This causes false positive word confirmations in the UI.

### User Screen Recording (Tarteel clip, Surah Ibrahim 14:19-21)

| Metric | Value |
|--------|-------|
| Reference words | 53 |
| Confirmed words | 48 (90.6%) |
| Missed words | 5 |
| False confirmations | 0 |
| WER | 0.358 |
| Processing time | 64s for 27s audio |

**Missed words:**
- 14:19:11-12 (both heard as "وياتي")
- 14:20:2 (heard as "هذا")
- 14:21:2 (heard as "الا")
- 14:21:6 (heard as "الذين")

**Assessment:** Better than microphone recordings but still misses ~10% of words. The alignment correctly avoided false confirmations.

### Word-Following Controls (Surah Al-Ikhlas)

| Control | Expected | Spoken | Confirmed | False | Pass/Fail |
|---------|----------|--------|-----------|-------|------------|
| Skip verse 2 | 15 | 13 | 13 | 0 | ✅ Pass |
| Repeat verse 2 | 15 | 15 | 15 | 0 | ✅ Pass |
| Unrelated (Fatiha) | 15 | 0 | 0 | 0 | ✅ Pass |

**Assessment:** The tracker correctly handles omissions, repetitions, and unrelated audio. No regression from recent changes.

## Performance Metrics

### Responsiveness (Simulated Backlog)

| Recording | Audio (s) | Max Backlog (s) | Backlog Ratio |
|-----------|-----------|-----------------|---------------|
| Clean (short) | 2-5 | 1.8-2.4 | 0.4-0.5x |
| Clean (complete) | 13-25 | 6.4-10.3 | 0.5-0.6x |
| No-pause 3x | 36 | 21.2 | 0.59x |
| User recording | 27 | 38.4 | 1.42x ⚠️ |
| Microphone | 111 | 241.1 | 2.17x 🔴 |

**Assessment:** Clean recordings keep up well. Real-world audio falls behind significantly, with the microphone recording accumulating over 2 minutes of backlog. This will feel laggy to users.

### First Response Latency

| Category | First Text (s) | First Final (s) |
|----------|----------------|-----------------|
| Clean recordings | 1.4-2.8 | 2.6-5.4 |
| No-pause | 1.4 | 5.0 |
| User recording | 1.6 | 5.2 |
| Microphone | 2.2 | 8.2 |

**Assessment:** Initial text appears quickly (1.4-2.8s), but final confirmation takes 3-8s. This is acceptable for phrase-based feedback.

## Highest-Impact Fixes

### Priority 1: Reduce Insertion Errors on Noisy Audio

**Problem:** Real microphone recordings show 40-50% extra words inserted (precision 0.672), causing false word confirmations.

**Root Causes:**
1. Model over-confidence on noisy input
2. Insufficient language model constraint during decoding
3. Phrase amplification may be amplifying noise along with speech

**Potential Fixes:**
1. **Increase decoding beam size or add length penalty** - Higher beam search cost discourages excessive insertions
2. **Tune hotwords score bias** - Current 0.8 may be too permissive for noisy conditions
3. **Add post-decode filtering** - Reject transcripts with >30% insertion rate before alignment
4. **Improve noise gate** - Better silence detection before phrase triggering

**Expected Impact:** Reduces false confirmations, improves precision from 0.67 to >0.85

### Priority 2: Fix Repetition Tracking

**Problem:** No-pause cases lose repeated word occurrences (recall 0.8) because the aligner deduplicates unique word keys.

**Root Cause:** Aligner confirmed-word tracking uses Set semantics, treating each word key as unique regardless of how many times it appears in the transcript.

**Potential Fixes:**
1. **Track occurrence-level confirmations** - Map word keys to occurrence counts from the transcript
2. **Add repetition-aware scoring** - Credit repeated words when the transcript shows multiple occurrences
3. **Separate unique vs total word credit** - Show both metrics in the UI

**Expected Impact:** Users who repeat words for emphasis or practice get full credit

### Priority 3: Reduce Processing Backlog on Real Audio

**Problem:** Microphone recording accumulated 241s backlog for 111s audio (2.17x ratio), causing severe lag.

**Root Causes:**
1. Many more decode cycles on noisy input (134 decodes vs ~20 for clean audio)
2. High per-decode cost on longer phrases
3. Possible CPU contention with browser

**Potential Fixes:**
1. **Increase decode cadence interval** - Currently adaptive; may need faster cadence on noisy input
2. **Reduce phrase detection sensitivity** - Fewer, longer phrases instead of many short ones
3. **Use the desktop native server** - Avoids browser overhead (already implemented)
4. **Optimize WASM worker scheduling** - Reduce context switching overhead

**Expected Impact:** Backlog ratio from 2.17x to <1.2x on real audio

### Priority 4: Improve Recall on User Recordings

**Problem:** User screen recording missed 5/53 words (9.4%), mostly short or similar-sounding words.

**Root Causes:**
1. Acoustic ambiguity in user's pronunciation
2. Limited expected-word bias may not help enough
3. Possible gain/amplification issues on quieter segments

**Potential Fixes:**
1. **Increase expected-word bias from 40 to 60 words** - Already tested; helps but not complete
2. **Add pronunciation variant matching** - Allow more lenient matching for common mispronunciations
3. **Improve phrase gain estimator** - The recent transient-gain fix helps, but may need tuning
4. **Collect more user recordings** - Expand fixture set to understand patterns

**Expected Impact:** Recall from 90.6% to >95% on user recordings

## Recommended Next Steps

1. **Immediate (Week 1):** Implement Priority 1 fix (reduce insertions) - tune decoding parameters and add insertion-rate filtering
2. **Short-term (Week 2):** Implement Priority 3 fix (reduce backlog) - test desktop server in production, optimize worker scheduling
3. **Medium-term (Month 1):** Implement Priority 2 fix (repetition tracking) - redesign confirmation tracking to handle occurrences
4. **Ongoing:** Collect more user recordings to expand test coverage and validate fixes

## Verification Plan

After each fix:
1. Re-run full benchmark suite (12 fixtures + word-following controls)
2. Ensure no regression on clean recordings (WER must stay 0)
3. Measure improvement on target metrics (precision, backlog, recall)
4. Run existing test suite: `npm run test:recitation -w @hifz/web`
5. Run smoke tests: `node apps/web/scripts/offline-recitation-worker-smoke.cjs`

## Appendix: Raw Data

- Full benchmark: `research/voice-improvement/current-benchmark.json`
- Word-following evaluation: `research/voice-improvement/2026-10-26-word-following/evaluation.json`
- Fixture manifests: `research/voice-improvement/manifest-all.json`, `research/voice-improvement/2026-10-26-word-following/manifest.json`
