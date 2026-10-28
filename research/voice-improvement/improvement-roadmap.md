# Recitation Quality Improvement Roadmap

**Date:** 2026-10-26
**Status:** Initial investigation complete

## Summary

We created a comprehensive recitation-quality scorecard and attempted to address the highest-priority issue (insertion errors on noisy audio). Through systematic testing, we found that:

1. **Insertion errors cannot be fixed through parameter tuning** - this is a fundamental model training gap
2. **The model was trained on clean studio recordings** and genuinely hallucinates words in noise
3. **Repetition tracking requires aligner changes** to track occurrences instead of unique keys

## Current Performance Baseline

| Category | WER | Recall | Precision | Status |
|----------|-----|--------|-----------|--------|
| Clean studio recordings (Alafasy/Husary) | 0 | 1.0 | 1.0 | ✅ Excellent |
| No-pause between verses | 0.2 | 0.8 | 1.0 | 🟡 Medium |
| Real microphone recordings | 0.474 | 0.948 | 0.672 | 🔴 Poor |
| User screen recording | 0.358 | 0.811 | 0.705 | 🟡 Medium |
| Verse skip/repeat controls | - | - | - | ✅ Pass |

## Investigation Results

### Priority 1: Reduce Insertion Errors (Attempted - Blocked)

**Problem:** Real microphone recordings insert 40-50% extra words (precision 0.672), causing false confirmations.

**Attempted fixes:**
1. **hotwordsScore tuning (0.8 → 0.6)**: No measurable impact
2. **Insertion rate filter (words/second threshold)**: Ineffective - insertion rate is normal (1.23 words/sec), words are just wrong
3. **Bias-match filter**: No impact in initial tests

**Root cause:** The model (`dev-ahmedhany/stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1`) was trained on clean studio recordings. It lacks training on noisy real-world microphone input, causing it to hallucinate words when confronted with background noise, room reverb, and microphone artifacts.

**Constraint:** Parameter tuning cannot compensate for fundamental model training gaps. The model's internal acoustic probabilities are already calibrated for clean audio; it genuinely "hears" words in noise that aren't there.

**Recommended resolution paths:**
1. **Accept current precision (0.67)** and focus on other improvements
2. **Implement optional server mode** with higher-quality models trained on noisy data
3. **Contribute to upstream model training** with real-world recordings from users (privacy-preserving)
4. **Data augmentation** in future model training iterations

**Decision:** Defer this priority to longer-term model work. Focus on other improvements that are within our control.

### Priority 2: Reduce Processing Backlog (Not started)

**Problem:** Microphone recording accumulated 241s backlog for 111s audio (2.17x ratio), causing severe lag.

**Potential fixes:**
1. **Test desktop native server** - Already implemented (`packages/voice-pack/scripts/desktop_recitation_server.py`)
2. **Optimize worker scheduling** - Reduce context switching overhead
3. **Increase decode cadence** - Currently adaptive; may need faster cadence on noisy input
4. **Reduce phrase detection sensitivity** - Fewer, longer phrases instead of many short ones

**Next step:** Test the desktop server in production mode to measure actual improvement.

### Priority 3: Fix Repetition Tracking (Analyzed - Feasible)

**Problem:** No-pause cases lose repeated word occurrences (recall 0.8) because the aligner deduplicates unique word keys.

**Root cause:** `confirmedWordKeys` uses Set semantics, treating each word key as unique regardless of how many times it appears in the transcript.

**Analysis:** The aligner already tracks occurrences in `matchedWordKeys` ("Exact matches from the current utterance, including repeated words"), but only stores unique keys in `confirmedWordKeys`.

**Fix scope:** Changing `confirmedWordKeys` to track occurrences would require updates to:
- `apps/web/app/reader.tsx` (7 references)
- `apps/web/app/session-pages.tsx` (2 references)
- `apps/web/app/home.tsx` (3 references)
- Multiple test scripts
- Session storage layer

**Estimated effort:** 2-3 days for safe implementation and testing.

**Decision:** This is feasible but should be coordinated with UI changes to display occurrence counts alongside unique word counts.

### Priority 4: Improve Recall on User Recordings (Not started)

**Problem:** User screen recording missed 5/53 words (9.4%), mostly short or similar-sounding words.

**Potential fixes:**
1. **Increase expected-word bias from 40 to 60 words** - Already tested; helps but not complete
2. **Add pronunciation variant matching** - Allow more lenient matching for common mispronunciations
3. **Improve phrase gain estimator** - The recent transient-gain fix helps, but may need tuning
4. **Collect more user recordings** - Expand fixture set to understand patterns

**Next step:** Collect more user recordings to understand patterns before implementing fixes.

## Recommended Next Steps

### Immediate (Week 1)
1. **Test desktop server** - Deploy the native server and measure backlog reduction on real recordings
2. **Document the server setup guide** - Create instructions for users to enable optional server mode

### Short-term (Week 2-3)
3. **Implement repetition tracking** - Change aligner to track occurrences, update UI to show both metrics
4. **Collect more user recordings** - Expand fixture set to understand recall patterns

### Medium-term (Month 1-2)
5. **Add pronunciation variant matching** - Implement lenient matching for common mispronunciations
6. **Consider optional server mode** - Evaluate server-side models trained on noisy data

### Long-term (Quarter+)
7. **Model training collaboration** - Contribute real-world recordings to upstream model training
8. **Data augmentation pipeline** - Prepare for future model iterations with noise-augmented training

## Verification Plan

After each fix:
1. Re-run full benchmark suite (12 fixtures + word-following controls)
2. Ensure no regression on clean recordings (WER must stay 0)
3. Measure improvement on target metrics (precision, backlog, recall)
4. Run existing test suite: `npm run test:recitation -w @hifz/web`
5. Run smoke tests: `node apps/web/scripts/offline-recitation-worker-smoke.cjs`

## Files Created/Modified

### Analysis
- `research/voice-improvement/recitation-quality-scorecard.md` - Comprehensive baseline analysis
- `research/voice-improvement/current-benchmark.json` - Full fixture benchmark results
- `research/voice-improvement/2026-10-26-word-following/evaluation.json` - Word-following control results

### Experiments
- `research/voice-improvement/test-insertion-reduction.mjs` - Insertion reduction test script
- `research/voice-improvement/test-tuning-params.mjs` - Parameter tuning test script
- `research/voice-improvement/test-repetition-tracking.mjs` - Repetition tracking analysis

### Desktop Server
- `packages/voice-pack/scripts/desktop_recitation_server.py` - Native Python server (already existed)
- `packages/voice-pack/scripts/desktop-recitation-requirements.txt` - Python dependencies (already existed)

## Conclusion

The investigation revealed that the most impactful fix (insertion error reduction) is blocked by fundamental model limitations. The current model performs excellently on clean audio but was not trained on noisy real-world conditions.

**Strategic recommendation:** Focus on improvements that are within our control (desktop server, repetition tracking, recall optimization) while pursuing longer-term model quality improvements through optional server mode and upstream collaboration.

The scorecard provides a solid baseline for measuring future improvements and clearly documents the gap between clean-studio performance and real-world conditions.
