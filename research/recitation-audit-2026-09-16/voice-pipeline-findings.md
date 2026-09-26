# Voice pipeline audit — 2026-09-16

Scope: microphone lifecycle, AudioWorklet and conversion, result protocol, worker/model and phrase boundaries, voice-pack caching, service-worker interaction, available accuracy/performance evidence. Audit only; production code was not modified.

## What the system actually does

The browser prepares an AudioWorklet before opening the microphone, captures mono PCM, emits 100 ms packets, and converts to 16 kHz. A same-origin worker loads a roughly 491.8 MB SHA-256-pinned Arabic model/runtime. It runs a single-thread CPU WASM recognizer on the entire current phrase repeatedly, then sends text to a separate canonical Quran matcher. This is not acoustic word grading or true streaming inference. Partial transcripts are replaceable; only finals can earn confirmed credit. The model is a locally adapted Quran-trained FastConformer, not Tarteel's proprietary recognizer. No user audio goes to an inference service.

Healthy controls include exact session/utterance gating; immediate hardware stop with bounded tail drain; stale-result rejection; 12-second pending-audio fail-stop; 30-second PCM bound; retryable short downloads; cache hash verification; separate model vs reading caches; silence/DC/click tests; and a clear UI note that word following does not assess Tajweed/pronunciation.

## Confirmed findings

### P2: Corrupt oversize voice-pack cache cannot recover through Retry

- `app/public/offline-recitation/recognizer-worker.js:92–104`: a cached asset longer than its manifest size throws inside the read loop. The cache deletion logic only covers short bodies and hash mismatch at lines 110–118, so the bad item stays.
- Audit probe called the real `readAsset` twice against an oversized cached response. Both calls failed; **zero deletions and zero network fetches** occurred. Evidence: `voice-edge-probes.json` / `voice-edge-probes.cjs`.
- Recovery UI makes this worse: `app/app/use-offline-recitation.ts:101–107` terminates the failed worker; `app/app/voice-pack-sheet.tsx:38` exposes Remove downloaded voice pack only when ready; `app/app/use-offline-recitation.ts:330–334` also needs an existing worker. Thus an error can require clearing site data manually.
- Fix: evict any invalid cached body (including read/size failures), retry once from the network, and expose targeted pack removal while unloaded/error without requiring a loaded recognizer. Preserve reading history.

### P2: An interrupted model upgrade replaces the last usable offline manifest early

- `app/public/offline-recitation/recognizer-worker.js:145–155` saves the fetched manifest to the shared bootstrap cache before validating/downloading its assets at 165–173 and before readiness at 219.
- Audit probe seeds a complete old cache, serves a new manifest, fails its asset download, then disables the network. The bootstrap now says `new-incomplete`; the old asset remains cached, but both online-failed and offline retry report network unavailable. Evidence: `voice-edge-probes.json`, `interruptedUpgrade`.
- Fix: stage manifest/assets, then atomically promote the manifest only after successful verification/initialization; retain a last-known-good fallback. After successful upgrades, retire obsolete model caches deliberately rather than keeping another roughly 492 MB per version indefinitely.

### P2: Pause-on-mistake cancels the very sound intended to announce the mistake

- `app/app/reader.tsx:446` calls `warning.notify(issueKey)`; 448–450 immediately calls `stopRecitation` when pause-on-mistake is enabled; `stopRecitation` synchronously calls `warning.stop()` at 540.
- `app/app/use-recitation-warning.ts:112–118` schedules every warning with `ready.then`, even an already-resolved ready promise. `stop()` at 137–145 invalidates the generation and closes the context before that microtask runs. Consequently sound+automatic-pause cannot produce its cue. Existing warning tests correctly prove that stop suppresses pending warnings but do not cover this feature interaction.
- Fix: separate mic stop from this one authorized cue's lifetime. Add a reader-level test with the real warning player and both settings enabled.

### P2: Retracted voice-search guesses can remain visible

- `app/app/reader.tsx:421–425` updates the query only when recognized text is nonempty. Empty corrected partial/final messages therefore cannot retract an earlier guess.
- Actual shipped model on five seconds of synthetic white noise (no speech, peak .005) produced partial **نهاية الدرس** at 0.8 seconds of audio, revised it to empty at 2.4 seconds, and finalized empty at 5.4 seconds. `noise-worker-benchmark.json` records all packets.
- This probe did **not** produce confirmed phantom Quran progress. It does demonstrate a stale search string and that non-speech can reach the model.
- Fix: replace the voice-owned query on every accepted packet, including empty corrections, without erasing a subsequently typed user query. Handle an empty final as an explicit no-match/retry state.

### P2 improvement: Current sample-rate conversion has weak anti-alias filtering

- `app/public/audio/pcm-resampler.js:13–21` integrates each small sample bin (box averaging), rather than applying a strong low-pass filter before decimation.
- Exact shipped converter probe: a 10 kHz sine at 48 kHz becomes 6 kHz at 16 kHz with only **5.92 dB** attenuation; 14 kHz folds to 2 kHz at **15.87 dB** attenuation. One kHz is retained at −0.05 dB. Tests currently prove rate/continuity, not spectral quality.
- Potential impact: high-frequency room/device noise folds into the recognition band when the browser cannot supply 16 kHz. The probe establishes aliasing, not a measured word-error increase.
- Improvement: use a bounded polyphase/FIR low-pass resampler and add spectral rejection/passband tests plus actual noisy-speech comparisons before shipping it.

### P3: Shipped model metadata and public notice disagree with the worker

- `app/public/offline-recitation/model-manifest.json:50–52` says partial interval 2 seconds and silence endpoint 1.2 seconds; `NOTICE.md:64–69` repeats these values and claims a fixed RMS .003 threshold.
- Actual worker uses initial .8-second interval/adaptive .8–8 seconds (`recognizer-worker.js:271`), adaptive energy (`67–87`), and 640 ms silence or 280 ms valleys after four seconds (`314–315`). `app/docs/offline-recitation.md` is mostly current, so the public attribution link gives the stale description.
- Fix: use one source for runtime tuning metadata and accurately describe adaptive behavior in the shipped notice.

## Important reliability/evaluation gaps

1. **Final text is not proof of a correct spoken word.** The ASR is trained on Quran audio; model mistakes can resemble expected words. Current tests mainly cover correct professional recordings, not deliberate substitutions, missing syllables, children, learner accents, breathy voices, background TV/Quran playback, multiple speakers or real noisy microphones. Test false accept/reject rates with reviewed held-out recordings before trusting mistake scoring. No Tajweed/Tashkeel/makhraj claim is justified.
2. **Corrections are phrase-delayed.** Every actionable issue requires a final; the fresh sample's first final occurs after 11.6 seconds of audio, despite a first partial at .8 seconds. A long unbroken phrase can wait up to the 30-second bound plus inference. “Stop at the wrong word” cannot mean immediate acoustic interruption with this architecture. Test shorter endpoints carefully; cutting words can damage accuracy. Consider a validated streaming model or timestamp-aware stable evidence layer.
3. **Adaptive energy is not speech detection.** The noise/hum probes both enter actual inference and use about four seconds of desktop processing per five seconds of noise. White noise briefly invents a phrase, then retracts. A learned VAD or conservative speech probability gate might reduce unnecessary compute/false hints; must be evaluated against very quiet Quran recitation and long vowels.
4. **Phone fit is unmeasured.** The download is 491.8 MB; peak memory exceeds that because cache byte arrays, model buffers, WASM weights and temporary tensors overlap (`recognizer-worker.js:96,164–217`). No physical iPhone/iPad/Android microphone, peak-memory, battery, heat, Bluetooth or long-session benchmark is established. Available reports expressly acknowledge this. Qualify supported devices; measure startup peak RSS/WASM heap and end-to-end lag. Quantized or genuinely streaming candidates need accuracy validation, not blind substitution.
5. **Default tests are largely model-independent.** `test:recitation` tests alignment/protocol/capture and segmentation with fake recognizers. Actual worker smoke and benchmark scripts are separate manual commands; six recorded transcript checks replay old output. Add a small actual-model regression gate, versioned evaluation fixtures, and a broader periodic acoustic evaluation.
6. **No calibrated confidence is used.** The benchmark sees native token timestamps/log probabilities, but worker `recognizer-worker.js:266` emits only text. A calibrated abstain/retry policy could reduce unsupported certainty. Raw log probabilities are not trustworthy confidence scores without evaluation.
7. **Hard page termination remains best-effort.** Hook `stop(true)` correctly retains the gate and drains capture/final output; it is not cancellation. The reader's interruption path does not demonstrate lost finals. A browser killing/freezing the process can still prevent asynchronous draining; existing docs say so. Do not file the ordinary hide/navigation flow as a confirmed loss bug.

## Verification performed now

- `npm run test:recitation`: **60 alignment + 7 protocol + 35 capture/segmentation/warning tests passed**, plus the PCM conversion assertions. The 77,429-word test uses exact canonical text, not microphone audio.
- `npm run test:offline`: **23 passed**. Expected negative-test cache errors appeared in output.
- Fresh actual worker + shipped WASM benchmark on Intel Core i7-13700H, Windows x64, Node v22.18.0. Worker SHA-256 `04ad9284a422063137f74c80713298c9617032e69042ba71eaf9f1cc75a358d8`. Model load 5.895 seconds in the local cache/network stand-in; no real download latency measured.

| Fixture | Final words | First partial / final audio position | Processing wall | Largest decode | Max simulated arrival-to-completion |
|---|---:|---|---:|---:|---:|
| Existing Al-Fatihah 1:1–3 sample | 10/10, no extras | .8 s / 11.6 s | 9.983 s | 2.650 s | 2.782 s |
| Same sample at .02 gain (−34 dB), no extra noise | 10/10, no extras | .8 s / 11.6 s | 10.506 s | 2.918 s | 3.139 s |
| Synthetic continuous/repeated sample | 30/30, no extras | .8 s / 11.6 s | 38.291 s | 2.824 s | 4.682 s |

Raw report: `voice-worker-benchmark.json`. These are narrow known fixtures, not population accuracy or measured browser mic latency. The benchmark's virtual queue bypasses the live hook's backpressure and cannot certify device usability. Noise-case canonical coverage metrics in `noise-worker-benchmark.json` are intentionally meaningless because those fixtures contain no words; use the raw transcripts/decodes only.

Audit probes and generated synthetic WAVs live only in this report directory. Production files are unchanged.
