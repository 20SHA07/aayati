# Voice reliability changes — 16 September 2026

## Shipped

- Corrupt cached voice files are evicted on oversized/short bodies, bad hashes, partial HTTP responses, and stream-read errors. The worker retries once from the network. Failed attempts roll back their download byte count; cancellation does not delete a valid cache.
- A new model manifest is committed only after all assets are verified, initialization succeeds, and the full pack is saved. Download failure falls back to the previously saved pack. Initialization or quota failure preserves the old offline entry. Changed bytes cannot overwrite the saved pack under an unchanged version name.
- Successful durable upgrades prune old voice caches only while a shared Web Lock serializes pack loading/removal across documents. Browsers without Web Locks retain old caches conservatively. Quran caches and unrelated application storage are untouched.
- Voice-pack removal is available when unloaded or failed and works directly through Cache Storage, without requiring the damaged recognizer to initialize. It cannot interrupt an active recording. Failed deletion can be retried; cancelled asynchronous removal cannot delete a newly started pack.
- Public tuning metadata, the attribution notice, and the reproducible model-preparation script now describe the existing adaptive timing accurately. A regression test compares the manifest with actual worker constants. **Model weights, phrase boundaries, normalization and recognition behavior were not changed.**

## Verification

- New `app/scripts/test-recitation-cache.cjs`: **9 passing tests**, including repair, offline fallback, failed initialization, quota failure, protected cleanup, unchanged-version conflict, invalid manifest, and tuning consistency.
- `app/scripts/test-recitation-capture.mjs`: **14 passing tests**, including three new removal/recovery lifecycle cases.
- Original PCM conversion tests passed after restoring the original converter. Segmentation checks passed with unchanged tuning. Targeted lint passed before final shared checks; the root task runs final whole-application validation.
- Actual shipped worker and vendored WASM smoke: **9/9 passed in 13.38 seconds**, including exact Al-Fatihah audio, offline fresh initialization, invalid PCM and corruption, stale session rejection, stop ordering, silence, and removal limited to voice caches. Evidence: `worker-smoke-result.json`.
- Fresh actual-model benchmark on the existing clean sample, the same sample at .02 amplitude, and synthetic repeated/continuous sample: **10/10, 10/10 and 30/30 final words**, no inserted words. First final remained at **11.6 seconds of supplied audio**. Evidence: the first three scenarios in `voice-worker-benchmark.json`.

Those recognition cases run the real worker/WASM with known recordings inside a Node VM, not a physical microphone. They do not establish phone memory/heat/battery performance, population recognition accuracy, immediate wrong-word feedback, or pronunciation/Tajweed grading. Download/model recovery tests use deterministic cache/network stand-ins; the real-WASM smoke additionally validates successful cached offline loading.

## Evaluated but not shipped: stronger anti-alias resampling

A bounded phase-indexed FIR candidate improved synthetic frequency rejection: at 48 kHz, a 10 kHz tone was attenuated by about 107.6 dB instead of the current 5.9 dB, while a 6 kHz voice-band tone changed by about −0.02 dB. Continuity, tail flushing and bounded lookahead checks passed.

However, one controlled resampling/model fixture failed the recognition acceptance check: the Husary Al-Ikhlas recording passed through synthetic 96 kHz conversion and this candidate produced **10 of 15 expected words**. The converted clean/quiet Al-Fatihah cases and a high-frequency-tone case still produced 10/10. This is insufficient evidence to replace the established converter. It is not a controlled attribution of the loss to the FIR alone; the synthetic rate-conversion path is also part of the experiment.

**The original production PCM resampler was restored.** No speculative VAD/model changes were made to rescue this candidate. Its implementation, spectral probe, preparation recipe, generated fixtures and raw output remain only in this research directory for later controlled comparison. The final four scenarios in `voice-worker-benchmark.json` are this rejected experiment, not claims about shipped microphone accuracy.
