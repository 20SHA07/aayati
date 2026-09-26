# Starting-place detection — 16 September 2026

Implemented a one-time Quran-wide starting-place search for ordinary new recitations. It is enabled by default through **Settings → Recitation → Find my starting place**.

## Behavior

- Waits for a finalized exact phrase containing at least three canonical Quran words and identifying one passage. Repeated phrases require more words; provisional guesses cannot select a page.
- Opens the identified page directly, forward or backward, and begins word following at the actual heard word. Earlier words receive no credit.
- Locks before replaying the recognized phrase or loading the page. Later speech cannot relocate the session. Pause/resume keeps the established place, including when ordinary implicit session resumption is disabled.
- **Start new session** allows discovery again. Explicit practice ranges, review retries, samples, and saved sessions with progress keep their established scope.
- Handles complete opening phrases and Basmala at verified adjacent surah boundaries without awarding noncanonical word credit.
- Manual stop, navigation, and leaving cancel pending page jumps. An automatic mistake pause allows the already identified page to finish loading so the held word remains visible. A failed page load can be retried without losing the lock or confirmed words.
- Uses the existing local canonical Quran reference. No speech is sent to a server.

## Verification

All checks completed successfully:

| Check | Result |
| --- | --- |
| Recitation alignment | 69 passed |
| Worker protocol | 7 passed |
| Capture, segmentation, warnings, cache, reference and locator | 69 passed |
| Sessions and Reader integration | 120 passed |
| Practice, search and settings | 35 passed |
| Offline support | 23 passed |
| Audio conversion checks | Passed |
| Type checking, lint and production build | Passed |

Total: **323 automated tests**, plus the audio conversion checks.

The locator tests exercise phrase starts on all 604 pages, all 112 permitted adjacent-surah Basmala transitions, ambiguous phrases, finalized versus provisional speech, actual stored worker transcript fixtures, invalid speech, duplicate packets, and locked-state behavior. Reader integration includes distant jumps, mid-verse starts, pause/resume, reloaded sessions, strict practice/review scope, final audio draining, slow/failed page loads, and cancellation.

Production browser inspection verified that the setting starts enabled, can be changed, persists after reload, and displays its guidance correctly. The temporary preview was closed after testing.

These checks validate phrase matching and application behavior. No new physical-microphone or phone-device test was performed; speech-recognition errors remain possible. This feature does not add pronunciation or tajweed grading.

Test output is retained beside this report in `recitation.log`, `sessions.log`, `practice.log`, `offline.log`, `types.log`, `lint.log`, and `build.log`.
