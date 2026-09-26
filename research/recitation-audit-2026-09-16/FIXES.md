# Recitation audit fixes

Date: 16 September 2026

The 15 concrete findings in [the audit](./AUDIT.md) have been addressed in the local application. This is a reliability and correctness update. Recognition still compares recognized words with Quran text; it does not grade pronunciation, vowel marks, or Tajweed.

## Changes and acceptance checks

| Audit finding | Result | Verification |
|---|---|---|
| 1. Reading shown words counted as memory | Each recording segment stores its display mode and hints. Changing mode pauses and drains the old segment first. Reading credit is retained; visible or hinted words do not earn unaided memory credit. Shown corrections retain their hint status after pause, page turn, and saved-session reload. Phonetic transliteration is hidden in memory mode. | Reader integration tests cover both mode directions, hints, automatic pause, reload, and a fresh unhinted attempt. Progress and goal tests cover mixed sessions and midnight. |
| 2. Repetition errors pointed forward | Errors inside a repeated phrase stay attached to the repeated word. Earlier credit is preserved, and forward progress waits for repair. | Substitution, insertion, omission, failed retry, partial revision, and repaired repetition regressions. |
| 3. Basmala stalled at chapter boundaries | Complete Basmala handling applies at verified new-chapter boundaries, including same-phrase and next-phrase transitions. Chapter 9 remains a separate case. | All 113 chapter transitions plus protection against arbitrary opening speech and skipped words. |
| 4. Next-page words were lost | The full canonical word text loads before microphone capture. A bounded reference window is extended synchronously before matching each transcript, independently of display-page loading. The new text file is included in offline preparation. | Every one of 77,429 word keys/texts compared with the 604 source pages; delayed/failed display-page, cross-page, cancellation, range-boundary and duplicate-final tests. |
| 5. Short uncertain phrases stalled silently | A neutral prompt explains that the next word was unclear and asks the reader to pause and repeat. The existing Hear verse action remains available. Uncertainty does not become a definite mistake alarm. | A two-word uncertain phrase holds at the right word, gives no false warning, and clears after correction. |
| 6. Automatic pause cancelled the alert | Stopping input can let its one short mistake cue finish. Manual stop, leaving the reader, and cleanup still cancel playback. | Reader integration uses the real warning player, alongside its lifecycle tests. Physical speaker/autoplay behavior remains device-dependent. |
| 7. Broken voice files could not recover | Invalid cached files are evicted and fetched once again. Voice-pack removal works in failed/unloaded states without starting the engine. | Oversized/short bodies, hash failure, partial responses, broken streams, cancellation and removal tests. |
| 8. Interrupted upgrades stranded offline recognition | A new manifest is promoted only after verified assets initialize and are saved. Download failure falls back to the saved pack. Failed initialization/storage preserves the previous offline entry. | Failed upgrade, quota, initialization, offline fallback, version conflict and scoped cleanup tests; real-WASM offline initialization. |
| 9. Unrelated saves hid unsaved progress | Storage status includes every pending session. Activity/review surfaces retain the warning and provide retry actions; downloads remain available. | Failed save followed by unrelated save/removal, retry-all and durability tests. |
| 10. Retrying overwrote newer review choices | Dirty memory, incoming checkpoints and saved review choices are reconciled. Reader retry restores the accepted record. Legacy untimestamped flags no longer become new mistakes merely because an old journal checkpoints later. | Dismiss/reopen/schedule, word-evidence, legacy flag, retry and reload regressions. |
| 11. Withdrawn voice-search guesses remained | Every voice revision replaces the voice-owned query, including empty text. Empty finals stop search with a retry message. Typing ends voice ownership. | Empty partial/final, typed query, pending permission, navigation and no-reading-credit tests. |
| 12. Voice/speed silently changed | Settings and playback share four supported voices and six speeds, including 1.75×. Unsupported saved values remain visible and require an explicit replacement before playback. | Practice/settings tests and production-browser selection carried from practice into Settings. |
| 13. Switches had no behavior | Unimplemented session/connection/test feedback switches and Tajweed coloring controls were replaced with availability explanations. Working mistake sound/vibration controls remain. | Settings capability tests and browser inspection of the feedback page. These unavailable features were not implemented or advertised as working. |
| 14. Book view exposed font codes | Decorative calligraphy is hidden from assistive text. Revealed words expose canonical Arabic with language information; hidden words stay out of the accessibility tree. | JSX regressions and production-browser accessibility tree: hidden text absent, one hinted Arabic word exposed, full canonical Arabic exposed in visible mode. Visual calligraphy checked. |
| 15. Guidance and metadata contradicted behavior | Tutorials, feature/subscription pages, recording-storage guidance, model notice and preparation metadata now describe working paths. A test checks tuning metadata against runtime constants. | Capability tests, metadata guard, TypeScript, lint and production build. |

An additional concurrency precaution gives each document its own recording-owner identity rather than reusing a token that another tab could copy. The existing crashed-owner lease remains in place.

## Verification

The standard suites pass **280 tests**, plus the PCM conversion assertions:

- Recitation: 127 tests (69 alignment, 7 protocol, 51 capture/cache/reference/segmentation/warning).
- Sessions, Reader and review: 96 tests.
- Practice, search and settings: 34 tests.
- Offline support: 23 tests.
- Quran integrity: 604 pages, 77,429 words, 6,236 verses and all 604 page fonts validated.
- TypeScript, whole-application lint and final production build pass.

The actual worker and vendored WASM additionally pass **9 smoke checks**, including fresh offline initialization. Fresh known-audio fixtures retain 10/10 clean, 10/10 quiet and 30/30 repeated final words. These are recorded samples running in a Node harness, not physical microphone trials. Details and raw results are in [voice reliability evidence](../recitation-fixes-2026-09-16/voice-changes.md).

Production-browser checks used an isolated localhost origin. The Book page, hidden/revealed accessibility text, four-voice catalog, 1.75× selection retained in Settings, unavailable-feedback explanation and console were checked. After rebuilding and reloading the final app, visible phonetic transliteration was checked to disappear when memory mode was enabled. No warning/error appeared in these inspections. Spoken output from a physical screen reader was not tested. The temporary test tab and preview server were closed afterward.

The historical audit reproduction scripts intentionally describe the old defects. They are not the repaired system's acceptance suite. Current acceptance tests are the normal scripts listed in the application's package file. Final check logs are saved beside this report as `fix-*-final.log`.

## Remaining limits

- Feedback waits for enough phrase evidence. This update does not make the recognizer an immediate word-level pronunciation judge.
- Recognition accuracy across speakers, mistakes, background noise and real phones still needs an expert-reviewed audio/device evaluation. Long sessions, heat, battery, Bluetooth and low-memory behavior remain unmeasured.
- Old sessions did not record every mode change or hint. They remain compatible, but missing historical evidence cannot be reconstructed accurately.
- A stronger audio filter was evaluated and rejected after a recognition fixture failed its acceptance check. The original converter remains shipped; weak high-frequency filtering remains an open measured limitation. This experiment does not establish that filtering alone caused the loss.
- Browsers without shared Web Locks keep older voice caches conservatively. Browser storage is still local, and export is not a complete import/restore workflow.
- Longer restarts, self-correction within one unbroken final phrase, streaming recognition and smaller models remain separate evaluated improvements, not completed features.

The work is saved locally. No deployment or external publication was performed.
