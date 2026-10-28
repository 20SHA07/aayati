# Android Hermes static findings

Scope: `../raw/index.android.bundle`, supplied Android Tarteel 5.82.0 base APK. No bundle execution or embedded endpoint requests. All offsets below are decimal byte offsets into the bundle, zero based. Strings are evidence of shipped vocabulary/UI copy, not proof of live behavior. Function names are header metadata, not source recovery or a call graph.

## Identity and validated recovery

- Hermes HBC version **98**, 21,593,104 bytes; SHA256 `9d66c24da7e155626fc9c8150114c0fac498baeb056d7627d7942014b8744332`.
- Embedded SHA1 footer equals calculated SHA1 of all preceding bytes.
- Parsed 122,088 string-table entries, 3,317 overflow entries, 52,131 function headers. String blob starts at 1,328,472, size 7,847,242 bytes. Every decoded string is checked against that blob's bounds.
- `modules.json` declares React Native 0.86.3, React 19.2.3, `ts-fsrs` 5.4.1, Redux Toolkit 2.11.2, Redux Persist 6.0.0, MMKV 4.3.2, Nitro SQLite 9.8.3, audio-api 0.11.3, track-player 5.0.0-alpha0, RevenueCat purchases, Sentry, Mixpanel, GrowthBook, Intercom, and Firebase messaging. A declaration alone does not prove runtime use.

## Feature evidence

| Area | Strongest recovered evidence | Scope of conclusion |
|---|---|---|
| Recognition | String 2444 @1,533,854 `wss://voice-v2.tarteel.io`; 10231 @1,983,482 `https://voice-v2.tarteel.io/`; 92661 @4,388,005 “Use the new STT server for transcription.” Functions 15466 `initVoice` @14,724,449; 15467 `teardownVoice` @14,724,707; 38395 `_onPartialTranscript` @17,964,153; 38396 `_onSpeechResult` @17,964,209. | Contains server-oriented speech/transcription integration and partial-result vocabulary. Audio wire format, production route selection, latency, model architecture, and offline recognition remain unproven. |
| Mistakes | Functions 16012 `isWordMistakeType` @14,797,779, 16013 `isTashkeelMistakeType` @14,797,878, 16014 `isPeekMistakeType` @14,797,921; 15893 `fireMistakeAlerts` @14,777,338; 15477 `setCorrectionShouldStopOnMistake` @14,725,578. String 84914 @3,553,076: delay control copy says production default 800ms. | Distinct word/tashkeel/peek concepts, alerting, correction-stop preference and delay UI are shipped. Exact mistake algorithm and actual effective delay not determined. |
| Tajweed distinction | String 5612 @1,721,752 says Tarteel does not detect Tajweed mistakes and feature is in development. String 8074 @1,859,955 warns tashkeel detection is new and may miss mistakes. | Shipped copy distinguishes tashkeel from Tajweed. These claims may be gated, legacy, or unused; do not conflate the two. |
| Sessions | Functions 15936 `finalizeRecitationSession` @14,781,746; 15940 `triggerSessionSync` @14,783,975; 21627 `SessionsSyncManager` @15,503,996; 14533 `getLastUpdatedUnsyncedQuranSessionAsync` @14,452,787. String 12957 @2,167,960 says temporary sessions do not save or affect session/mistake history. | Local session lifecycle, synchronization and temporary-session concepts are present. Actual network execution and conflict semantics need code/runtime evidence. |
| Recording/storage | String 95443 @4,845,840 says recitation remains recorded and syncs when back online. String 13230 @2,186,196 says non-Premium audio was not retained and promotes unlimited future storage. | Product copy describes offline recording/sync and subscription-dependent retention; not proof of actual retention implementation or server policy. |
| Memorization | Functions 14695 `updateMemorizationStats` @14,651,900; 14697 `updateManualMemorizationEntries` @14,652,258; 14712 `selectAutomaticMemorizationEntries` @14,653,772; 14713 `selectManualMemorizationEntries` @14,653,789; 15880 `toggleMemorizationMode` @14,726,792; 24739 `chunkMemorization` @16,326,871. | Automatic/manual entries, mode switching, stats and chunking concepts are shipped. Granularity and derivation rules remain unverified. |
| Review/scheduler | Functions 16595 `getIsFsrs6Enabled` @14,842,305; 24628 `fromFsrsRecord` @16,280,364; 24629 `toFsrsCard` @16,280,704; 16146 `setSrsTargetRetention` @14,805,334; 19567 `getTodayReviewMistakeCount` @15,268,456. Strings FSRS5/6 defaults, `useFsrs6`, and FSRS-7 educational copy coexist. | Strong evidence of FSRS integration and a version flag, with target-retention/mistake-count controls. FSRS-7 copy does **not** establish a deployed FSRS-7 scheduler. Exact configured parameters and card-update rules unknown. |
| Goals | Function 24088 `GoalsScreen` @16,070,714 and 24228 `GoalsSummaryCard` @16,115,907. String 8839 @1,901,095 describes recurrence vs deadline; 11947 @2,080,988 says memorization/review goals require memorization mode and exclude reading/listening sessions. | Shipped goal UI supports range/frequency/deadline concepts and documents eligibility. Effective progress calculation not recovered. |
| Progress | Functions 15311 `selectLongestStreak` @14,716,902; 15312 `selectCurrentStreak` @14,716,919; 19151 `buildStreakWidgetPayload` @15,156,529. String 9771 @1,957,839 says streak counts consecutive reading/recitation days and Premium manual sessions. | Streak, widget and manual-session progress concepts. Timezone/day boundaries and exact streak computation unknown. |
| Persistence | String 59111 @2,921,914 `createNitroSqliteAdapter`, 98595 @5,077,584 `quran-data.sqlite`, 79241 @2,923,662 `search-data.sqlite`, 67633 @1,558,868 `reciter-audio-timing.sqlite`, 72560 @2,075,025 `gapless-data.sqlite`. | SQLite adapters and database names are embedded; parent APK/DB inventory supplies stronger actual-file evidence. Encryption and user-record schema not established here. |

## Network configuration candidates (not contacted)

- `api.tarteel.io` with embedded `/v1/aad/schedule/` (string 3134 @1,588,980).
- `api.tarteel.ai/v1/mobile/minimum-supported-version/` (3175 @1,590,081).
- `srs-onboarding.worker.tarteel.ai/v1` (2594 @1,540,285).
- `voice-v2.tarteel.io`, `voice-v2-dev.tarteel.io` (16420 @2,539,954).
- CDN/config candidates include `audio-cdn.tarteel.ai`, `static-cdn.tarteel.ai`, `download.tarteel.ai`, and `pl-cms.tarteel.ai`.
- Function metadata `setDevVoiceServerUrl` (15872 @14,776,257) and `selectHasLocalOrCustomVoiceServerUrl` (15875 @14,776,353) indicate custom/development server configuration vocabulary. They do not establish user-visible access or reachability.

## Reproduction and limitations

Run `node research/tarteel-analysis/android/hermes/parse-hermes.mjs`. It reads the bundle without execution and writes `header.json`, selected `functions.json`, and `feature-evidence.json` (feature strings only, URL query components stripped). String IDs + offsets make direct byte verification possible.

Format sources are saved alongside the parser from the official Hermes revision [639e5d6afb16ce5018afe5005427a4a85f9bf28b](https://github.com/facebook/hermes/tree/639e5d6afb16ce5018afe5005427a4a85f9bf28b/include/hermes/BCGen/HBC), which explicitly declares HBC98. Its stable header/string-table layouts match all bounds checks and the bytecode footer.

**Instruction decoding was rejected.** The attempted decoder using upstream HBC98 definitions is incompatible with this bundle: 36,386 function decode attempts fail. A compiler/opcode-layout mismatch or a decoder defect has not been distinguished. All attempted instruction/string cross references were discarded, including superficially successful decodes. Empty `references` arrays intentionally mean not established, not no references. No inferred function call graph, Metro module mapping, readable function bodies, or reconstructed algorithm is claimed. The 852 declared function-source records were not recovered. A verified decoder for this exact build would be needed for stronger control/data-flow conclusions.
