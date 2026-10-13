# On-device Quran word following

Open the Quran reader and tap the microphone. Choose **Download / load voice pack**, then **Start reciting**. The pack is approximately 491.8 MB including the browser runtime. **Try a sample · Al-Fatihah** tests the engine without requesting microphone access.

**Find my starting place** is enabled by default in Recitation settings. At the start of a new ordinary recitation, read a few words from anywhere in the Quran. The app waits for a finalized, exact phrase of at least three canonical words that identifies one passage, then opens that page directly. Repeated phrases need more words; partial guesses and Basmala alone cannot choose a page. Words heard while locating are credited only after a unique location is confirmed.

Once found, that position stays locked for the session, including pause/resume. Later unrelated speech cannot trigger another Quran-wide search. **Start new session** allows a new starting place. Saved sessions with existing progress, explicit practice ranges, sample tests and word-review retries keep their established scope. The search retains only bounded recognized text in memory and uses the already downloaded canonical Quran text; it makes no external request for speech.

To follow strictly from a chosen verse, turn **Find my starting place** off, open its verse actions and choose **Recite from here**. Searching for a verse also sets this selected starting position. The reader follows Arabic page order: swipe right for the next page, left for the previous page.

## What runs locally

The browser processes microphone sound in an AudioWorklet, converts it to mono 16 kHz PCM, and transfers small buffers to a dedicated worker. The worker runs the bundled Arabic speech model with sherpa-onnx WebAssembly on the device CPU. There is no recognition server, API key, audio upload, saved recording, or training upload.

Audio arrives in 100 ms batches. The first provisional decode is eligible after 800 ms of buffered speech; subsequent intervals adapt to measured inference cost, with headroom for incoming audio. Queued input is coalesced before decoding the latest prefix. Each new phrase resets the short initial interval instead of inheriting the previous long phrase's cost. Device inference and browser scheduling add to these intervals.

Partial transcripts can change or predict a familiar phrase early. Current exact tentative words appear with a distinct soft highlight, including in hidden-word mode, and retract when a revised partial no longer matches. Only final transcripts confirm counts, save progress, flag skipped words, and trigger automatic page turns. Normal phrase endings use a 640 ms quiet period; after four seconds of context, a 280 ms relative-energy valley can end the phrase sooner, and a lone brief energy blip does not restart the measured pause. A phrase still running at ten seconds is committed at the center of its quietest measured 200 ms valley and its tail continues as the next utterance, so no decode window grows beyond the model's reliable range. The 30-second hard safety bound remains for input without a usable pause. This is cumulative phrase recognition, not a cache-streaming acoustic model. Final results can also contain errors; word following is not proof of correct recitation.

The Quran matcher uses canonical `chapter:verse:position` keys, Arabic spelling normalization, exact nearby anchors, and a bounded search for repetitions and evidence of an omitted word. It does not grade Tajweed, Tashkeel, or pronunciation. Review marks indicate words to revisit, not proven recitation mistakes.

After the starting place is established, word following is sequential. By default a likely omission or different word is marked for review and following keeps crediting the later words; repeating the word clears the mark. Turning off "Keep following after a mistake" restores the hold, where the active and next positions wait at the first missing word and later words earn no credit until it is heard. A revised partial can remove a temporary hold. Unrelated or uncertain text also cannot advance the reference, but it does not by itself trigger a mistake sound. The tracker cannot reliably distinguish an actual omission from speech the model failed to recognize.

A gentle 260 ms two-note cue plays once per unresolved word after a final microphone result. Changing partial guesses do not sound or rearm it; a settled correction or a new session does. Normal stop, navigation, hidden tabs, and sample tests are silent. Settings → Mistake Feedback controls the sound and its Bounce/Chime/Soft effect; its preview uses the same synthesis. Sound is generated locally in a separate output-only AudioContext prepared from the start gesture. It is never digitally connected to recognition input. Browser playback restrictions may still keep it silent, so the word and repeat prompt remain visible.

## Diagnostics

Settings → Recitation → **Troubleshooting → Record a diagnostic log** is an opt-in capture for one recitation session. While it is on, the app keeps in memory: the 16 kHz mono microphone PCM actually delivered (up to ten minutes; extra audio is dropped and counted), every recognized partial and final, worker telemetry (speech onset, phrase endpoint reasons, per-decode inference time and gain, skipped decodes), microphone constraints and settings, and reader events such as locating, page turns, and alignment summaries. **Raw microphone** disables the browser's echo cancellation, noise suppression, and automatic gain for the next session when browser processing is suspected of distorting recitation.

Nothing is uploaded or written to site storage; the recording lives only in memory for the current session and is replaced by the next session. After stopping, open the voice panel and choose **Save diagnostic files (JSON + WAV)** to download `hifz-voice-diagnostic-<timestamp>.json` and `.wav`, or leave to discard them.

Replay a saved WAV through the real worker and model offline:

```sh
node scripts/benchmark-recitation-worker.cjs --wav <exported.wav> --expected 2:1-5 --label owner-2026-09-27 --output ../../research/<dir>/replay.json
```

`--expected <chapter>:<firstVerse>-<lastVerse>` builds the canonical word list for that range from the page data. The report scores normalized exact-word coverage like the bundled fixtures.

## Downloads and offline use

- Model and runtime files are pinned and checked against SHA-256 hashes. Completed files are reused after cancellation or retry. A storage failure is shown to the user.
- The production build saves the app shell, canonical word reference, recognition bootstrap, and sample. A separate optional **66 MB Quran reading pack** saves all 604 page fonts, page data, Arabic chapter text, canonical word reference, and English translation.
- First-time setup distinguishes preparation from completion. If a required app file cannot be saved, the reading panel shows the file and reason with **Prepare app for offline use** to retry. Optional incidental browser requests do not block saving the required app files.
- Recognition-pack removal and Quran-pack removal affect separate caches. Reading preferences and bookmarks are retained.
- Downloads are specific to the browser and site address. Browser storage can be evicted, particularly under storage pressure or private browsing.
- Development mode at `localhost:3000` still needs the development server for app files. Production service-worker caching is deliberately disabled during development to avoid serving stale code.

For a production test, run `npm run build`, then `npm start -- --port 43173` (or another unused port). Open that address, load the voice pack, and download the Quran reading pack. Normal deployment requires HTTPS for microphone and offline storage; localhost is accepted for local testing.

## Lifetime and recovery

Recording begins only after the user starts it and permits microphone access. The worklet module is prepared before opening the microphone so the initial words are not lost during module loading. Stop, reader exit, tab hiding, page exit, device interruption, and component cleanup release microphone hardware immediately. Normal stop/navigation then drains already-captured PCM and waits for the final result before retiring the worker, with bounded flush/recognition timeouts. Explicit cancellation and engine errors still retire immediately. Browser process termination may prevent asynchronous draining. Late packets from an old session, duplicate finals, and corrections to earlier utterances cannot restart progress.

Audio queues are bounded. A device that accumulates more than 12 seconds of unprocessed input stops with an explanation instead of growing memory indefinitely. Model loading has a progress watchdog, and failed downloads or engine initialization can be retried.

## Verification

Run `npm run test:recitation`, `npm run test:offline`, `npx tsc --noEmit`, and `npm run lint` for the application checks. See `../../packages/voice-pack/scripts/offline-recitation-README.md` for model verification and exact native/WASM audio smoke commands.

The exact-worker protocol check is:

```sh
node --expose-gc scripts/offline-recitation-worker-smoke.cjs
```

This executes the actual worker source and bundled WASM in a Node VM. It uses a Cache Storage stand-in and local asset responses; it is not browser automation. All nine checks passed in 12.74 seconds:

- Corrupt cached bytes fail SHA-256 verification, are removed, and never produce `ready`.
- The real model and verified runtime initialize through the worker.
- The Al-Fatihah PCM sample produces the expected three-verse transcript; every audio sequence is acknowledged, and the final result precedes `stopped`.
- Audio from an old session produces no result, error, or acknowledgement.
- Stop after automatic finalization does not erase the transcript with an empty result for silence.
- A fresh worker initializes from cached assets when every network fetch throws.
- Eight seconds of silence produce no transcript.
- Non-finite PCM is rejected with the matching session error.
- Removing the voice pack preserves unrelated caches.

The report is `public/offline-recitation/worker-smoke-result.json`. Separate native and WASM smoke scripts assert the complete Al-Fatihah transcript and empty results for two and eight seconds of silence. The desktop Node WASM test loaded in about 1.39 seconds; individual cumulative decodes took about 0.29 seconds for a two-second prefix and 1.54 seconds for the full 16.14-second sample. These timings do not measure browser download time, microphone latency, or phone performance.

Application tests cover Arabic normalization, canonical word identity, silence/nonmatches, replaced partials, repeated phrases, duplicate finals, skipped words, strict progression, neighboring pages, stale session packets, PCM rate conversion, offline caches, interrupted downloads, and pack removal. Native audio checks covered Al-Fatihah 1:1–1:3 by Alafasy, plus all four Al-Ikhlas verses separately and combined for both Alafasy and Husary. One Husary partial incorrectly ended with `أعلم` at four seconds and corrected to `أحد` at six seconds, illustrating why partials remain provisional. The browser sample test followed and confirmed the ten words of Al-Fatihah 1:1–1:3; browser download cancellation, retry, and pack removal also passed.

The production browser test also passed with its dedicated local server stopped: a fresh reload opened the app, the engine initialized from its saved pack, and the sample ran through the same AudioWorklet/resampler used by the microphone. The result was exactly `بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم`, confirming all ten canonical words through `1:3:2`. With hidden verses enabled, those ten words became visible while the remaining words stayed hidden. A right swipe opened page 2, a left swipe returned to page 1, and searching for the previously unvisited page 604 loaded its text and dedicated calligraphy font without a server. Browser stop/restart and leaving the reader during the sample also passed. These sample checks do not request microphone permission or test a physical microphone.

These checks are not a population accuracy benchmark or a held-out-reciter evaluation. Physical iPhone/iPad/Android microphone performance, memory pressure, battery use, background noise, and long-session heat still require device testing. The roughly 492 MB download is not the peak memory requirement: decoded model parameters, WASM memory, cached byte buffers and temporary tensors require additional memory. The runtime is single-threaded WASM SIMD on the CPU and does not use WebGPU.

Phrase boundaries use DC-removed energy in 20 ms blocks, a recent noise estimate, onset hysteresis, and valleys relative to the recent voice level. Quiet ambient sound from a completed pause is carried into the next onset estimate to reduce spurious trailing phrases. This is an adaptive energy detector, not a trained speech detector. A voiced phrase receives bounded peak normalization before inference (maximum 32×, target peak 0.5), while captured PCM remains unchanged. Normalization never compounds across partial decodes and silence is not passed to the recognizer. Sustained noise, abrupt volume changes, and the forced 30-second boundary can still cause errors. Stop finalizes the current voiced phrase. No overlapping audio is replayed as fresh speech.

The exact matcher also compares a stronger nearby backward phrase before consuming an ambiguous repeated word as forward progress. Text alone cannot disambiguate every genuinely repeated consecutive phrase. See `research/voice-improvement/` at the repository root for the before/after worker snapshots, fixture provenance, measured results, and validation limits.

## Model provenance

The Arabic FastConformer model is derived from [dev-ahmedhany/stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1-sherpa](https://huggingface.co/dev-ahmedhany/stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1-sherpa), source revision `2efcdd746b5470480de0787ba781e5622c080fc1`, licensed CC-BY-4.0. The published export lacked necessary metadata and a blank-token entry. Its regular-attention cache export did not produce reliable short-chunk recognition in our tests; the advertised streaming delay and upstream accuracy claims do not describe this app's adaptation.

The local conversion preserves trained tensors and regular-attention bounds, freezes empty cache inputs for a complete utterance, exposes all output frames, and removes the cache-history trim that otherwise drops the first 160 ms. NeMo per-feature normalization is applied by sherpa's offline recognizer. Boolean `Trilu` masks are expressed through equivalent coordinate comparisons and `And` because that kernel is absent from the bundled runtime. The exact adaptation and all seven asset hashes are recorded in `public/offline-recitation/model-manifest.json`.

The matching JavaScript wrapper and generic offline WASM come from the official [k2-fsa offline WASM space](https://huggingface.co/spaces/k2-fsa/web-assembly-vad-asr-sherpa-onnx-zh-zipformer-ctc), pinned at `9d5fc71d88ab1222ed1af2274fb194592af48455` (2026-03-12). Its embedded ONNX Runtime is 1.17.1. The WASM binary is unchanged; the generated model-package preloader is removed from the JavaScript glue so the worker can supply verified local files. The source space's Chinese model and VAD model are not bundled.

Model/runtime license texts and attribution ship in `public/offline-recitation/NOTICE.md` and `licenses/`. The optional EveryAyah test recording is separately attributed; the model's CC-BY-4.0 license does not relicense that recording. Reproducible preparation scripts are included. Python is used only for preparation and verification, not by the running app.

Serve the large model files as binary assets from the same origin, preserving the manifest paths. Hosting platforms with a per-file limit below the approximately 459 MB encoder need appropriate large-file/object storage routing. No cloud inference is required.
