# Research-based recitation and practice improvements

Research inventory: [75 capabilities and ideas, with 39 source URLs](../../research/tarteel-features.md). It distinguishes Tarteel's shipped features, early testing releases, user requests, and source-access limitations. Public Instagram retrieval was throttled; the report does not claim to have inspected every post or website.

## Implemented in this change

- Final-phrase suggestions distinguish a skipped word, a different word, and an extra word. Forward progress waits at the unresolved position.
- Partial hypotheses remain replaceable. A revised guess never creates saved reading credit. Arabic spacing, orthographic variations, and breath repetitions have regression coverage.
- Optional microphone pause at a final suggestion; restarting resumes at that exact word.
- Brief green feedback when a final correction is heard, with a setting to disable it. Optional vibration accompanies a new suggestion on supported devices.
- Hidden-word practice with one-word and whole-verse hints. Hints begin at the selected reading position, skip already heard words, use a separate hint color, and never count as recitation evidence.
- A practice range keeps the chosen chapter and verse boundaries, stops after its last confirmed word, shows the hint count across page turns, and can be restarted.
- Random one-verse tests within a chosen range. A persisted shuffled bag visits every selected verse before refilling. Failed or cancelled navigation does not consume a question.
- Listening from four verified EveryAyah reciter sources, separate per-verse and whole-range repetition counts, speed controls, and optional gaps for repeating aloud.
- Playback stops on close, stop, hidden page, or practice launch. Failed playback has a retry path; late callbacks cannot restart retired audio.
- Full Quran phrase search in Arabic and the included Saheeh International English translation, with matching text highlighted and up to 20 results. All 6,236 source verses retain their exact text.
- On-device voice search routes recognized words to search and does not create recitation records or reading credit.
- Actual shared-phrase comparison replaces a hard-coded color example. Matches require at least three consecutive normalized Arabic words, exclude the original verse, and highlight matching groups in both texts.
- Review filters for due today, all waiting, reviewed, false alarms, and all history. Sort by recency or the number of sessions flagging a word.
- False-alarm dismissal, reviewed/reopen choices, and undo that preserves newer reading evidence. Marking reviewed or dismissing a suggestion never adds recitation credit.
- Explicit review dates: today, tomorrow, or next week. Dates are local calendar dates, not a promised push notification or adaptive spaced-repetition model.
- Per-session and whole-history JSON/CSV downloads containing validated records, review decisions, and derived progress. Short recognized mistake fragments are saved locally, capped at 500 characters. Microphone recordings and full transcripts are not stored.
- Historical review highlights now use real saved sessions. The dashboard's testing card opens the actual practice controls.
- The search index becomes available offline after caching, alongside the existing offline Quran and voice pack support.

## Verification

- `npm run test:recitation`: core alignment, PCM, protocol, capture, segmentation, and sound feedback.
- `npm run test:sessions`: 73 checks including journal, review management, 25 reader integration scenarios, and voice-search isolation.
- `npm run test:practice`: 27 checks including audio lifecycle, cancelled navigation, search index integrity, similarity, shuffled questions, and hint boundaries.
- `npm run test:offline`: 23 checks including cached search-index availability.
- Recorded-worker transcript replay: six real stored-recognition scenarios retain their expected final-word coverage.
- Actual local voice-worker smoke test: model loading, sample recognition, silence, offline reload, corrupt-pack detection, and stop/protocol handling passed.
- `npm run validate:quran`: all 604 pages, 77,429 words, 6,236 ayahs, and 604 fonts validated.
- TypeScript, ESLint, and production build checks.
- Browser checks at desktop and 390×844: invalid ranges, live streamed playback completion, practice launch, hints, Arabic and English search, reference navigation, and shared-phrase display.
- Final production-server browser check confirmed that the dashboard testing card opens the new practice screen.

## Practical limits

These changes improve the app's existing local recognition model; they do not reproduce Tarteel's proprietary model. A small test corpus cannot prove perfect performance across voices, accents, background noise, or physical microphones. A recognized match is a text match, not a judgment of pronunciation, tashkeel, or tajweed. Full grading, multi-riwayah support, saved microphone recordings, teacher/group accounts, cloud sync, and background push delivery need separate capabilities and are not claimed as implemented here. Streaming reciter audio needs internet; local reading and voice recognition depend on their downloaded packs.
