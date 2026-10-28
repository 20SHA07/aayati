# Tarteel Android and iOS: static investigation

Inspected on 2026-10-26 using REA 6.8.0 and supplemental format-aware parsers. This report covers the supplied packages, not an observed signed-in app session. Neither app was installed or executed, and embedded service endpoints were not contacted.

## Main findings

1. The two Android downloads are the same application build for analysis purposes: **5.82.0 (421)**. Both base APKs pass Android SDK v2/v3 signature verification and source-stamp verification with the same signing certificate. Of 3,326 base ZIP members, **3,325 have identical uncompressed bytes**. The remaining member is `AndroidManifest.xml`, whose decoded difference is `com.android.vending.derived.apk.id` (**3** in APKMirror, **2** in XAPK).
2. The iOS package declares **5.82.0 (415)** but contains injected Fixipa/Substrate/patch libraries. Its behavior cannot be attributed unconditionally to the official iOS release. This finding is about package modification, not a malware classification.
3. Both packages contain a **React Native/Hermes** application and substantial native/shared components. Android declares React Native 0.86.3 and carries Hermes bytecode v98; the supplied iOS package carries Hermes bytecode v96 and a Kotlin/Native shared framework. The version labels therefore do not establish identical code or release parity.
4. Quran text/layout, text search, and reciter timing data are shipped locally. The search and reciter-timing SQLite files are **byte-identical across the supplied platforms**. The Quran databases have matching principal tables/counts, with an additional empty `sqlean_define` table on Android.
5. Recognition-related hostnames, partial-transcript declarations, transcript fields, and server-selection copy support a **candidate server-assisted streaming recognition architecture**. This is an inference from static declarations, not an observed network flow or recovered server algorithm.
6. Session/mistake records, synchronization metadata, review scheduling, and FSRS migration/evaluation declarations are present. Android has explicit `Fsrs6Engine` and `LegacyFsrsEngine` class/method references, together with a `getIsFsrs6Enabled` function-header name. Their exact active production rules, ordering, thresholds, and account-specific feature availability require further code or runtime evidence.

## Inputs and provenance

| Input | Declared identity | Treatment |
| --- | --- | --- |
| `com.mmmoussa.iqra_5.82.0-421_4arch_7dpi_24lang_64acda242adf7de519e2b1ce1b55845e_apkmirror.com.apkm` | Android `com.mmmoussa.iqra`, 5.82.0/421; all four architectures | Primary Android package; base plus arm64 split inspected |
| `com.mmmoussa.iqra-5-82-0-android70.xapk` | Same package/version; armeabi-v7a splits | Base APK signature and uncompressed contents compared with APKMirror |
| `Tarteel-IPAOMTK.COM.ipa` | iOS `com.iqraapp.Iqra`, 5.82.0/415, arm64, iOS >=15.1 | Modified reference; package identity/resources examined with that limitation |

The Android signing certificate SHA-256 is `efbcb80120660d07b8f123768fe05884649023bd0ab438545633b33b83de76dc`. Android SDK verification is supplemental to REA: REA's own signing inspector explicitly checks declared structure/content digests but **does not cryptographically verify signatures**. The SDK results therefore supply the separate signature-verification evidence. This still does not independently establish a publisher trust chain.

Full input and extracted artifact digests are retained in the REA evidence and platform reports. Original downloads were read in place; extracted app code/data stay under ignored `raw/` directories.

## Feature coverage

“Observed” below means packaged declarations, stored schema, or decoded static content. “Inferred” means a candidate explanation supported by those observations. Neither means a feature was exercised successfully.

| Area | Findings | Coverage / remaining questions |
| --- | --- | --- |
| Recitation recognition | Hermes transcript/event declarations; voice-server WebSocket host literals; microphone/audio integrations | Partial. Actual audio encoding, transport sequence, active model, segmentation, latency and recognition accuracy are unobserved. |
| Mistake detection | Expected/received transcripts, positions, ayah, corrected boundaries, state indices, timestamps and session linkage are declared | Partial. Classification thresholds, alignment algorithm, correction semantics and false-positive behavior remain unresolved. |
| Memorization/practice | Bundled vocabulary for ranges, spot tests, hints, hidden text, and practice results | Partial. Active range selection, hint timing and practice transitions require control-flow/runtime evidence. |
| Reviews/SRS | Review state and FSRS-5/FSRS-6 migration/evaluation settings are present, particularly in the iOS reference | Partial. Presence is not proof that FSRS-6 is the default; exact schedule parameters and enabled flags remain unknown. |
| Goals | Goal/planning/streak feature declarations and native/shared data structures | Partial. Date boundaries, completion formulas, recurrence and missed-goal behavior remain unresolved. |
| Progress/activity | Accuracy, mistakes, last-read/review dates, counts and review-gap vocabulary | Partial. Derived-statistic formulas and synchronization outcomes are not established. |
| Sessions/history | Session/group/type/range/time/audio/memorization fields; synchronization and deletion metadata | Partial. Entities are visible, but merge precedence, tombstone handling and server reconciliation are not recovered. |
| Mushaf/reader | Word numbering, multiple scripts/layouts, bundled fonts and layout ranges | Strong static coverage for shipped resources. Reader gesture/layout execution was not tested. |
| Text search | SQLite FTS5 trigram and Unicode/diacritic-removal indexes | Strong static schema coverage. Query construction, ranking and UI behavior remain unobserved. |
| Listening/playback | Reciter/ayah timing data; audio-player, FFmpeg/resampling and background-audio declarations | Partial. Local timing structures are established; download/cache/playback transitions require runtime evidence. |
| Persistence/sync | SQLite, MMKV and shared/native data-layer declarations | Partial. Shipped reference databases are not runtime account databases; actual migrations, retention and conflict rules remain unknown. |
| Networking | App-specific API/CDN/voice host literals and native networking integrations | Partial. No endpoint was contacted; request payloads, authentication behavior and production host selection are unobserved. |
| Subscriptions/support/analytics | RevenueCat, Intercom, Sentry, Mixpanel and Firebase-related declarations | Inclusion only. No conclusion about enabled collection, entitlement enforcement or actual data transmission. |
| Platform differences | Android signature/content comparison; iOS modifications, build and bytecode differences | Established within the inspected files. A clean official IPA is needed for reliable official platform comparison. |

## Quran and search resources

| Resource | Observed contents | Cross-platform comparison |
| --- | --- | --- |
| `quran-data.sqlite` | 83,668 word/marker rows; surah/ayah/local/global numbering; Uthmani, Nastaleeq, IndoPak, DigitalKhatt and QPC fields; QPC v1/v2/v4 layout tables each 9,046 rows; IndoPak 15-line layout 9,131 rows | Same principal schema and counts, different file bytes. Android also has empty `sqlean_define`. Word rows include markers; 83,668 is not a count of spoken words alone. |
| `search-data.sqlite` | Surah and ayah FTS5 tables; trigram plus `unicode61 remove_diacritics 2` indexes; ayah content tables each 46,780 rows; surah content 3,008 rows | Identical SHA-256 `75c0324ecea6cd8b43fc84a82f2e67a1110c0fc669bb8a6ffef373823d83ece3`. Multiple records do not imply that many distinct Quran ayahs. |
| `reciter-audio-timing.sqlite` | `ayah_timing(reciter,surah_number,ayah_number,timings)`; 93,540 rows; reciter/surah/ayah index | Identical SHA-256 `b498b27f16b1f43c468c659397db47a2bf5f6e002f4800302730f8d869f352ec`. |

Android schemas are REA observations. Counts and cross-platform byte comparisons are supplemental read-only SQLite/hash observations reproduced by `summarize-databases.mjs` and retained in `database-comparison.json`.

## Architecture and evidence boundaries

The Android APK contains `assets/index.android.bundle`, a bundled dependency/version manifest, nine DEX files, local databases and fonts. The arm64 split includes Hermes/React Native, MMKV, NitroSQLite, NitroTarteel, audio API/Oboe, FFmpeg, Skia and UI libraries. Library presence identifies shipped components; it does not establish which calls run for a particular action.

Android manifest declarations include microphone recording and microphone/media-playback foreground services. They declare backup disabled and cleartext traffic disabled, plus Tarteel-related deep-link hosts. These are stored platform declarations, not observed privacy or security enforcement.

The iOS reference includes React Native/Hermes, Kotlin/Native `shared.framework`, Ktor Darwin symbols, SQLite interfaces and audio/session/mistake/SRS selectors. Its injected libraries are loaded by the main executable. Their effects were not analyzed, so official entitlement or runtime conclusions cannot be made from this IPA.

### Specific implementation surfaces recovered

The following Android findings come from decoded DEX type/method-ID declarations and Hermes tables, rather than method-body decompilation. Method-ID tables also contain references, so these names do not establish call order or execution.

- **Recognition client:** `AndroidRecorder`, `SharedMicStream`, `WebSocketManager`, `SharedAudioConfig`, `SharedClientConfig` and `SharedSTTConfig`; audio-data/message callbacks, binary-send interfaces and start/stop/pause/mute controls. Configuration getters expose sample rate, channel/buffer properties, interim results, word timing, target range, memorization mode, dual-model/diacritization/new-server flags and session identity. The active values were not recovered.
- **Recitation lifecycle:** Hermes function-header names include `initVoice`, `teardownVoice`, `_onPartialTranscript`, `_onSpeechResult`, `finalizeRecitationSession` and `triggerSessionSync`. Exact string/function-table locations are in `android/hermes/findings.md`.
- **Mistakes and sync:** shared interfaces expose expected/received transcripts, type, positions, corrected-up-to-word boundary, state/audio timing bounds, `syncedAt`, `removedAt` and removal identity. `DBUtils` references include insertion, unsynced queries and sync-timestamp updates. This supports persisted entities with synchronization metadata, not a recovered conflict-resolution policy.
- **Goals/planning:** `WirdGenerator` declares generation of planned sessions, today's progress, iterations and background processing. Hermes goal copy distinguishes recurrence from deadline and describes session eligibility. Those strings do not prove the active completion formula.
- **Review scheduling:** `SrsManager` references `calculateSrs`, `diffEngines`, `getRecallability`, `getPageReviewPreview` and `validateSrsState`; review inputs include mistake and peek concepts; card fields include stability, difficulty, due date, elapsed/scheduled days, repetitions and lapses. Both legacy and FSRS6 engines are represented. FSRS7 appears in explanatory copy only; that does not establish a deployed FSRS7 implementation.
- **Progress:** `selectLongestStreak`, `selectCurrentStreak` and `buildStreakWidgetPayload` appear in Hermes function-header metadata. Automatic/manual memorization entries and stats-update names also appear. Day/timezone and aggregate formulas remain unknown.

Android Hermes recovery validated the declared HBC98 header, bounded string-table entries and embedded SHA1 footer: **122,088 strings and 52,131 function headers**. An attempted instruction decoder was incompatible, and **all instruction references were discarded**, including superficially successful attempts. No bytecode call graph, original JavaScript function bodies or recovered scheduling/recognition algorithm is claimed. See the detailed Android findings for this limitation and byte offsets.

A bounded filename inventory did not identify conventional recognizer-model formats in the inspected base/arm64 Android contents or iOS package. This **does not prove the absence of embedded, renamed, compressed, downloaded or server-side weights**. A client binary also cannot disclose private server implementation that is not shipped with it.

## Evidence map

| Evidence | Location | What it supports |
| --- | --- | --- |
| REA outer Android inventory `ev_c3df52cba6440164eba093dff32aaad2ce7dd5863d4148c68f7b9b25a521059d` | `android/apkm-evidence.json` | Complete container-entry inventory for supplied APKM |
| REA base APK inventory `ev_5d8a8ac7244471abcfda25611493020ab6a3aa95aaf72c76bb594a336cfe2bea` | `android/base-evidence.json`, `android/base-summary.json` | Base APK members and digests; 3,327 occurrences including root |
| REA APK signature structure `ev_040f296f1e46aba03acd16b2812cd08ed497b1c92bfa082084b44b4f0cadc5c0` | `android/apkm-signature.json`, `android/xapk-signature.json` | Declared signing structures and digest self-consistency |
| Supplemental Android SDK verification | `android/apkm-apksigner.txt`, `android/xapk-apksigner.txt` | Actual APK signature and source-stamp verification |
| Supplemental member/manifest comparison | `android/base-comparison.json`, `android/manifest-diff.json`, `android/manifest-tree.txt`, `android/xapk-manifest-tree.txt` | Exact difference between Android base APKs |
| REA Quran SQLite schema `ev_8b5cb64651c92d29ac7261e5bb3fe53bda89671c4e3dac65d3e0d9fdd64852bb` | `android/quran-data-evidence.json` | Complete stored schema |
| REA search SQLite schema `ev_8a0d99dac1c6a5efa5cd1035770e85d20442873cbe0f36722a8efdfd982b984b` | `android/search-data-evidence.json` | Search index declarations |
| REA timing SQLite schema `ev_9b0e585c1c2b6a3138fff3fee83be68cdcb4dbf504a9d02766ce834e225077fb` | `android/reciter-audio-timing-evidence.json` | Timing table/index declarations |
| REA iOS archive inspection `ev_0c0843d71bc52028f83b768f58ac562e4024c436f5679fb6ab3762103f013f98` | `ios/rea-evidence.json` | Complete container-entry inventory |
| Supplemental iOS format-aware findings | `ios/REPORT.md` and its cited JSON files | Plist/Mach-O metadata, modifications, Hermes literals, native/shared selectors and database contents |
| Supplemental Android Hermes tables | `android/hermes/findings.md`, `android/hermes/header.json`, `android/hermes/feature-evidence.json`, `android/hermes/functions.json` | Bounded string/function-header observations with exact offsets; instruction analysis explicitly discarded |
| Supplemental Android DEX/native declarations | `android/native/report.md`, `android/native/evidence.json` | Hashed source entries, DEX descriptors/method references and native exported interfaces |
| Supplemental database comparison | `database-comparison.json` | Read-only table counts, schema and exact file hashes |

## What is still required for deeper conclusions

- Native/bytecode control-flow recovery for exact recognizer-client state transitions, alignment, mistake handling, SRS selection, goal formulas and synchronization rules.
- An unmodified official iOS package before attributing differences to the official iPhone app.
- Controlled device runs and declared test recitations to measure recognition, timing, mistake outcomes, playback, offline behavior and actual network/storage effects.
- Server-side source or independently available server evidence for recognition-model internals; client hostnames and requests alone do not reveal that implementation.

The completed work is a reproducible static investigation and feature/evidence map. It is not a claim that every implementation detail of either app has been recovered.
