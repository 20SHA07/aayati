# Tarteel iOS package: static investigation

Inspected supplied `C:/Users/shaha/Downloads/Tarteel-IPAOMTK.COM.ipa` on 2026-10-26. No app execution, sign-in, network requests to package endpoints, subscription changes, or device installation was performed.

## Identity and trust boundary

- Archive SHA-256: `d5ab9e499cd5e7c698f29cbc2f18ee081676e942f8c15a19f613f89aeaef46e9`.
- Main plist declares Tarteel **5.82.0 (415)**, bundle ID `com.iqraapp.Iqra`, minimum iOS **15.1**, iPhone/iPad device families, `arm64` required. Main Mach-O is a thin arm64 executable, 38,781,120 bytes, SHA-256 `e08ccd8877712b6137cbe0879947d63162017954cc57e1b9065b18ed4ad8b0c3`.
- **This is a modified third-party IPA, unsuitable as an unqualified official-release baseline.** Its main executable has weak-load commands for `@rpath/Fixipa2.dylib`, `@rpath/libsubstrate.dylib`, `@rpath/Fixipa1.dylib`, and `@rpath/3BodSyPatch.dylib`; corresponding files plus `CydiaSubstrate.framework` are bundled. These are direct package/load-command observations. Their modifications to app behavior were not analyzed. No malware verdict is made.
- Mach-O `LC_ENCRYPTION_INFO_64` reports `cryptid=0`. This says this executable's declared encryption is inactive; it does not establish provenance, authenticity, licensing, or signature validity. Apple signature/trust validation was not performed.

Sources: `plist-metadata.json`, `macho-metadata.json`, `archive-inventory.json`.

## What REA established

REA `inspect-artifact --detail summary` successfully produced complete retained evidence in `rea-evidence.json`:

- Inspection Evidence: `ev_0c0843d71bc52028f83b768f58ac562e4024c436f5679fb6ab3762103f013f98`.
- Inventory Evidence: `ev_ae3f318d6f3d9eb3b80944c8b3834b63b8a03ccb1c66ad22f3d724827d723964`.
- 1,101 distinct graph nodes; 1,149 occurrences including root; 1,023 file members and 126 directory occurrences; zero reported integrity contradictions.
- Complete **container-entry** inventory only. REA explicitly does not establish runtime behavior or complete format-specific semantics. ZIP central-directory enumeration omits non-entry bytes.

The remaining findings below are **supplemental static parsing**, not REA native decompilation or REA runtime evidence. Reproduction helpers are `inspect_ipa.py`, `inspect_resources.py`, and `inspect_shared.py`. Raw binaries/databases stay in ignored `raw/`.

## Architecture

The package contains React Native/Hermes (`hermesvm.framework`, `main.jsbundle`), Intercom, FFmpeg-related frameworks (`libavcodec`, `libavformat`, `libavutil`, `libswresample`), and `shared.framework`. The main bundle is Hermes bytecode v96, 19,639,176 bytes. A format-aware supplemental parser decoded 128,057 string-table entries and a header count of 58,640 function headers. This is **not JavaScript source recovery or control-flow analysis**.

`shared.framework` is 21,579,824 bytes and contains Kotlin/Native export/type strings, `io.ktor.client.engine.darwin.KtorNSURLSessionDelegate`, SQLite API names, audio recorder selectors, and session/mistake/SRS data-access selectors. Together these support a React Native UI with a Kotlin shared/native data and session layer, plus iOS audio/network integrations. The exact ownership and call path for each feature remain unproven without decompilation.

Sources: `archive-inventory.json`, `hermes-string-evidence.json`, `shared-framework-strings.json`.

## Recognition and mistakes: partially answered

- Hermes literals include WebSocket hostnames `voice-v2.tarteel.io`, `voice-v2-dev.tarteel.io`, `recognitionModel`, `PARTIAL_TRANSCRIPT`, `onPartialTranscript`, `expectedTranscript`, `receivedTranscript`, and the settings description “Use the new STT server for transcription.” Presence supports a **candidate server-assisted streaming recognition architecture**; actual connection selection/audio format/timing and whether any offline recognition exists remain unknown.
- The mistake JSON projection string (Hermes index 66164, byte offset 1821068) declares ID, session ID, type, expected/received transcript, positions, ayah, corrected word boundary, state-index start/end, millisecond start/end, creation/update/removal and synchronization metadata. Native shared-framework insert/copy selectors corroborate those field names.
- Bundled UI text declares mistake sounds/haptics, session start/stop feedback, network-loss feedback, review of past recitations, and correction boundaries. This documents strings/features shipped, not runtime correctness or availability to a particular account.
- A bundled English string says Tarteel does not detect Tajweed mistakes and that the feature is in development (Hermes index 4345, offset 2130369). That is a bundled product claim, potentially stale, not proof of current service capability.
- Complete member inventory found no conventionally named `.onnx`, `.tflite`, `.mlmodel`/`.mlmodelc`, GGUF, or safetensors model package. This bounded filename search **does not prove the absence of embedded, downloaded, renamed, or server-side models**.

Sources: `hermes-string-evidence.json`, `focused-resource-evidence.json`, `shared-framework-strings.json`, `archive-inventory.json`.

## Memorization, reviews, goals and sessions: partially answered

- Shipped literals reference memorization ranges, spot tests/hints/results, resumable sessions, goals, streaks, accuracy/mistake statistics, and persisted/synchronized recitations.
- Significant FSRS-related strings identify legacy FSRS-5 via `ts-fsrs 4.7`, an FSRS-6 scheduler/port labeled `ts-fsrs v5.4.1`, an escape-hatch toggle, same-day review effects, learning/relearning steps, and historical replay comparisons. **Do not conclude FSRS-6 is enabled by default:** these include diagnostic/evaluation/settings text, and this modified IPA may differ from the official build.
- A bundled worklet source string at index 76512/offset 2875879 defines recall probability as `pow(1 + FSRS_FACTOR * max(0, elapsedDays) / max(stability, 1e-3), FSRS_DECAY)`. Closure constants, call sites and active schedule choices were not recovered.
- Native shared export selectors describe session ID/group/type, start/end/duration/date, range, memorization flag, hasanat, deletion, recitation mode, audio presence, and `syncedAt`; mistake records include `removedAt` and authorship. These support persisted entities with synchronization/tombstone metadata, without proving conflict-resolution rules.
- Shared selectors also expose memorization/review aggregates (`memorizedAt`, `lastReadAt`, `lastReviewedAt`, counts, accuracy averages, review gaps, maximum session update). No user account or runtime history was accessed.

Sources: `focused-resource-evidence.json`, `hermes-string-evidence.json`, `shared-framework-strings.json`.

## Bundled Quran resources and storage: answered within static schema boundary

Three bundled SQLite files opened successfully with read-only SQLite and were queried only for stored schema and row counts:

| File | Observed structure |
| --- | --- |
| `quran-data.sqlite` | 83,668 `words` rows; per-word surah/ayah/local/global numbering and Uthmani/Nastaleeq/IndoPak/QPC fields; QPC v1/v2/v4 layout tables each 9,046 rows; IndoPak 15-line layout 9,131 rows |
| `search-data.sqlite` | FTS5 ayah indexes using trigram and `unicode61 remove_diacritics 2` tokenizers, each 46,780 entries; surah index 3,008 entries |
| `reciter-audio-timing.sqlite` | `ayah_timing(reciter,surah_number,ayah_number,timings)` with 93,540 rows and a reciter/surah/ayah index |

Hermes strings additionally identify MMKV stores for Redux, app context, notifications, GrowthBook, audio manifests, and search. The shared framework corroborates SQLite integration. No runtime user database exists in this IPA; encrypted-at-rest behavior and actual runtime filenames/migrations remain unknown.

Source: `sqlite-schemas.json`; raw databases are ignored under `raw/`.

## Networking, integrations and permissions: declarations only

App-specific hostname literals include `api.tarteel.ai`, `api.tarteel.io`, `voice-v2.tarteel.io`, `voice-v2-dev.tarteel.io`, `audio-cdn.tarteel.ai`, `static-cdn.tarteel.ai`, `download.tarteel.ai`, `pl-cms.tarteel.ai`, `srs-onboarding.worker.tarteel.ai`, and `feedback.tarteel.ai`. Third-party declarations include Firebase, RevenueCat, Mixpanel, Sentry, GrowthBook and Intercom. SDK inclusion/host literals do not prove data was sent or an integration was enabled. Endpoint paths, credentials and token values are intentionally not reported.

Main plist declares microphone access for speech search, photo-library access for image sharing, background audio/fetch/processing/remote notifications, arbitrary network loads disabled and local networking allowed. Twenty-four privacy manifests were parsed as declarations in `privacy-manifests.json`; these are not observed collection or compliance findings.

## Remaining investigation checklist

| Question | Status / next evidence required |
| --- | --- |
| Package identity, version, architecture and modifications | Answered statically; authentic official IPA still needed for attribution |
| Bundled Quran/search/audio databases | Answered for shipped schemas/counts |
| Recognition/model implementation, accuracy and latency | Partial; bytecode/native decompilation and controlled device/runtime evidence needed |
| Mistake entity fields, session entities, feature vocabulary | Partial; declarations corroborated across Hermes/shared framework |
| FSRS schedule and production/default settings | Partial; strings/export selectors only; actual data/control flow required |
| Goals/streak formula, review ordering and feature gating | Unresolved implementation details |
| Actual network requests, uploaded audio and storage retention | Unobserved; controlled runtime capture with explicit action scope needed |
| Authentication, purchases and backend implementation | Not inspected; server internals not recoverable from this package inventory |

No Ghidra/Hopper/IDA native provider was available, and no iOS runtime was used. Broad feature coverage is therefore a map of static evidence and follow-up questions, **not a claim that the whole app has been reverse engineered**.
