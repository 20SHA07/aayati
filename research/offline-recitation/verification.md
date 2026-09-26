# Offline recitation verification — 10 September 2026

## Delivered

The Hifz reader uses a local Arabic FastConformer model through a dedicated sherpa-onnx WebAssembly worker. The voice pack totals 491,791,646 bytes, including its runtime. Microphone input is processed on the device; there is no recognition API, cloud inference, recording upload, or stored microphone recording. Download, retry, cancellation, removal, integrity checking, transcript matching, memorization reveals, and reader controls are integrated.

The production app supports offline reopening and an optional full Quran reading download (approximately 64 MB). The development preview still needs its development server for application files.

## Actual audio and browser checks

- Native inference: Al-Fatihah 1:1–1:3 by Alafasy; all four Al-Ikhlas verses separately and combined, by Alafasy and Husary. Silence produces no transcript.
- Exact bundled WASM and worker: nine checks passed, including real inference, corrupt cache rejection, cached initialization with all network requests failing, stale sessions, audio acknowledgements, final-before-stopped ordering, silence, invalid PCM, and isolated pack removal.
- Browser: the real 16.14-second Al-Fatihah sample passed through the same AudioWorklet and resampler used for microphone capture. It produced exactly `بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم`, confirming ten words and finishing at canonical word `1:3:2`.
- Stop after about five seconds confirmed the first four words, released the audio pipeline, and allowed restart. Opening Settings during a subsequent sample stopped it; returning to the reader showed the ready state and no running timer.
- Browser download cancellation, retry and voice-pack removal passed. Setup layouts were visually checked at small-phone, larger-phone, tablet and desktop widths.
- Production server-off test: downloaded voice and all 1,437 Quran reading files at a dedicated local origin, stopped that test server, verified its HTTP request failed, then reloaded the browser. The application and saved voice engine reopened successfully.
- While that server remained off, the full sample again confirmed all ten words. Hidden verses revealed exactly those ten words and left the remaining words transparent. Right swipe advanced page 1 to 2; left swipe returned to 1. Searching for the previously unvisited page 604 loaded 58 Quran words with the `qcf-v1-page-604` font and no visible error.

![Offline recognition result](C:/Users/Alame/Documents/ChatGPT/Quran/research/offline-recitation/offline-recognition-result.png)

## Regression checks

`npm run lint`, `npx tsc --noEmit`, `npm run build`, `npm run test:recitation`, and `npm run test:offline` passed. The recitation suite includes 28 alignment tests, seven session-protocol tests, and PCM conversion assertions for 16/44.1/48/96 kHz, long-session continuity, non-finite input, and transferred-buffer detachment. The 23 offline support tests cover cache ownership, shell dependencies, incomplete updates, storage errors, complete reading downloads, cancellation and retry.

The full capture test exposed a detached-buffer resampling bug that was fixed before the successful browser runs; its regression test transfers each completed buffer exactly as an AudioWorklet does. The worker protocol test also exposed an empty final result after automatic finalization, which was fixed so stopping during trailing silence preserves the last transcript.

Fresh-install testing exposed a separate app-shell preparation failure. The worker had treated every observed browser resource as mandatory, including optional missing files. Current document dependencies remain mandatory; incidental observed resources are now best effort. Readiness has distinct preparing, saved and failure states, with a retry action and an actionable reason for a required-file failure. The first visit at a new origin after this fix completed shell preparation and both downloads without an error or reload. That final build was tested again with its server stopped: fresh offline reload and the full audio-path sample passed, with the exact ten-word transcript, the final highlight at `1:3:2`, 19 remaining hidden words, and no visible errors.

## Practical limits

Recognition updates reconsider a growing phrase roughly every two seconds plus inference time. Provisional results can revise or predict familiar wording. Only completed phrases confirm progress, and even final speech recognition can be wrong. This system does not assess Tajweed, vowel correctness, or pronunciation.

The tests used a desktop browser and recorded sample audio. They do not establish physical iPhone/iPad/Android microphone quality, battery use, memory pressure, heat or long-session accuracy. Peak memory exceeds the roughly 492 MB download. Quiet speech and continuous noise can affect the energy-based phrase detector. These limitations are documented with reproducible preparation and verification commands in `app/docs/offline-recitation.md` and `app/scripts/offline-recitation-README.md`.
