# Recitation system audit
Date: 16 September 2026  
Scope: the current local application, its audio pipeline, matching, reader behavior, practice, persistence, offline recovery, accessibility, and verification evidence.

## Verdict

**Useful for a private beta, with correctness and recovery fixes needed before users can rely on its mistake feedback.** The code has good protections against invented progress, but passing tests currently overstate coverage of realistic reading behavior. The biggest product gap is that it recognizes phrases and compares text; it does not independently verify how each word was pronounced.

This was an audit, not an implementation pass. Production source was left unchanged. Audit reports, focused reproductions, synthetic audio fixtures, build output, and logs were added. Audited file hashes are in [source-hashes.json](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/source-hashes.json). No Git repository or CI configuration was available to establish a commit/release baseline.

The findings below separate **reproduced defects**, **measured limitations**, and **improvements needing evaluation**. P2 means a defect to fix in the next reliability pass; P3 means lower-priority guidance/metadata work. No P0 security incident was established by this review.

## How the system understands a recitation

1. After a user action, the browser prepares an AudioWorklet before requesting microphone access, then captures mono audio in approximately 100 ms packets.
2. Audio is converted to 16 kHz and sent to a local worker. Session IDs, utterance IDs, sequence acknowledgements, and limits protect against old or excessive input.
3. An adaptive energy detector chooses phrase boundaries. It is sensitive to sound energy, rather than a trained speech-versus-noise classifier.
4. A roughly **492 MB model/runtime pack** runs on the device CPU through WASM. The current phrase is decoded repeatedly. This is whole-phrase inference, even though the user sees incremental text.
5. Arabic text is normalized: vowel marks and some orthographic distinctions are removed. Exact words and narrowly permitted spellings are matched to canonical chapter/verse/word positions.
6. Partial guesses can reveal tentative words and retract them. Final packets can confirm words, create review suggestions, pause the microphone, and turn pages.
7. A journal and browser-local storage save confirmed words, durations, review choices, and resume positions. Samples are excluded from genuine progress. Short recognized issue text may be saved; microphone recordings and full transcripts are not.

A final transcript means the model has finished that phrase. **It does not establish that the spoken word, vowels, articulation, or tajweed were correct.** The same recognizer can miss a correct word or predict an expected word. That distinction must shape the UI, evaluation, and any future grading claim.

## Reproduced defects and recommended changes

### 1. P2 — Visible reading is still counted as memorization

**Trigger:** start with words hidden, then show them during recording; or pause, show words, and resume the same session.

**Observed:** newly read visible verses retain the session's memorization label. In the Reader reproduction, Al-Fatihah 1:2 was included in memorized-verse coverage after the words were made visible. The reverse switch can also leave hidden practice labelled as ordinary reading.

**Cause:** mode belongs to the whole session. Resuming spreads the previous session without applying the new mode; changing the eye toggle does not change journal attribution. See [reader-session.ts:48](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader-session.ts:48), [reader.tsx:487](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:487), and [recitation-sessions.ts:220](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/recitation-sessions.ts:220).

**Fix:** store mode per segment or evidence interval and begin a new segment when display mode changes. Store hint usage separately. Preserve reading credit while distinguishing visible, assisted, and unaided practice. Acceptance: both directions of switching, both while live and across resume, attribute only the correct words to each mode.

### 2. P2 — An error during repetition can blame a word never spoken

**Trigger:** recite “بسم الله الرحمن الرحيم” correctly, then repeat “بسم الله الرحمن العظيم”.

**Observed:** the warning points to **الحمد (1:2:1)** instead of **الرحيم (1:1:4)**. That can create a false review item and pause at the wrong position.

**Cause:** a failed match inside a backward repetition is moved to the forward cursor before error classification. See [recitation-alignment.ts:335](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/recitation-alignment.ts:335) and [recitation-alignment.ts:403](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/recitation-alignment.ts:403).

**Fix:** retain the expected position inside the repeated phrase; distinguish a finished repetition from an error within it. Acceptance: substitutions, additions, and omissions during repeats point to the appropriate repeated position without awarding new forward credit.

### 3. P2 — Basmala between chapters can stall correct reading

**Trigger:** finish chapter 112, then recite “بسم الله الرحمن الرحيم قل أعوذ برب الفلق” in the next final phrase.

**Observed:** no new words are matched; all eight are ignored and tracking stays at 113:1:1.

**Cause:** complete opening-phrase handling applies only at the beginning of the entire aligner session. See [recitation-alignment.ts:291](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/recitation-alignment.ts:291).

**Fix:** recognize the complete basmala at a verified chapter boundary with exact following evidence, accounting for chapter 9 and the canonical basmala in Al-Fatihah. Do not turn this into a general ability to skip arbitrary leading speech.

### 4. P2 — Words can be lost when speech reaches an unloaded page

**Trigger:** the microphone is already running while the next page's reference text is still pending, and a final phrase crosses that boundary.

**Observed:** a reproduction containing the final four words of page 1 and first five of page 2 confirms only four. Adding page 2 afterward does not recover the five; replaying the same final is ignored as a retired packet.

**Cause:** reference prefetch begins after microphone startup, while the aligner cannot preserve an unprocessed suffix. See [reader.tsx:514](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:514), [reader.tsx:525](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:525), and [recitation-alignment.ts:151](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/recitation-alignment.ts:151).

**Fix:** prepare sufficient contiguous reference text before capture and maintain a buffer ahead of the cursor. If references are pending, retain a bounded unprocessed suffix tied to its original packet. Do not broadly replay already committed results. Acceptance: delayed/failed page fetches, cross-page phrases, and retry produce neither lost words nor duplicate credit.

### 5. P2 — Short uncertain phrases can stall without explaining what to do

**Trigger:** select 112:2, enable pause-on-mistake, and supply “الله أكبر” where the expected verse is “الله الصمد”.

**Observed:** only the first word is credited and the next position remains 112:2:2. A generic review item is saved, but there is no repeat prompt, no warning sound, and the microphone keeps listening.

**Cause:** two exact anchor words are required for a classified issue. The reader's main repeat/pause feedback responds to classified issues or explicit blockers, not this uncertainty. See [reader.tsx:294](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:294), [reader.tsx:445](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:445), and [reader-session.ts:102](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader-session.ts:102).

**Fix:** keep the conservative matcher, but show a separate “I could not hear the next word clearly” state with a retry action. Explain that automatic pause applies when there is enough evidence. Avoid turning every low-confidence result into an accusation of a mistake.

### 6. P2 — Automatic pause cancels the mistake sound

**Trigger:** enable both mistake sound and automatic pause, then produce a classified issue.

**Observed:** the notification is queued, then stopping the microphone synchronously cancels it before playback can begin.

**Cause:** [reader.tsx:446](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:446) calls notify, then stopRecitation calls warning.stop at [reader.tsx:540](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:540). The warning player's asynchronous callback checks a generation invalidated by that stop.

**Fix:** separate microphone lifetime from the single authorized feedback cue. Add an integration test using the real warning player with both settings enabled; the current mocked warning collector cannot detect this interaction.

### 7. P2 — Some corrupt voice-pack files cannot recover through Retry

**Trigger:** a cached asset is longer than its declared size.

**Observed:** two simulated retries through the real cache reader fail, with zero cache deletions and zero network fetches. Pack removal is only shown when the engine is ready, so the error screen offers no effective targeted recovery.

**Cause:** oversize/read-loop failures occur before the code that deletes invalid cached bodies. See [recognizer-worker.js:92](C:/Users/Alame/Documents/ChatGPT/Quran/app/public/offline-recitation/recognizer-worker.js:92), [voice-pack-sheet.tsx:38](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/voice-pack-sheet.tsx:38), and [use-offline-recitation.ts:330](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/use-offline-recitation.ts:330).

**Fix:** evict every invalid cached asset, retry once from the network, and make “Repair/remove voice pack” available without loading the failed engine. Preserve reading history and other caches.

### 8. P2 — An interrupted upgrade can strand the working offline model

**Trigger:** an old voice pack is complete; a new manifest loads but its new model files fail to download; the device then goes offline.

**Observed:** the new incomplete manifest remains selected. The old assets still exist, but offline initialization fails.

**Cause:** the new manifest is saved before its model files are verified and initialized. See [recognizer-worker.js:145](C:/Users/Alame/Documents/ChatGPT/Quran/app/public/offline-recitation/recognizer-worker.js:145).

**Fix:** stage the new version, promote it only when complete, and retain a last-known-good version until promotion succeeds. Clean obsolete versions deliberately so repeated upgrades do not accumulate hundreds of megabytes each.

### 9. P2 — A successful unrelated save can hide unsaved progress

**Trigger:** saving session A fails; later, saving or removing session B succeeds.

**Observed:** the global storage warning clears even though A's latest words exist only in memory. Reloading loses those unsaved words. The original Reader can retain its own unsaved strip, but other surfaces no longer receive an accurate global warning.

**Cause:** the store publishes the latest operation's error rather than deriving status from all pending records. See [recitation-sessions.ts:357](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/recitation-sessions.ts:357) and [recitation-sessions.ts:449](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/recitation-sessions.ts:449).

**Fix:** expose per-session durability and an overall pending-save count. Clear warnings only when all relevant dirty records are durable. Provide retry-all and an export escape path.

### 10. P2 — Retrying an old save can erase a newer review choice

**Trigger:** a checkpoint fails, a later “false alarm” dismissal also remains unsaved, storage recovers, and the Reader retries its older checkpoint.

**Observed:** the dismissal disappears from both memory and disk while the retry reports success.

**Cause:** stale checks and merging consult persisted data but miss the newer dirty in-memory record. See [recitation-sessions.ts:415](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/recitation-sessions.ts:415) and [reader.tsx:331](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:331).

**Fix:** reconcile disk, dirty memory, and incoming evidence using explicit field/event versions. Refresh the journal from the accepted merged result. Acceptance: retries preserve newer dismiss/reopen/schedule decisions as well as confirmed words.

### 11. P2 — Voice search retains a guess the recognizer withdrew

**Trigger:** an utterance has a nonempty partial followed by empty corrected partial/final output.

**Observed:** the old search query remains. A real shipped-model probe on white noise produced “نهاية الدرس” temporarily, then withdrew it. The Reader reproduction proves that the withdrawn query survives.

**Cause:** [reader.tsx:421](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:421) only writes nonempty recognized text.

**Fix:** replace voice-owned text on every accepted revision, including empty output. Keep typed text ownership separate. An empty final should offer a clear retry/no-match state. This noise probe produced **no confirmed phantom Quran progress**.

### 12. P2 — The chosen reciter or speed can silently change

**Trigger:** Settings selects Yasser Al-Dosari and 1.75×; the user opens practice playback.

**Observed:** actual practice playback uses Husary Mujawwad at 1×, while saved settings retain the original selections.

**Cause:** Settings offers sixteen reciters and 1.75×; the practice component supports four reciters and a smaller speed list. See [settings-pages.tsx:146](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/settings-pages.tsx:146) and [reader-practice.tsx:23](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader-practice.tsx:23).

**Fix:** use one catalog for playback and Settings. Implement, disable, or explain unsupported choices; never silently substitute a different voice.

### 13. P2 — Several visible switches have no matching behavior

Session start/stop sound and vibration, connection feedback, spot-test feedback, and Tajweed colors are saved preferences with no runtime consumers. Mistake sound and vibration are implemented and are separate from this finding.

See [settings-pages.tsx:133](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/settings-pages.tsx:133), [settings-pages.tsx:200](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/settings-pages.tsx:200), and [app-model.ts:81](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/app-model.ts:81).

**Fix:** connect supported events or remove/clearly disable the controls. Reconsider a network-loss alarm for recognition that runs offline. Tajweed coloring and tajweed grading are separate capabilities.

### 14. P2 — Book layout exposes font codes instead of accessible Quran words

**Observed in the production browser:** word 1:1:1 has text “ﭑ”, no Arabic word label, and no accessible hidden state even when visually hidden. The first four Quran words appear as font codes in the accessibility tree.

**Cause:** the visual calligraphy code is the span's only text; Arabic labels are supplied for verse-action buttons, not words. See [reader.tsx:844](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/reader.tsx:844).

**Fix:** keep decorative font glyphs separate from canonical accessible Arabic text, mark the language, and design hidden/revealed states for screen-reader users. Validate with an actual screen reader; this audit observed the DOM/accessibility tree, not spoken assistive output.

### 15. P3 — Guidance and model metadata contradict current behavior

The tutorial says random testing is unavailable although it works. Some premium copy lists Tashkeel feedback or recording playback without clear qualification at entry. The shipped manifest/NOTICE still describe old recognition intervals and thresholds.

See [settings-pages.tsx:109](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/settings-pages.tsx:109), [settings-pages.tsx:220](C:/Users/Alame/Documents/ChatGPT/Quran/app/app/settings-pages.tsx:220), and [model-manifest.json:50](C:/Users/Alame/Documents/ChatGPT/Quran/app/public/offline-recitation/model-manifest.json:50).

**Fix:** audit every claim against a working path and generate tuning metadata from the actual runtime configuration. Use “recognized words” and “review suggestions” consistently.

## Measured limitations and improvements requiring evaluation

### Feedback speed

Fresh actual-worker tests on the current desktop retained all expected words for the three selected known fixtures: 10/10 clean, 10/10 quieter, and 30/30 synthetic continuous/repeated words. However, the first final occurred at **11.6 seconds of supplied audio**, while a first partial could appear at 0.8 seconds. The largest individual decode took about 2.65–2.92 seconds.

These are different measures: audio position is not elapsed browser delivery time, and the benchmark's simulated backlog is not observed microphone lag. A 30-second unbroken phrase can reach the worker's hard boundary before finalization. Immediate wrong-word stopping is therefore not supported by the present evidence.

Improve endpoint detection carefully, instrument actual end-to-end latency, and compare any streaming candidate against the same held-out recordings. Do not simply make the matcher stricter or shorten every phrase: either can increase false stops.

### Recognition quality and uncertainty

Current evidence is dominated by correct professional recordings and synthetic variants. It does not establish mistake-detection precision/recall on children, learners, accents, natural quiet speech, background recitation, multiple speakers, or deliberate wrong vowels/words.

Create teacher-reviewed recordings with consent and explicit ground truth. Measure false acceptance, false rejection, error-position accuracy, repair success, and time to useful feedback separately from ordinary word error rate. Version the data, model, and thresholds. Use calibrated abstention before treating model confidence as a reliable score.

The existing text matcher removes vocalization. Pronunciation, makhraj, tajweed, and tashkeel assessment require additional validated acoustic evidence and an expert-reviewed specification; they cannot be recovered merely by tightening text comparisons.

### Noise handling and resampling

Five seconds of synthetic white noise briefly produced a guessed Arabic phrase, then finalized empty. Hum also finalized empty. Both still consumed several seconds of desktop inference. A trained speech detector or better conservative gating could save processing, but must preserve quiet voices and long vowels.

The exact current resampler folds a 10 kHz tone at 48 kHz into 6 kHz at the 16 kHz output with only **5.92 dB attenuation**. That establishes weak filtering; it does not establish a measured recognition error increase. Evaluate a stronger low-pass resampler using spectral tests and noisy speech before changing it.

### Repeating and correcting naturally

The backward window is eight words by default. Longer verse restarts need clearer supported behavior. Within a single finalized phrase, the matcher intentionally stops at the first unresolved word and does not accept a later self-correction. This protects credit, but feels rigid to a reader who corrects themselves immediately.

Design explicit restart/retry behavior and test longer repetitions, similar verses, joining/stopping, and self-correction without silence. Do not silently jump to a different verse or relax sequential credit to conceal uncertainty.

### Phone performance and storage

The approximately 492 MB download is not peak memory. Verified buffers, model weights, WASM memory, and temporary tensors overlap. Real iPhone/iPad/Android microphone behavior, low-memory failure, startup time, Bluetooth, battery use, heat, and thirty-minute practice have not been established.

Set a supported-device matrix after measurement. Consider smaller/quantized models only if they preserve the required recognition behavior. Show useful loading/recovery feedback, estimated space, and evidence-based device compatibility.

The session store rewrites JSON in localStorage and should be measured with large histories. Transactional storage, bounded event logs, and import/restore would improve long-term reliability. Export currently gives a copy but no complete restoration workflow.

A conditional concurrency risk also exists when two documents use the same copied session owner token. The store-level reproduction shows the guard is bypassed for identical owners; an actual browser duplicate/opener path was not reproduced. Treat it as a required multi-tab test, not an established real-world data-loss incident.

## What is already working well

- Canonical word identities prevent repeated words from inflating unique coverage.
- Provisional guesses do not directly become saved confirmed progress.
- Progress stops at unresolved gaps instead of crediting words beyond them.
- Normal stop, reader exit, and hidden-page paths release hardware and retain a bounded final drain. The audit did not establish an ordinary navigation final-loss defect.
- Samples are excluded from real progress; review dismissal does not award reading credit.
- Cached assets have pinned size/hash checks, and recognition remains local.
- Practice playback cleans up old callbacks; random tests consume questions only after successful navigation.
- Date handling uses local calendar days and splits continuous listening at midnight.
- Exact nearby repetition sweeps across all 604 pages found no uncertain outcomes for the tested 3–8-word exact phrases.

Retain these protections while fixing the edge cases.

## Verification performed

| Check | Result and boundary |
|---|---|
| Recitation suite | 102 tests plus PCM assertions passed; includes 60 alignment, 7 protocol, 35 capture/segmentation/warning checks |
| Sessions suite | 73 passed |
| Practice/search suite | 27 passed |
| Offline suite | 23 passed |
| Stored real-transcript replay | 6 passed; these replay prior model output rather than new microphone audio |
| Quran integrity | 604 pages, 77,429 words, 6,236 verses, 604 page fonts validated |
| TypeScript, lint, production build | Passed |
| Fresh actual worker/model | Clean, quiet, synthetic continuous, white-noise and hum probes executed |
| Production browser | Dashboard, Book reader, hidden controls, voice setup, accessible word text and console inspected on an isolated localhost origin; no console warnings/errors in that inspection |
| Focused audit reproductions | Wrong repetition location, basmala transition, reference exhaustion, display-mode attribution, short-phrase feedback, stale voice query, storage recovery, playback settings, corrupt cache, interrupted upgrade |

The normal named suites account for **225 tests plus PCM assertions**. Their passing state does not negate the new defect reproductions. Several integration tests use deterministic browser/voice doubles, so they do not measure actual acoustic accuracy, autoplay policy, phone rendering, or device memory.

Fresh evidence is saved beside this report. Some audit scripts intentionally assert the defective current output: a passing audit reproduction means the bug was reproduced, not repaired.

## Recommended order

1. **Correctness and recovery:** fix findings 1–4 and 7–10; add regression cases before changing behavior.
2. **Clear feedback:** fix silent uncertainty, pause/sound interaction, and withdrawn voice-search text. Make settings and reciter choices match actual capabilities.
3. **Accessible and truthful UI:** fix Book text semantics and remove contradictory guidance.
4. **Real-world evaluation:** collect the speaker/device/mistake matrix and report error-specific metrics. Add actual-model regressions to release checks.
5. **Performance improvements:** evaluate streaming, stronger resampling, better speech detection, and smaller models against that matrix.
6. **Learning features:** persist hints/attempt history, improve longer restarts and review scheduling, and add validated backup restoration.

The first concrete fix should be **per-segment practice attribution**, together with the already reproduced visible/hidden switching cases. In parallel, correct repeated-word error placement and voice-pack upgrade recovery. These changes improve trust without replacing the recognizer.

## Evidence files

- [Voice pipeline findings and benchmark interpretation](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/voice-pipeline-findings.md)
- [Persistence and practice findings](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/progress-practice-findings.md)
- [Actual model benchmark](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/voice-worker-benchmark.json)
- [Actual noise/hum output](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/noise-worker-benchmark.json)
- [Cache and resampler probes](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/voice-edge-probes.cjs)
- [Alignment reproductions](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/alignment-probes.mjs)
- [Reader integration reproductions](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/audit-reader-2026-09-16.mjs)
- [Playback preference reproduction](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/audit-practice-settings-2026-09-16.mjs)
- [Storage reproductions](C:/Users/Alame/Documents/ChatGPT/Quran/research/recitation-audit-2026-09-16/repro-progress-practice.mjs)


