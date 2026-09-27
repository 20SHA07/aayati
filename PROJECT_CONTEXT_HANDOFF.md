# Quran app — complete project context and AI handoff

Prepared: **26 September 2026** (Asia/Dubai). Working product name: **Hifz**, temporary. Repository: **Quran-app-build**.

This file is a standalone handoff for the owner's friend and their AI. It consolidates the accessible project conversations, current source code, plans, research, historical verification reports, and fresh checks. Paths below are relative to the repository root so they remain useful on another computer.

> **Note (27 September 2026):** the repository was restructured into an npm-workspaces monorepo after this handoff was written. `app/` is now `apps/web/`; shared paths mentioned below live under `packages/` — see `README.md` and `AGENTS.md` for the current layout.

**Reading guide:** sections 1–5 cover intent, history and status; 6–9 explain the implementation; 10–11 give setup and verified checks; 12–14 contain unresolved work, the continuation plan and invariants; 15 is the evidence index; 16 is a compact instruction for the receiving AI. The main context is complete in this file; the repository is needed to run or change the app.

## 1. Read this first

**The main unfinished problem is real-world speech recognition. The latest work must not be considered complete.** On 26 September 2026 the owner explicitly reported that their latest test detected only **3–4 words out of every 10**. That is an informal user observation, approximately 30–40% perceived detection, not a measured word-error rate or controlled benchmark. The exact device, passage, microphone settings, and failure distribution of that latest test were not supplied. An earlier September test was explicitly on this computer's localhost preview.

The owner said:

> “the last thing we worked on was the system that hears me talk and detect the word and surah … i would only say it was detecting 3-4 words from every 10 … dont expect that what you did last was done, it wasn't.”

There is substantial working software, including a full Quran reader, on-device speech engine, word alignment, initial passage location, saved sessions, progress calculations, practice tools, and offline asset management. **Implementation and passing automated checks do not prove that a person can reliably recite into it.** The latest owner feedback takes precedence over earlier assistant statements such as “implemented,” “fixed,” or “all tests passed” when judging practical readiness.

The immediate continuation should investigate and improve that actual recitation experience while preserving the existing reader, local history, and user-approved interaction choices. Do not start by redesigning the app, adding a larger model without measurement, moving inference to the cloud, or assuming the newest locator solved recognition accuracy.

### Project in one page

| Question | Current answer |
| --- | --- |
| What is the idea? | A Quran reading, memorization, revision, and study companion strongly based on the Tarteel experience, initially reproducing its visible product structure under temporary Hifz branding. |
| What matters most now? | Hear the owner's recitation accurately, find the correct initial passage, follow words in order, hold at missed words, and give useful conservative feedback. |
| What has been built? | A responsive browser app with a complete Madani/Hafs reader, local speech inference, session/progress/review records, search, listening, hidden practice, random verse tests, goals, and local/offline storage. |
| What is the stack? | React 19 + TypeScript, Next-style application files executed through Vinext/Vite; browser Web Audio, Web Worker, WASM/sherpa-onnx; localStorage and Cache Storage. |
| Is there a trained proprietary model? | No. Existing third-party Arabic/Quran-trained weights were adapted for the bundled runtime. No project-specific training or fine-tuning is evidenced. |
| Is speech cloud-based? | No. The current implementation processes microphone audio on the device after downloading the voice pack from the app origin. |
| Is it true low-latency streaming ASR? | No. It repeatedly decodes buffered phrases and emits replaceable partial transcripts plus finalized phrases. |
| How large is the voice pack? | About 492 MB including the runtime, using decimal MB. Device memory consumption is a separate concern and can be larger. |
| Is word/Surah detection finished? | No. Code and deterministic checks exist; the owner's latest live result is unacceptable. |
| Does it grade pronunciation, tashkeel, or Tajweed? | No. Text matching must never be presented as phonetic or religious certification. |
| Is there a backend/account system? | No functional account, cloud database, synchronization, payments, teacher portal, or community service. |
| Where is user data? | In the current browser and origin. A repository clone does not include the owner's browser history or preferences. |
| Is it deployed? | No verified public deployment in the reviewed record. Earlier Sites publishing attempts failed because Sites was not enabled. A private GitHub upload succeeded on 26 September. |
| What should the next AI trust? | Latest user feedback for acceptance; current source and fresh checks for implementation; historical reports for the specific evidence they actually contain. |

## 2. Scope, evidence, and how to resolve contradictions

The review covered the five discoverable earlier primary Codex chats tied to this workspace, including older chats absent from the recent sidebar listing. Their complete available user/final-answer history was read through the app's chat reader, paging where needed. Local session metadata was searched to identify the older project chats. The archived-Codex listing returned no archived chats. Current project source, asset/manifests, plans, research notes, test scripts, and representative saved screenshots were inspected; canonical data and relevant executable checks were validated separately.

This is not a claim to access every unrelated ChatGPT conversation, deleted history, private account, or externally hosted chat. No additional relevant primary chat was found in the accessible local project history. Raw internal reasoning and unrelated personal conversations are not part of this handoff. Hundreds of reference images are inventoried and represented by their detailed breakdown/review files, rather than individually re-audited for every pixel during this handoff.

Evidence labels used below:

- **Current implementation:** present in the checked-out code. This alone is not live-user acceptance.
- **Fresh verification:** executed while preparing this handoff; exact scope is stated later.
- **Historical verification:** a dated report or prior conversation claims/checks a particular result. Physical-device coverage must not be inferred.
- **User requirement or observation:** stated by the owner; distinguish acceptance feedback from test instrumentation.
- **Proposed next work:** a recommendation for continuation, not a feature already built or an approved architecture change.

Authority order for conflicts:

1. The owner's latest explicit requirements and acceptance feedback.
2. Current implementation and reproducible observations of that implementation.
3. Current focused documentation in `app/docs/` and later dated verification reports.
4. Older product plans, market research, and prior assistant completion summaries.

Several early documents describe a simulated recognizer, a small seed reader, or features from an abandoned first interface. Those are historical. Conversely, a feature appearing in a plan, preference type, or promotional card does not establish that its underlying service exists.

### Reviewed conversation index

| Exact chat title | ID | Relevant period and content |
| --- | --- | --- |
| Research and build Quran app | `01a02f79-9b76-7ac0-84f5-7eae3e5e4dc0` | 23–25 August: original intent, rejected first interpretation, supplied iPhone video, reconstructed screens, canonical Quran page corrections. |
| Locate localhost project | `01a08ba6-2ffb-7f41-8bff-885c2e500e4b` | 10–12 September: design refinement, responsive tablet/web, Arabic swiping, smooth page transitions, offline engine choice/build, saved sessions, latency tuning, missed-word hold and warning. |
| Research Tarteel features | `01a09ade-afea-7b11-b6f9-7d399f18e679` | 13–16 September: broader feature research/implementation, complete recitation audit, fixes, one-time starting-place detection, opening the updated reader. |
| Run localhost | `01a0c3ce-66ec-77e2-8c6b-863d84f7bd2e` | 21 September: local startup only; no new acceptance evidence for voice quality. |
| push the project to my github, call the it Quran app build | `01a0de92-138e-7eb2-813b-d616ed16d9f7` | 26 September: private GitHub repository, large-file storage, setup README; then guidance about a possible Devin integration. No completed Devin connection was established in the record. |
| Current handoff request | `01a0dea8-ad9a-7b81-8daf-37f19ba75d35` | 26 September: request for comprehensive context and explicit correction that voice/Surah detection is not finished. |

## 3. The owner's idea, preferences, and non-negotiable behavior

### Original product intent

The original request was to research Tarteel fully, understand its pages and functionality, plan the build, and then build an exact sample of that experience, with the owner changing branding/style later. A generic “inspired by Tarteel” first prototype was rejected as too different. The owner supplied an iPhone recording to make the desired interface concrete.

Preserve this distinction: broader plans suggest an original all-in-one Hifz companion, but the accepted near-term interface direction came from the supplied video, not from the first conceptual navigation design. Temporary Hifz branding and original artwork were used. The repository is not Tarteel's code, service, weights, account system, or proprietary recognition technology.

The longer-term purpose includes reading, memorizing, reviewing, studying, listening, maintaining consistency, setting goals, tracking progress, and eventually involving teachers/families. It is a product vision, not evidence that every function exists now.

### Explicit decisions from the chats

| Area | Owner's instruction or accepted direction | Consequence for continuation |
| --- | --- | --- |
| Quran page appearance | Pages must look like an actual printed Quran and the supplied app, with correct ayah arrangement and regular line spacing. The first approximate layout was rejected. | Keep canonical Madani page/line data and page-specific fonts; do not replace with ordinary text wrapping. |
| Visual polish | Review every page, compare against the references, iterate thoroughly. | Preserve the approved phone design and use saved evidence when changing UI. |
| Device sizes | After approving phone view, requested larger phones, iPad, and a web version. | Keep fluid tablet/desktop behavior, not a fixed 440px phone frame on all devices. |
| Page navigation | Sliding/dragging left and right, with no page-edge arrow buttons and no accidental text selection. | Preserve gesture navigation and accessible alternatives. |
| Arabic direction | Explicitly corrected a reversed direction. | Swipe **right for the next Quran page**, left for the previous page. |
| Transition quality | Page changes showed a black gap; next page should already be ready. | Retain adjacent-page/font prefetch and simultaneous outgoing/incoming motion. |
| Speech deployment | “engine inside the app let it use device battery and processing.” | The selected direction is on-device/offline inference. Cloud services are an option to discuss only if evidence justifies a change. |
| Model size | Accepted roughly 480 MB; later said more storage is acceptable. | Size is a tradeoff, not the primary optimization target. |
| Improvement priority | “focus on making the program of it better rather than just find bigger.” | Diagnose capture, segmentation, inference, text matching, and display before replacing the model. |
| Wrong/skipped words | A skipped word must stop forward following and wait for correction. | Never silently award later words beyond a missing word. |
| Warning | Requested a small audible warning similar in purpose to Tarteel. | Gentle, deduplicated feedback for settled evidence; do not repeatedly alarm on partial guesses. |
| Starting-place detection | Catch a few words, confirm the exact phrase, go there **only when recitation starts**. | Search Quran-wide initially; lock the location once established and continue sequentially. |
| Pause/resume | Established during the build as exact-word continuation. | Resuming cannot bypass a held word or trigger unrelated Quran-wide relocation. |
| Quality judgment | Latest owner says only 3–4/10 words detected. | Speech remains an open priority despite earlier checks. |
| Working style | Asked for thorough work, iteration, and reasonable substitutes where inputs are missing. | Progress autonomously on concrete engineering work; document actual limitations and decisions still needed. |

### What “working recitation” needs to mean

The intended experience is: open the reader → tap the microphone → say enough of a passage to identify it → navigate to that passage → follow the actual spoken words → reveal/highlight in order → stay on the first unresolved word → warn conservatively → accept a correction → continue across ayahs/pages → save accurate progress and resume later.

It is not sufficient that a prerecorded professional sample produces the expected text. Nor is a highlighted word proof of correct pronunciation. Pending, confirmed, hinted, uncertain, corrected, and dismissed states must remain distinct.

## 4. Development history and actual progress

### 23–24 August: research and replacement of the first interface

- `MARKET_RESEARCH.md` and `PRODUCT_BUILD_PLAN.md` recorded the first broad concept: reading, Sabaq/Sabqi/Manzil planning, study, goals, tests, and teacher-oriented future features.
- The owner rejected the first interface as insufficiently like Tarteel.
- Supplied `IMG_5748.MP4`: approximately **5:42.78**, **880 × 1910**, about **60 fps**.
- `TARTEEL_VIDEO_BREAKDOWN.md` inventories the observed screens, subpages, controls, states, and timestamps. `TARTEEL_MARKET_RESEARCH.md` and `QURAN_APP_BUILD_PLAN.md` describe the replacement build.
- The historical delivery described 37 recorded screens/states. This count describes that reference reconstruction, not 37 separate modern routes.
- The original video is no longer present at its supplied Downloads path. The extracted evidence remains: **686 frames and 43 contact sheets**, as documented in the design review, plus generated implementation screenshots. The reference images may show original-app screen states; they are not evidence of our backend functionality.

### 24 August: canonical Mushaf work

- An initial “fifteen-line style” approximation was rejected.
- The reader was rebuilt using canonical **604-page Madani V1 / Mushaf 2** page/line data and QCF V1 page fonts.
- The preserved model has **6,236 ayahs**, **77,429 canonical word tokens**, **9,060 physical line slots**, **114 surah headers**, and **112 non-ayah Basmala rows**. Marker glyphs are not spoken words.
- Special first pages, chapter headings, Basmala placement, fixed line breaks, RTL rendering, and line fitting were addressed.
- Validation establishes internal source/layout consistency. It is not a substitute for formal Quran/content review and distribution permissions.

### 10 September: visual review, responsiveness, and swipes

- Screen-by-screen refinements covered the dashboard, goals, memorization, activity, community, account, premium, all 17 settings detail screens, sheets/dialogs, and reader.
- Saved evidence: `research/design-review/`, including before-source snapshots, 54 implementation screenshots reported at the time, and machine-readable screen audits.
- Responsive refinements: phone composition through 440px; expanded layouts above 440px; tablet columns from 680px; persistent desktop navigation from 1100px. Reader sizing responds to both width and available height.
- Page-edge arrows were replaced by pointer/swipe page motion. Text selection/copy callouts were disabled within the reading surface while verse actions and keyboard access remained.
- A later fix eliminated the black transition gap by preparing adjacent pages/fonts and moving both pages together.
- Arabic gesture direction was explicitly corrected afterward.
- These visual checks used browser viewport simulations. They do not establish physical iPad Safari/touch validation.

### 10–11 September: real local voice engine, sessions, and tuning

- Earlier timed word-following demonstrations were replaced with actual on-device inference using the downloaded voice pack.
- The owner deliberately chose a local engine and approved its large size.
- Microphone capture, worker/WASM inference, phrase segmentation, partial/final transcripts, canonical alignment, voice-pack download/cache/removal, and sample testing were connected.
- Saved recitation sessions, exact-word resume, activity, streaks, goals, review records, removal/undo, and interrupted-session recovery were implemented.
- The owner then reported delayed tracking and missed words on this computer's localhost preview.
- A sequence of worker tuning candidates (`baseline`, `v1`–`v4`) adjusted quiet-speech handling, decode timing, phrase segmentation, and audio lifecycle. Weights were unchanged.
- Controlled fixtures improved; the longer synthetic sample went from 22/30 to 30/30 expected occurrences. This did not validate the owner's microphone.

### 12 September: strict missing-word hold and warning

- The owner informally estimated 70–85% detection at that time, still said it was not perfect, and required blocking at skipped words.
- Sequential alignment now holds at the first unmatched word; later words are not credited until repair. The held word is visible even with hidden verses.
- A gentle warning is issued for sufficiently settled likely mistakes. Pausing and resuming preserves the unresolved position.
- This was largely a matching/UI/persistence change, not a better acoustic model.
- **The newer 3–4/10 report supersedes the earlier optimistic estimate for current acceptance.** The two estimates were not controlled comparisons, so a specific regression cannot be inferred without reproduction.

### 13 September: broader practice features

- `research/tarteel-features.md` records 75 capabilities/ideas with 39 source URLs, distinguishing shipped competitor features, early tests, and community requests.
- Added or extended: conservative different/missing/extra-word suggestions, optional pause, correction highlighting, hints, fixed-range practice, random verse tests, listening/repetition/speed, Arabic/English phrase search, voice search, similar phrases, review filters and scheduling, false-alarm handling, JSON/CSV export.
- Instagram access was throttled in that research. Do not represent it as exhaustive social-source coverage or 75 implemented features.

### 16 September: audit, fixes, then one-time passage location

- A full audit found 15 concrete correctness/reliability gaps despite 225 passing existing tests.
- The subsequent fix report says those 15 were addressed, with added regressions. They should not be copied into a current bug list as still-open defects without checking.
- Fix areas: memory credit/hints; repetition pointing at the wrong word; chapter Basmala transitions; lost page-boundary words; silent uncertain stalls; cancelled warning audio; corrupt cache/update recovery; save-warning persistence; stale save/review merges; voice-search retractions; reciter/speed consistency; unavailable settings; canonical Arabic accessibility; accurate capability copy/metadata.
- Remaining limitations were explicitly documented, including live-device speech accuracy, phrase latency, weak high-frequency filtering, limited restart handling, and lack of full backup/import.
- The owner asked whether speech from elsewhere in the Quran would automatically move the page. The answer was initially no; the owner then requested discovery at the start only.
- `recitation-locator.ts` and reader integration implement that one-time discovery, enabled by default. The historical report counted **323 automated tests plus audio checks** and explicitly stated that no new physical-microphone or phone test occurred.

### 21 and 26 September: local startup and sharing

- 21 September: localhost was started/opened. This was not a new recognition-quality test.
- 26 September: project was initialized as one Git commit and pushed to a private GitHub repository, including model files through Git LFS. README and ignore rules were added.
- A follow-up asked about “devn,” interpreted as Devin. Setup instructions were given; no integration installation or successful Devin run is established.
- This handoff documents the next continuation point. It does not itself fix speech recognition, train a model, publish the app, connect an integration, or copy browser-local personal data.

## 5. Current feature status

“Implemented” below means that a real local code path exists. It does not imply production readiness, an exhaustive usability audit, or live-microphone acceptance.

| Area | Current status | Important boundary |
| --- | --- | --- |
| Full Quran reader | Implemented | 604 canonical pages, page fonts and line metadata; retain attribution and content QA. |
| Surah/Juz/Hizb/page navigation | Implemented | The drawer's “SHOWN PROGRESS” selector changes its label but does not render a corresponding progress layer. |
| Book, Quran Text, Translation/Transliteration layouts | Implemented | Book uses page-specific QCF glyphs; canonical Arabic must remain available for accessibility/search. |
| Page swiping and prepared transitions | Implemented and historically browser-checked | Physical touch/Safari behavior remains less established than desktop simulation. |
| Bookmarks and reading position | Implemented locally | No cross-device sync. |
| Arabic/English Quran phrase search | Implemented | Uses bundled index; up to 20 results. Offline availability depends on the index being cached. |
| Voice search | Implemented through the same local ASR | Recognition quality remains the blocker; it must not create recitation progress. |
| Similar phrases | Implemented lexical matching | At least three consecutive normalized Arabic words; not a scholarly semantic mutashabihat engine. |
| Hidden verses/markers and hints | Implemented | Hinting is assistance, not confirmed recitation or unaided-memory evidence. |
| Real microphone input | Implemented | Permissions, device/audio format, noise, and runtime performance need real-user investigation. |
| Local voice pack | Implemented, cached and verified | Roughly 492 MB; mobile RAM, download, thermal and battery costs unvalidated. |
| Live word tracking | Implemented but unreliable in latest owner test | Partial highlights are provisional; final transcription can also be wrong. |
| Find initial Surah/passage | Implemented but not user-accepted | Depends on enough correctly recognized exact unique words; not an independent solution to poor ASR. |
| Missing/different/extra-word suggestions | Implemented conservatively | Based on transcript comparison, not acoustic proof of an actual recitation error. |
| Hold at unresolved word | Implemented | Forward credit waits for correction; missed ASR can therefore make correct recitation feel stuck. |
| Mistake warning/vibration | Implemented | Browser/device support and autoplay matter; other feedback categories are unavailable. |
| Saved sessions/resume | Implemented locally | Metadata and short mistake fragments, not saved microphone audio. |
| Progress/streaks/activity | Real derived local calculations | Sample sessions are excluded; coverage is not proof of memorization. |
| Manual outside-app sessions | Implemented | Explicit user-entered duration/range; separate from ASR evidence. |
| Goals | Local creation/planning/accounting implemented | Not a complete adaptive scheduling/cloud system; see detailed limitations below. |
| Personal memorization marks | Implemented self-reporting | Separate from recognized coverage and review suggestions. |
| Review queue and false alarms | Implemented | Manual today/tomorrow/next-week dates; not adaptive SRS or push reminders. |
| JSON/CSV exports | Implemented | Not a full app backup; no import workflow. |
| Listening | Real streamed EveryAyah playback | Requires internet; no complete downloaded reciter library/background-native audio system. |
| Range repetition and speed | Implemented | Four supported voices, six supported speeds; old unsupported choices must be explicitly replaced. |
| Random tests | Implemented one-verse tests in selected range | Shuffled bag prevents repeats until exhausted; no validated expert grading or broad adaptive testing system. |
| Offline reading | Implemented pack plus production service worker | Requires successful download/cache; browser eviction and updates remain relevant. |
| Themes/responsive layout | Implemented | Auto/Light/Dark; broad automated/viewport evidence, incomplete real-device matrix. |
| Accounts/profile | Demo UI | No authentication/recovery/account backend. |
| Community/groups/leaderboards | Demo UI/data | No real membership, server rankings, invites or moderation. |
| Premium/trial/pricing | Demo UI | No checkout, entitlements, restoration, or real subscription state. |
| Reminders | Preview/unavailable delivery | No background notification scheduler. |
| Interface localization | Incomplete | English is the actual implemented interface; language selection must not be mistaken for complete translations. |
| Tafsir/roots/morphology/notes/collections | Not implemented as the broad original Study feature | Some reference/setting surfaces exist; no complete study workspace. |
| Sabaq/Sabqi/Manzil adaptive scheduler | Roadmap | The early plan's three-lane revision system is not in the present app. |
| Saved user audio/mistake audio replay | Not implemented | Streaming a reciter and playing a supplied sample are different features. |
| Tashkeel/pronunciation/Tajweed assessment | Not implemented | Legacy preference fields do not create a grading capability. |
| Native iOS/Android, teacher/family/academy tools | Roadmap | No native project or operational teacher service. |

## 6. Current architecture and code map

The root contains plans and evidence; the runnable package is **`app/`**. Within it, **`app/app/`** contains application source. Do not confuse these two levels.

```text
Quran/
  PROJECT_CONTEXT_HANDOFF.md        This handoff
  README.md                        Clone/start instructions
  PRODUCT_BUILD_PLAN.md             Broad early vision (partly superseded)
  QURAN_APP_BUILD_PLAN.md            Video-led replacement plan (partly stale)
  MARKET_RESEARCH.md                Initial dated market research
  TARTEEL_MARKET_RESEARCH.md        Dated follow-up research
  TARTEEL_VIDEO_BREAKDOWN.md        Screen/timestamp reference inventory
  app/
    package.json / package-lock.json
    vite.config.ts / next.config.ts
    .openai/hosting.json            d1=null, r2=null; no configured data services
    app/                           React/TypeScript components and domain logic
    public/                        Quran, fonts, indexes, voice runtime/model, PWA assets
    scripts/                       Integrity checks, regressions, model preparation
    docs/                          Current focused behavior documentation
    research/asr-diagnosis.*        Earlier model-diagnosis artifacts
  research/                        Historical QA, screenshots, fixtures, worker snapshots
```

### Runtime and navigation

- Package name/version is `sites-project` / `0.1.0`, private. This is scaffolding metadata, not a final public product identity.
- Node requirement: `>=22.13.0`; ES modules and Node's TypeScript stripping are used in tests.
- Main package declarations: React/React DOM `19.2.6`, Next `^16.3.2`, Vinext `1.0.0-beta.3`, Vite `8.0.13`, TypeScript `5.9.3`, Tailwind `4.2.1`, `quran-json` `^3.1.2`, `quran-meta` `^6.0.17`, Lucide and Noto Naskh Arabic. Use the lockfile for exact installed resolutions.
- Scripts run **`vinext dev/build/start`**, not plain `next dev`.
- Vite combines Vinext, the Sites plugin, Cloudflare plugin, and Tailwind/PostCSS. Cloudflare binding scaffolding does not mean the app has a backend database; D1/R2 are null.
- Entry flow: `layout.tsx` → `page.tsx` → `hifz-app.tsx`. Most product screens use a client-side page-stack contract, not separate URL routes.
- Main tabs: Dashboard, Goals, Memorization, Activity, Community. Child screens include goal introduction/editor, memorization detail, session detail, review, account/settings/detail, premium, and reader.
- CSS is split across many layered files. When changing a style, check later overrides and responsive files rather than assuming the first declaration wins.

### Source ownership map

| Files under `app/app/` unless stated otherwise | Responsibility |
| --- | --- |
| `hifz-app.tsx` | Application state, page stack, preferences, local goals/manual records, top-level wiring. |
| `app-model.ts` | Page/overlay/setting types and preference defaults. |
| `ui.tsx` | Shared controls, dialogs/sheets, navigation helpers and UI elements. |
| `home-pages.tsx` | Dashboard, goals, memorization, activity, community, goal creation/preview. |
| `settings-pages.tsx` | Account, settings detail screens, premium, manual session/streak overlays and capability explanations. |
| `reader.tsx` | Main reader, page data/fonts, navigation drawer, swipe integration, recitation state, rendering and practice/search coordination. |
| `reader-page-swipe.ts` | Page gesture/transition logic. |
| `reader-practice.tsx`, `practice-tools.ts` | Selected-range practice, randomized verse questions, reciter playback and repetition. |
| `quran-search.ts`, `quran-search-panel.tsx` | Phrase matching/search and similar-phrase UI; `reader.tsx` owns chapter/reference navigation and voice-search orchestration. |
| `recitation-reference.ts`, `quran-word-index.js` | Canonical Quran reference and global word/verse/page lookup. |
| `recitation-locator.ts` | One-time initial Quran-wide phrase location and lock behavior. |
| `recitation-alignment.ts` | Transcript normalization, sequential matching, pending/confirmed/held positions, suggestions. |
| `use-offline-recitation.ts` | Browser model/microphone/worker lifecycle, capture protocol and offline-pack controls. |
| `use-recitation-warning.ts` | Gentle mistake sound/haptic lifecycle and deduplication. |
| `reader-session.ts` | Reader/session journal integration, segment evidence, checkpoints and resume logic. |
| `recitation-sessions.ts`, `use-recitation-sessions.ts` | Record validation, storage/merging, progress/goals/streak derivation and subscriptions. |
| `review-management.ts`, `session-pages.tsx` | Review decisions/scheduling, history/details and export. |
| `offline-support.tsx`, `offline-reading-download.tsx` | Production service-worker registration and reading-pack downloads. |
| `data.ts` | Quran metadata plus remaining demo/catalog data; inspect each consumer before assuming seeded data is real. |
| `app/public/audio/recitation-capture.js` | AudioWorklet microphone PCM batching. |
| `app/public/audio/pcm-resampler.js` | Stateful PCM conversion to 16kHz. |
| `app/public/offline-recitation/recognizer-worker.js` | Verified asset loading, WASM engine, segmentation, repeated phrase decoding and protocol. |
| `app/public/service-worker.js` | App/content caching; voice asset caching is separate. |

## 7. Speech engine: exactly what exists and why it may fail

### End-to-end path

```text
Microphone / supplied recorded sample
  → Web Audio input
  → AudioWorklet: mix channels, level indication, PCM conversion
  → 16 kHz mono Float32 blocks, with session IDs and acknowledgements
  → background worker: energy-based phrase segmentation
  → sherpa-onnx OfflineRecognizer / WASM / CPU
  → replaceable partial text and immutable final transcript packets
  → initial global locator (ordinary new sessions only)
  → scoped sequential Quran text aligner
  → reader pending/confirmed/held/hinted/corrected display
  → final canonical word evidence and review events in local session records
```

Every arrow is a potential diagnostic boundary. “It detected only 3–4/10 words” does not by itself identify whether the missing words were never captured, poorly transcribed, still provisional, rejected by location/matching, or not displayed. No single root cause is established by this handoff.

### Capture and lifecycle

- `use-offline-recitation.ts` first requests `AudioContext({sampleRate:16000, latencyHint:'interactive'})`, falling back to an unspecified rate if construction throws.
- It requests mono microphone input with `echoCancellation:true`, `noiseSuppression:true`, and `autoGainControl:true`. The actual browser/device settings are not recorded as proof of what was applied. These choices could affect prolonged/quiet recitation and should be compared experimentally.
- The worklet averages channels and emits **1,600-sample / 100ms** blocks at 16kHz.
- `pcm-resampler.js` uses stateful fractional weighted box integration, retaining fractional samples across calls. It rejects input below 16kHz. It is not a high-quality FIR/polyphase anti-alias filter.
- Silent output keeps the worklet graph running; the microphone is not intentionally looped back to speakers.
- Both the supplied sample and microphone pass through the worklet/converter; the sample bypasses physical microphone processing, room acoustics and user vocal differences.
- Stop releases the microphone, allows a bounded **200ms** capture flush, then drains final recognition with up to **30 seconds** for final/stopped acknowledgement. Explicit error/cancel can terminate the worker.
- Navigation and hiding the page stop/drain capture. Abrupt process/browser termination cannot guarantee asynchronous finalization.
- More than **12 seconds of unacknowledged PCM** causes an explanatory fail-stop. A **180-second** progress watchdog bounds stalled loading. Session/utterance IDs prevent stale or duplicate packets from creating new credit.

### Recognizer and tuning

The worker uses sherpa-onnx **`OfflineRecognizer`**, not a streaming recognizer with reusable acoustic caches: 16kHz audio, 80 feature dimensions, `nemo_transducer`, `greedy_search`, `numThreads:1`, CPU provider, WASM SIMD. **No WebGPU inference is implemented.** Each decode runs on the buffered phrase again.

| Current tuning | Value |
| --- | --- |
| First partial becomes eligible | After 0.8 seconds of buffered speech |
| Later partial interval | 0.8–8 seconds, based on last decode cost × 2.5 |
| Energy analysis block | 20ms / 320 samples |
| Speech onset hysteresis | 60ms |
| Normal quiet endpoint | 640ms |
| Shorter endpoint | 280ms relative-energy valley after at least four seconds of phrase context |
| Hard buffered phrase bound | 30 seconds |
| Endpoint minimums | At least 120ms voiced data and 800ms total phrase |
| Minimum buffer for decode | 350ms |
| Initial noise floor | 0.00006 |
| Energy rule | DC-removed RMS; threshold includes 0.0002 minimum, estimated noise × 3.2 before onset / × 2.2 after onset, and 18% of tracked voice level after onset |
| Inference gain | Peak target 0.5, amplification at most 32×; loud input is not attenuated |

“Eligible after 0.8 seconds” is not observed end-to-end highlight latency. It excludes inference wait, computation, transport, matching and rendering. Final-only operations can wait substantially longer.

The VAD is adaptive energy logic, not a learned speech/noise classifier. Quiet speech may be rejected; sustained background sound may delay boundaries or trigger unnecessary decoding. Gain is applied to inference copies, preserving captured PCM and avoiding compounding normalization across partials. PCM queued during decode is coalesced before the next scheduled partial.

Application result packets contain text, final/partial status, session ID and utterance ID. They do not supply calibrated acoustic word confidence to the reader. Native diagnostic results expose tokens, token timestamps and log probabilities; word/duration arrays were empty. These token times have not been validated as word boundaries and are not used as reliable timing evidence in saved sessions.

### Initial global location: the newest major change

`autoFindStart` defaults to true in Settings → Recitation → **Find my starting place**.

1. For an ordinary new session, load the complete canonical reference.
2. Wait for a **finalized exact phrase with at least three canonical Quran words** that identifies exactly one passage.
3. If a phrase is repeated in the Quran, wait for more words rather than guessing.
4. Lock the location before replaying the final text or waiting for the display page to load.
5. Start credit at the actually heard word; do not credit preceding text.
6. Begin local tracking and open the relevant page asynchronously; replay does not wait for page loading. If the final phrase spans pages, the reader can open the latest confirmed word's page. Later speech cannot repeatedly relocate the session.
7. Pause/resume keeps the lock. **Start new session** allows new discovery.

Explicit practice ranges, review retries, samples, and established saved/resumed sessions keep their scope. No credit or mistake flags should be assigned against an unrelated displayed page while locating. A final drained after stop can preserve valid evidence, but must not cause a late unwanted page jump.

Partials are ignored by the locator. Before the location locks, the reader does not show tentative local word-tracking highlights against the displayed page. This can make initial discovery feel inactive even while the acoustic worker is producing provisional text.

The locator allows exact split/join mappings of up to three tokens/adjacent words, narrow orthographic alternatives, and limited treatment of complete istiatha/Basmala. Basmala alone is insufficient. Chapter 9 and real adjacent-surah boundaries receive special handling. It does not fuzzy-match away wrong consonants, drop arbitrary words, or infer omitted Quran text. It may accumulate up to 240 tokens across finals and try a later whole utterance after an unsuccessful accumulated attempt; malformed inputs and excessive packets are bounded.

**The locator improves where tracking begins, not what the recognizer hears.** A partly correct phrase may fail the exact unique-match rule. Relaxing that rule without evaluation could cause wrong-Surah jumps and false progress. Location success, abstention, wrong-location rate and time to lock need separate measurements from raw transcription.

### Local alignment, holds and feedback

- Canonical keys are **`chapter:verse:position`**, one-based, excluding ayah markers. The key identifies a Quran word occurrence, not an ASR token or a page-relative index.
- Normalization removes vocalization/tatweel/presentation marks, normalizes alif forms and narrow Uthmani variants, and supports bounded split/join spelling. It does not generally erase consonants; ta marbuta and ha remain distinct.
- Default local bounds include a 3-word omission lookahead, 8 nearby backward words for repeat/correction, at least 2 exact later words to support an omission classification, and a 240-token transcript limit.
- Full Quran reference text is ready before capture; a roughly 1,024-word upcoming window can extend synchronously. Display-page loading no longer determines which already-spoken words are matchable.
- Partials create tentative/retractable display only. Final matches can confirm/save words and advance pages. A final transcript can still be a model error or plausible hallucination; “final” means stable in the protocol, not acoustically certain.
- The tracker holds at the first unresolved word. Later words from that hypothesis are not credited; the reader must repeat the missing/corrected word and continue. Already-heard later words are not replayed as newly spoken evidence.
- Nearby repeated phrases can attach errors to the repeated word while retaining past legitimate evidence. Longer backward restarts and correction within one unbroken final phrase remain limited.
- Short uncertain text produces neutral “pause and repeat” guidance rather than an authoritative accusation.
- Actionable settled microphone evidence can play a synthesized **260ms two-note cue** and **70ms vibration**, once per unresolved word. Samples, partial churn, manual stop/navigation and stop-time draining do not repeatedly sound alarms.
- `pauseOnMistake:false` means the microphone keeps listening. **Strict forward word holding still applies.** If enabled, pause-on-mistake additionally stops capture on supported final evidence.
- The warning uses a separate output AudioContext; real speaker-to-microphone leakage, autoplay and device behavior are not established by unit tests.

### Model, adaptation and provenance

| Item | Pinned identity |
| --- | --- |
| Model repository | `dev-ahmedhany/stt_ar_fastconformer_hybrid_large_streaming_pcd_v1.1-sherpa` |
| Model source revision | `2efcdd746b5470480de0787ba781e5622c080fc1` |
| Pack version | `arabic-fastconformer-v1.1-offline-phrase-1` |
| Runtime mode | `offline-phrase-cumulative` |
| Base model | NVIDIA `stt_ar_fastconformer_hybrid_large_pcd_v1.0` |
| Publisher-stated training provenance | `tarteel-ai/everyayah`; these are publisher claims retained in the local model card, not project training work |
| Locally recorded model license | CC BY 4.0; full text/model card in `app/public/offline-recitation/licenses/` |
| Runtime source | `k2-fsa/web-assembly-vad-asr-sherpa-onnx-zh-zipformer-ctc` |
| Runtime revision | `9d5fc71d88ab1222ed1af2274fb194592af48455` |
| Embedded ONNX Runtime | 1.17.1 |
| Worker SHA-256 at handoff | `dc202d60444eeae46406fa4416298c1fc50d51bdbb4c40f8e88c0482b04df4ed` |

The source model's name includes “streaming”; the shipped adaptation does not provide cache-streaming inference. Earlier short-cache attempts produced empty/boundary-loss outputs. Current conversion adds missing sherpa metadata and a blank token, freezes empty cache inputs, exposes all encoder frames, removes a 160ms leading cache-history trim, applies required NeMo feature normalization through the runtime, and substitutes coordinate comparisons/Boolean And for unsupported Boolean Trilu. Trained tensors and regular attention bounds are retained. The WASM binary is unchanged; the `.data` preloader was removed from generated JavaScript glue so the worker can supply verified files. The Chinese model/VAD from the demonstration space is not bundled.

The seven loadable assets total **491,791,646 bytes** (491.8 decimal MB; about 469 MiB): encoder 458,580,676; decoder 15,753,086; joiner 5,584,034; tokens 13,883; runtime JS files 47,391 and 90,404; WASM 11,722,172. All seven sizes/SHA-256 values matched `model-manifest.json` in a fresh check. That download size is not peak RAM: browser buffers, cache responses, WASM memory, model initialization and intermediate tensors add overhead.

### What previous voice experiments established

| Evidence | Actual result | What it does not establish |
| --- | --- | --- |
| Original local smoke sample | Alafasy Al-Fatihah 1:1–1:3, 16.137375 seconds, ten expected words recognized | The owner's microphone, varied voices, mistake detection or mobile performance |
| Sep 11 clean fixture baseline → v4 | 10/10 → 10/10 words; first final at audio position 17.4s → 11.6s | Instant word finalization or universal latency improvement |
| Quiet fixtures | 5/10 and 3/10 → 10/10 | Real room noise; these were clean recordings scaled to 0.04/0.02 amplitude |
| Synthetic repeated clean sample | 22/30 → 30/30 occurrences; processing 46.02s → 37.89s | Natural continuous learner recitation or wall-clock UI response |
| Two Ikhlas reciters | Alafasy and Husary: 15/15 expected words each | Broad held-out-speaker generalization; possible training-distribution overlap remains |
| Intermediate v1/v3 | v1 lost quiet02; v3 improved repetition but emitted an unwanted “نهاية الدرس” tail | That any tuning change is uniformly better; v4 was selected based on measured fixture tradeoffs |
| Noise probe | Provisional “نهاية الدرس” later retracted to empty; empty final | Confirmed phantom Quran progress; the observed hallucination was provisional |
| Sep 16 FIR filter experiment | Better tone suppression but a 96kHz Husary case fell to 10/15; candidate rejected | That stronger filtering alone fixes the user's problem |
| Latest locator tests | Exact transcript-location, ambiguity, locks, boundaries and state behavior pass | Better acoustic recognition or a successful new physical microphone trial |

The benchmark feeds 200ms PCM chunks to the actual worker/WASM in a Node VM without real-time sleeps. Reported “first text/final” times are positions in supplied audio. `maxSimulatedBacklogMs` is virtual arrival-to-completion delay, not measured browser queue length. The harness bypasses the live hook's 12-second unacknowledged-audio stop. Scoring is normalized-word occurrence matching, not the reader's accepted-word count or pronunciation correctness. Timing was a single pass on an Intel Core i7-13700H/Windows/Node 22.18 environment, excluding model initialization. The complete six-case benchmark was not rerun for this handoff; smoke and replay checks were.

## 8. Sessions, progress, goals and storage contracts

### Data truth and credit rules

Recitation stores **identifiers, timestamps, active duration, canonical words, microphone segments, resume position, and review/hint metadata**. It does not store microphone recordings or complete transcripts. A review flag may contain a short recognized phrase of up to **500 characters**, and that phrase is included in exports. Do not describe this as storing no recognized text whatsoever.

Final matches alone contribute recognized evidence. Unique-word coverage is deduplicated; a whole verse/page counts only when every canonical word is covered. Repetition can count as another day's practice without inflating lifetime unique coverage. Manual verse ranges contribute self-reported aggregate coverage, while a recitation's confirmed count means ASR-backed evidence. Sample sessions remain excluded from real progress, goals, streaks, milestones and the review queue.

Mode changes drain the old segment before starting another. Visible/hinted words cannot earn unaided hidden-memory credit. Hints and shown corrections keep their assistance status through pause/page/reload. Transliteration is hidden in memory mode. Historical records that did not store all mode/hint information cannot have missing facts reconstructed retrospectively.

Practice coverage does not mean a passage is memorized. Personal memorization marks are separate, editable self-reports. Chapter counts, Juz percentages and Hizb percentages are independent; they do not automatically reconcile. The headline memory percentage derives from chapter marks out of 6,236 verses.

Calendar calculations use local dates. Active duration is split at local midnight; finalized words belong to the segment/day in which they finalize, because precise acoustic per-word timestamps are not recorded. Paused time is excluded. A current streak may remain alive while today is unfinished if yesterday was active.

### Session lifecycle and review

- States: `active`, `paused`, `completed`, `interrupted`; kind: `recitation` or `sample`.
- Paused/interrupted resume keeps ID, evidence and accumulated active duration, and adds a new segment. Continuing from a completed session creates a new record.
- Held-word position and the initial-location lock survive resumption. Opening a stored passage never starts the microphone automatically.
- Reader checkpoints run every **5,000ms**, plus explicit transitions and final evidence. Abrupt termination can lose work after the last durable checkpoint.
- Damaged records are skipped individually. Storage-full/unavailable conditions retain unsaved in-memory changes and show retry guidance for the main recitation store. Closing before a successful save loses those changes.
- Cross-tab ownership uses a **30-second** lease. Stale writes merge evidence and newer review decisions conservatively; deletion leaves a tombstone to prevent resurrection. Immediate undo can restore a deleted session.
- Review reasons are `skipped`/`uncertain`, with optional issue kind `skipped`/`different`/`extra`. Resolved/dismissed/review dates are separate state.
- Filters: Due today, All waiting words, Reviewed, Not a mistake, All history. Most-repeated counts distinct real sessions, excluding duplicated/sample activity.
- Practice exact word, mark reviewed, dismiss, reopen, today/tomorrow/next week and undo are implemented. These actions do not themselves award recitation credit. Later actual matches can resolve prior suggestions.

### Goal and practice boundaries

Local goal creation supports intention, quantity in pages/verses, every-N-day/week frequency, start datetime, strict order, source selection, preview, and a roughly **950ms** hold-to-commit with keyboard support. Supported goal ranges are whole Quran, Al-Baqarah, Juz Amma, and selected pages. Arbitrary chapter/verse practice is broader than the goal-range picker.

Goal accounting respects period/start/range/source/mode and complete units. Memorize/review require hidden-memory practice or explicitly memory-marked manual records; samples, passive reading and listening do not count. Strict order starts from the range's canonical beginning. Al-Baqarah spans pages 2–49; Juz Amma pages 582–604 with a chapter guard. Missed periods do not automatically increase or rearrange later work. Legacy rounding/restart/falling-behind fields are not proof that those behaviors exist.

Manual sessions accept a valid verse range, non-future entered date/time, memory flag and duration from 1–1,440 minutes. Listening playback does not automatically produce a session record. Random practice currently means one verse from a selected range, using a persistent shuffled bag consumed only after successful navigation; there is no full multi-question assessment system.

Listening uses four supported EveryAyah voices: Husary Mujawwad, Husary Murattal, Husary Muallim, and Mishari Al-Afasy. Audio URLs use padded chapter/verse MP3 filenames. Per-verse and whole-range repeats are 1/2/3/5/10; speeds 0.5/0.75/1/1.25/1.5/1.75; gaps 0/2/5/10 seconds. Playback stops on close, hidden page, stop or practice launch, with late callbacks prevented from restarting retired audio.

### Browser storage map

| Key/cache | Purpose |
| --- | --- |
| `hifz-preferences-v2` | Preferences merged with defaults |
| `hifz-goals-v1` | Local saved goals |
| `hifz-sessions-v1` | **Manual** sessions; not live recitation records |
| `hifz-recitation-session-v1:<id>` | Validated individual recitation/sample record, owner or deletion tombstone |
| `hifz-memorization-v1` | Independent `Chapter (114)-N`, `Juz (30)-N`, `Hizb (60)-N` self-reports |
| `hifz-bookmarks-v1` | `{chapterId,verseId}` bookmarks |
| `hifz-reader-location-v1` | Last selected/read reference |
| `hifz-recent-reads-v1` | Up to eight recent references |
| `hifz-local-groups-v1` | Local preview group objects; no network membership |
| `hifz-spot-bag-v1:<chapter>:<first>:<last>` | Remaining randomized verse questions |
| `hifz-mistake-effect` | Bounce/Chime/Soft warning preference |
| `hifz-reminder-time` | Time preference only |
| `hifz-feature-request-draft` | Unsent local feedback draft |
| sessionStorage `hifz-goal-suggestion` | Temporary suggested-goal editor handoff |
| Cache Storage `hifz-offline-shell-v1`, `hifz-offline-assets-v1` | Production shell/resources |
| Cache Storage `hifz-offline-quran-v1` | Reading content, fonts and opportunistically cached search index |
| Cache Storage `hifz-offline-recitation-bootstrap`, `hifz-offline-recitation-<version>` | Voice manifest and verified pack assets |

All are scoped to **scheme + hostname + port + browser profile**. `localhost:3000`, `localhost:3001`, and `127.0.0.1:3000` do not share one store. A new clone or computer does not recover the owner's local history. Do not clear site data to troubleshoot a cache without accounting for what is lost.

Recitation records normally use an envelope `{session: RecitationSession, owner: string}`; legacy unwrapped records remain readable. Tombstones are `{version:1,id,deleted:true,deletedAt}`. A foreign active owner with a recent `updatedAt` establishes the lease; there is no separate lease database.

Record fields include ID/kind/status, started/updated/ended timestamps, duration, memorization mode, start/resume keys, confirmed keys, review flags, segments, and optional `continuedFromId`. Segments contain their own timing, evidence, optional mode and hinted keys. Validation limits include IDs matching `[a-zA-Z0-9_-]{1,160}`, valid date strings up to 64 characters, up to 154,858 pre-deduplication word entries, 77,429 reviews, 10,000 distinct segments, and finite nonnegative durations. Aggregate duration is recomputed from valid segments; confirmed evidence is merged from session-level and segment keys, preserving valid legacy evidence. These are defensive format limits, not appropriate product usage targets.

Not all stores have equally strong validation/recovery. Preferences, goals and manual records use lighter load validation; some optional stores such as bookmarks, memory marks and local groups can fall back silently to visit-only state if saving fails. Preserve these known differences in future data work.

### Defaults and inactive legacy fields

Defaults: initial-location discovery on; mistake detection on; hidden verses on; markers shown; Auto theme; English UI; Book layout; Husary Mujawwad; 1× speed; corrected highlight on; mistake sound/vibration on; pause-on-mistake off; general implicit resumable-session preference off; history and similar-phrase overlays off. Explicit resume still preserves the session.

`detectTashkeel` and some session/connection/testing feedback defaults remain true in the data contract, but their controls explain that the capabilities are unavailable. `saveAudio` and `allowTraining` default false, and there is no implemented saving/training pipeline behind them. Do not turn these fields into product claims.

### Export is not backup/restore

Session detail exports one record. Review exports all saved recitation/sample records with derived progress/review data and sample labels, in JSON/CSV. CSV escapes formula-like text. Exports exclude **manual sessions, goals, preferences, memory marks, bookmarks and microphone audio**. There is **no JSON import** or complete restoration workflow. Deleting sessions updates derived progress but does not erase the other data stores or voice pack.

## 9. Offline behavior, content and assets

Production service-worker registration is conditional on support/secure context. Development unregisters this app's worker to avoid stale bundles and needs the development server for app loading. A model cached in an already open development page is not the same as a fully offline-reloadable production app.

Explicit reading downloads include 604 page JSON files, 114 Arabic chapters, 114 English chapters, page manifest and canonical reference; the full pack also includes 604 page fonts. Downloads support limited concurrency, verification, cancellation/resume/retry and scoped removal. The approximate complete reading pack is around 64–66 MB, depending on the estimate/content counted. Voice, reading content and personal sessions have separate removal scopes.

**Known offline search gap:** the explicit reading-pack list does not include `quran-search-index-v1.json`. The production service worker caches it when fetched through search/similar phrases. A completed reading pack alone therefore does not guarantee first-use phrase search offline. This is a code-grounded gap, not a hypothetical issue.

Voice loading uses byte size/SHA checks. Invalid cached assets are evicted before one network retry. A new saved manifest is promoted only after verified initialization/storage; failed upgrades preserve the previous saved pack. Web Locks named `hifz-voice-pack` coordinate load/removal/pruning. Without locks, old voice caches are retained conservatively. Changed bytes under the same version are rejected. Browser eviction/quota and peak RAM still require physical-device tests.

EveryAyah audio is external and is not stored by the same-origin reading service worker. Native background audio and full offline reciter downloads are absent. The PWA manifest has no icons array, so complete install/launcher branding should not be assumed from the presence of a manifest alone.

### Asset inventory at the Git baseline

| Location | File count | Materialized bytes |
| --- | ---: | ---: |
| All tracked files before this handoff | 2,472 | 663,032,652 |
| Tracked `app/public/` files | 1,468 | 564,388,257 |
| Tracked `research/` files | 906 | Included in repository total |
| `app/public/offline-recitation/` | 19 | 492,389,703 |
| `app/public/quran-fonts/` | 604 | 47,949,744 |
| `app/public/quran-pages-v1/` | 605 | 10,592,630 |
| `app/public/quran/` | 115 | 2,230,653 |
| `app/public/quran-en/` | 115 | 3,191,467 |
| `app/public/art/` | 1 | 3,013,204 |
| Extracted Tarteel video frames/contact sheets | 729 | 85,887,385 |

Counts include metadata/license files where applicable. They are working-file sizes, not compressed clone sizes, and exclude dependencies/ignored build output. The handoff itself is a new file beyond that baseline.

Important content identities:

- Edition: King Fahd Complex Madinah Mushaf 1405H, QCF V1 / Madani V1, Mushaf 2, Hafs. Other riwayat are not implemented.
- Page JSON stores canonical Arabic and page glyph codes separately, word positions/line numbers and marker/special-line distinctions. Display glyphs are not ordinary Unicode text and must not replace canonical Arabic in speech/search/accessibility.
- Arabic chapters: `app/public/quran/`; English translation/transliteration: `app/public/quran-en/`; page data/fonts: `quran-pages-v1/` and `quran-fonts/v1/`.
- `quran-reference-v1.json`: 1,488,443 bytes, complete word reference. `quran-search-index-v1.json`: 2,265,901 bytes, 6,236 Arabic/English verse rows. `quran-word-index.js` supplies ordinal/count metadata.
- Quran Foundation/King Fahd sources supply page/font/Bismillah assets. Saheeh International translation and Tanzil transliteration come through `quran-json`; existing attribution/terms must travel with them.
- The goal garden is original generated prototype artwork, not extracted Tarteel artwork.
- The optional sample is Alafasy 1:1–1:3 from EveryAyah, concatenated to mono 16kHz PCM16. Fixture rights are separate from model licensing.

The repository's existing attribution notes require confirming production redistribution terms for Quran/font/audio/translation assets. No project-level software LICENSE was found. A private GitHub repository is not an open-source license grant. These are unresolved release decisions recorded by the project, not a fresh legal clearance.

## 10. Repository, setup, running and model rebuild

### Snapshot and sharing

- Original workspace: `C:\Users\Alame\Documents\ChatGPT\Quran`; runnable package: its `app` subfolder.
- Git remote: `https://github.com/Hadher-Alameemi/Quran-app-build.git`.
- Branch: `main`.
- Baseline commit: **`1856266e2b8cfb1bca416c195ecaf299d12ec215`**, “Initial Quran app build,” 26 September 2026 20:38:10 +0400.
- The publication chat confirms private creation and successful remote/local commit equality. Visibility was not independently queried again during this handoff.
- There is only one baseline commit; the earlier August/September iterations are documented through chats/research/snapshots rather than separate Git commits. Do not expect Git history to reconstruct each voice experiment.
- Working tree was clean before the handoff. Application files were not changed for this task; only this document and its small verification evidence companion are intended additions. Ignored build outputs were regenerated by checks.
- This new handoff has not been committed or pushed by this task. Give the file to the friend separately, or deliberately include it in a later repository update.

### Run an existing verified pack

Use Node **22.13 or later**, npm and Git LFS. Observed successful environment: Node **22.18.0**, npm **10.9.3**, Python **3.13.5**, Git LFS **3.7.0**, Windows PowerShell. Python is not needed for ordinary app runtime.

```sh
git lfs install
git clone https://github.com/Hadher-Alameemi/Quran-app-build.git
cd Quran-app-build
git lfs pull
cd app
npm ci
npm run dev
```

The friend needs repository access because it was created private. Ensure the three ONNX files are actual binary files, not small Git LFS pointer text. Their paths are `app/public/offline-recitation/models/{encoder,decoder,joiner}.onnx`.

Open the local URL printed by the server. Historical sessions used ports 3000 and 3001; neither is guaranteed on a new machine. For a deliberate production/offline check:

```sh
cd app
npm run build
npm start -- --port 43173
```

Use a separate origin for disposable tests to avoid altering personal browser history. Existing user sessions will not appear there because browser storage is origin-scoped. A server that is running now is not promised by this document.

No inference API key is needed for the current engine. Relevant tooling environment names are `NODE_ENV`, `CODEX_SANDBOX`, `WRANGLER_WRITE_LOGS`, `WRANGLER_LOG_PATH`, and `MINIFLARE_REGISTRY_PATH`; they are not proof of a secret-dependent application backend. Do not copy local authentication or browser-profile files to share the code.

### Deployment realities

- Hosted microphone use requires HTTPS; localhost is permitted for testing.
- Verify support for Worker, WebAssembly SIMD, AudioWorklet, Cache Storage, and service workers on target devices.
- Deliver large voice binaries at manifest-compatible same-origin paths. The encoder alone is approximately **459 MB**; check the chosen host's actual per-file and transfer constraints. Git LFS source storage does not itself deliver production app assets.
- Full offline reload is a production build test. Download reading/voice assets, close/reopen appropriately, and test with network unavailable; a successful dev-page sample does not prove it.
- Vinext/Cloudflare/Sites scaffolding is part of the current build. There is no configured D1 or R2 service and no verified current hosted URL.
- Earlier Sites publication failure is historical, not a reason to assume every possible deployment is blocked. Deployment has not been completed or validated here.

### Files deliberately excluded from Git

Dependencies, `.next`, `.vinext`, `.wrangler`, `dist`, coverage, TypeScript/Python caches, logs, `.env*`, key/certificate files, and **`app/scripts/offline-recitation-build/`** are ignored. `.gitattributes` preserves voice-asset bytes so newline conversion cannot break manifest hashes.

The ignored model-build directory contains original encoder/development artifacts on the owner's machine. Historical `.log` paths mentioned by reports may also be absent in a clone. Committed Markdown, JSON, source snapshots, fixtures and screenshots are the transferable evidence. A fresh dependency install and clean-machine clone were not executed during this handoff; checks used the existing installed environment.

### Important model-rebuild portability issue

**Ordinary development should use the verified Git LFS public pack; rebuilding it is optional.** If rebuilding is required, inspect the preparation flow first.

The locally retained original encoder is `app/scripts/offline-recitation-build/encoder.upstream.onnx` (456,111,563 bytes), which is ignored. Its required SHA-256 is:

```text
23858ea8dec981c0cc7a8286cf983fd3ca900fc2e7ca9e15d2137b2c4c771df0
```

The downloader accepts both original and adapted public-encoder hashes and skips an already adapted valid public encoder. On a fresh clone containing only that adapted pack, `offline-recitation-prepare.py` can copy the adapted encoder as its “upstream” backup, then fail the required original-hash assertion. This is **inferred from the current code**, not a newly executed failing rebuild.

For model development, preserve the verified original backup or fetch the explicitly pinned original into the expected backup path before conversion. Do not transform the adapted encoder repeatedly, replace it with an unpinned model, or suppress integrity checks. Fix/retest the downloader/preparer interaction if building a clean-machine model-development workflow.

Preparation requirements are pinned in `app/scripts/offline-recitation-requirements.txt`: onnx 1.22.0, onnxruntime 1.30.0, sherpa-onnx 1.13.8, numpy 2.2.6, soundfile 0.14.0, scipy 1.16.2. These are Python preparation/native-test versions, distinct from ONNX Runtime 1.17.1 embedded in the browser WASM. Read `app/scripts/offline-recitation-README.md` before running large downloads/conversion. Preparation is not necessary to fix ordinary UI/alignment code.

## 11. Fresh verification performed for this handoff

All following checks completed successfully on **26 September 2026** from `app/`, using the installed environment and current baseline source:

| Check | Fresh result |
| --- | --- |
| `npm run test:recitation` | 145 tests: 69 alignment, 7 protocol, 69 capture/segmentation/warning/cache/reference/locator; extra PCM conversion/continuity assertions passed |
| `npm run test:sessions` | 120/120 passed |
| `npm run test:practice` | 35/35 passed |
| `npm run test:offline` | 23/23 passed |
| `node --experimental-strip-types --test scripts/test-recitation-recorded-transcripts.mjs` | 6/6 passed |
| `node scripts/benchmark-recitation-worker.cjs --self-test` | Scorer tests passed |
| `node --expose-gc scripts/offline-recitation-worker-smoke.cjs --output <temporary-output-file>` | 9/9 actual worker/WASM checks passed; approximately 9.02s in this run |
| `npm run validate:quran` | All 604 pages/fonts, 9,060 line slots, 77,429 words, 6,236 verses, 114 headers and 112 Basmala rows passed integrity checks |
| `npx tsc --noEmit` | Passed |
| `npm run lint` | Passed |
| `npm run build` | All five stages completed, exit 0 |
| Seven manifest assets, byte size and SHA-256 | All matched |

The standard npm-suite total is **323 tests**, not a combination of old and new counts. Standalone replay/smoke/scorer and PCM assertions are additional. The build emitted informational plugin timing and an `Unknown` route-classification notice for `/`, explaining static-analysis limitations; it still completed successfully. No source fix was needed to pass these checks.

The real-worker smoke covered corrupt cached bytes, verified initialization, the supplied Al-Fatihah sample, ordered acknowledgements/finalization, stale-session audio, empty-stop behavior, fresh offline worker initialization with failed network requests, eight seconds of silence, nonfinite PCM rejection and scoped voice-cache deletion. It establishes that the runtime actually loads/decodes in that harness; it does not validate the owner's voice.

**Not freshly tested:** physical microphone, current browser permission/UI flow, physical phone/tablet Safari/Android, Bluetooth, noisy rooms, long-session battery/heat, full six-case benchmark, Python native model checks, clean `npm ci`, public deployment, actual screen-reader speech, or a new full online font-geometry run. `validate:quran:geometry` requires Python fontTools and downloads official TTF files; it is different from the fresh local integrity check. Historical geometry passed, but that run must remain labeled historical.

Fresh command logs were captured in the preparer's temporary directory. A compact durable result record and the small actual-worker JSON are provided in `research/handoff-2026-09-26/` so the main claims do not depend entirely on a temporary path. There is no new user's microphone recording in that evidence.

## 12. Open problems, risks and unknowns

### Highest priority: speech is not accepted

| Problem or unknown | Current evidence | Next useful action |
| --- | --- | --- |
| Only 3–4/10 words perceived as detected | Latest owner's live report | Reproduce the same passage/device/mic and capture each pipeline stage with consent |
| Location may never settle or may feel delayed | Final-only unique exact matching depends on accurate ASR | Measure raw transcript versus locator state; compare explicit-start and global-start modes |
| Long phrase latency | Whole-buffer redecoding; historical clean first final at 11.6s of audio | Measure wall-clock audio→partial→final→display, decode cost and backlog |
| Correct speech may produce a hold | Strict matching plus fallible transcript | Measure false holds separately from true omissions; preserve conservative credit |
| False confidence from Quran-shaped guesses | Partials can predict/retract; final text is not acoustic proof | Include deliberately incorrect/missing words and unrelated/noise negatives |
| Quiet/noisy/melodic speech | Energy-based endpointing, browser preprocessing, limited fixtures | Evaluate actual microphones/rooms and segmentation rather than scaled clean audio alone |
| Weak anti-alias filtering | Shipped box integrator; rejected FIR experiment | Evaluate alternatives against broader acoustic fixtures and rate/noise conditions |
| Longer restarts/self-correction | Bounded local backward search/phrase evidence | Define expected repetition behavior; add representative audio and state regressions |
| Mobile performance | No representative device measurements | Test supported phone/tablet hardware for memory, delay, heat, battery, interruptions |

Do not claim that all these are confirmed causes of the owner's failure. They are established architectural limits or diagnostic hypotheses requiring measurement.

### Smaller current product gaps

- Drawer “SHOWN PROGRESS” toggles its selection label without applying a visible progress layer to rows.
- Fresh recent-reading defaults include seeded `1:1`, `2:1`, `50:1`, `21:91`; they are not all user history.
- Dashboard “Ayah a Day” is fixed at Al-Fath 48:15, not a rotating daily service.
- Flowing-reader size (22–44px, initial 30) is component state and resets when the reader is recreated; it is not persisted like layout/theme.
- A completed reading download does not guarantee uncached phrase search offline.
- The PWA manifest lacks an icons array; physical install/launcher presentation is not fully established.
- Some lightweight stores have limited validation/save-failure reporting compared with the recitation store.
- Export is incomplete as a backup and there is no import.
- Model rebuild from a clone has the ignored-upstream-backup caveat described above.

These gaps were documented, not repaired in this handoff. Keep them below the owner's speech blocker unless a specific one prevents diagnosis or ordinary use.

### Missing larger product capabilities

Accounts/authentication/recovery, durable cloud sync, account-level data export/deletion, real community, billing/entitlements, notification delivery, saved microphone recordings, licensed offline reciter downloads, robust native/background audio, full Study/Saved workspaces, notes/collections/roots/morphology/tafsir study, adaptive spaced revision, multi-question testing, teacher/academy/parent workflows, additional riwayat, pronunciation/tashkeel/Tajweed scoring, production monitoring, and native iOS/Android applications remain separate workstreams.

Earlier proposed PostgreSQL, Redis, encrypted object storage, GPU services, REST/WebSocket/gRPC and React Native are architectural ideas. They are not running infrastructure, and the later owner choice of on-device recognition supersedes treating cloud inference as the default immediate plan.

### Important things not yet known

- Exact latest failing passage, words, browser, microphone, gain/noise conditions, initial page and settings.
- Whether the user meant missing raw words, missing highlights, delayed confirmation, wrong location, or repeated holds in that latest count.
- Formal target accuracy, tolerated false flags/false credit, location-success target, or acceptable latency.
- Final supported-device/browser list, memory/battery budget and download tolerance across the intended users.
- Final name/brand/domain, business model, launch platforms/countries/languages, pricing and free/premium boundaries.
- Content/licensing/reviewer sign-off, production privacy/retention policies and future teacher/child workflows.

Do not invent those answers. Many engineering investigations can proceed with the present code; obtain the missing facts at the point they affect a concrete decision.

## 13. Recommended continuation plan

This is a proposed engineering order based on the owner's latest feedback, not a claim that these tasks have already been approved as new features or implemented.

### Step 1 — Reproduce the actual failed recitation

Use the current baseline and preserve the owner's local history. Establish the device/browser/microphone, exact Quran reference, expected words, hidden/visible mode, whether a session was resumed or new, and whether initial discovery was on. Start with a short passage the owner says fails, plus the existing professional sample as a control.

If retaining diagnostic audio is useful, add/use an **explicitly opt-in local capture/export path**; the current app does not retain audio and cannot reconstruct old failures. Do not silently enable recording or upload the owner's recitation. Diagnostic consent is separate from model-training consent.

Collect a versioned result record with source commit/worker/model hashes, actual audio constraints/sample rate, raw level/noise observations, dropped/queued PCM, segmentation start/end, partial/final transcripts, location candidate/ambiguity reason, aligner position/hold reason, page state, and wall-clock timestamps. Keep the normal user interface understandable; verbose technical diagnostics belong in an opt-in developer view or local artifact.

Acceptance for this step: another developer can replay the same failure and identify the first layer where evidence diverges from what was actually recited.

### Step 2 — Separate recognition from matching and display

Run the same captured input through these controlled cases:

1. Worker-only raw acoustic transcription.
2. Explicit expected start with initial discovery disabled.
3. New ordinary session with initial global discovery enabled.
4. Exact reference text injected into locator/aligner to check application behavior independently.
5. Actual captured transcript replay through locator/aligner.

Compare transcript quality, location success and final confirmed-word coverage separately. Also inspect tentative display so an unfinished final is not misclassified as a missed capture. Never award credit by feeding the expected Quran text into the recognizer as if it had heard it; injected transcripts are labeled application tests only.

### Step 3 — Build an evaluation set that represents the intended user

Keep existing fixtures, then add consented learner recordings and held-out voices/devices. Include clear/quiet/fast/slow/melodic recitation, natural pauses, repetitions, longer returns, deliberate skipped/different/extra words, corrections, ambiguous shared phrases, mid-ayah starts, Basmala/chapter/page transitions, short fragments, silence, background speech/TV/other recitation, and microphone interruption.

Track at least:

- Raw transcript word error/recall and insertions.
- Correct final canonical-word credit and false credit.
- Missed actual mistakes versus false warnings/holds on correct speech.
- Correct location, wrong location, abstention, and time to lock.
- Wall-clock time to first provisional highlight, confirmed word, final result and page movement; p50/p95 on meaningful sample sizes.
- Decode duration, backlog/fail-stop rate, memory, sustained CPU, thermal/battery behavior by device.

No formal numeric acceptance thresholds were agreed by the owner. Define them before declaring success. The older plan's proposed 600–800ms p95 beta feedback target was an aspiration and is not achieved evidence for this architecture.

### Step 4 — Improve the failing layer, one measured change at a time

Candidate investigations: microphone preprocessing constraints, sample-rate conversion, noise/voice endpointing, quiet-speech gain, decode scheduling/phrase overlap with deduplication, model confidence, actual streaming recognizers, quantization, or different models. These are experiments, not confirmed solutions.

The owner prefers better engineering over blindly choosing a bigger model. Preserve a baseline, record input/worker/model identities and compare both recall and false acceptance. A candidate that simply guesses expected Quran text or skips held words is not an acceptable improvement. The rejected FIR trial is a useful precedent: a seemingly better signal-processing metric did not justify shipping worse recognized words.

### Step 5 — Verify the whole user flow on real devices

Retest initial discovery → word following → skipped-word hold → cue → correction → cross-page continuation → pause/resume → reload/checkpoint → finish/review/export. Include denied permissions, tab hiding, slow page/model fetch, offline cached/missing/evicted assets, full storage, two tabs, Bluetooth/headphones, long sessions and low-memory devices.

Preserve the approved phone/tablet/desktop layouts, Arabic direction, canonical lines/fonts, local history and sample exclusion. Get the owner to repeat the failed scenario before calling the voice milestone complete. Record actual results and unresolved cases in the handoff/evidence; do not replace acceptance with a test-count summary.

### Step 6 — Finish truthful local-product gaps, then production work

Once recitation is useful and accepted, resolve the smaller UI/cache/backup issues and choose a practical MVP scope. Then decide branding/content approvals, account/sync strategy, platform deployment and optional native shell. Build backend, teacher/community/billing/notification work only against concrete agreed requirements. Pronunciation/Tajweed remains a separate trained/evaluated research capability.

## 14. Invariants the next AI must preserve

1. Never alter or generate canonical Quran Arabic to make a model result fit. Keep edition, page/word identity and provenance explicit.
2. Preserve the 604-page printed-Mushaf geometry and approved RTL gesture behavior.
3. Expected text is context, not evidence that a word was spoken.
4. Partial hypotheses can retract and cannot become durable progress.
5. Final transcription is fallible; feedback must remain conservative and correctable.
6. Hold at the first unresolved word; do not credit later words to make recognition appear better.
7. Global location is for a new ordinary start only. Locked/resumed/practice/review scope must not drift to another passage.
8. No credit for earlier unspoken words when locating a mid-verse start.
9. Hints/visible words do not count as unaided memory evidence. Coverage does not automatically set personal memorization marks.
10. Samples never inflate real progress, goals, streaks or review.
11. Preserve exact resume, segment active time, local-date behavior, cross-tab merges, deletion tombstones and review undo semantics.
12. No microphone starts merely by navigating to a saved passage. Stop/leave/hidden-page cleanup must release input and prevent stale callbacks.
13. Do not silently record, upload, train on or repurpose audio. Model/download network requests are distinct from microphone transmission.
14. Preserve voice-pack hashes/versioning, recoverable updates and separate cache-removal scopes.
15. Do not advertise unavailable account, payment, language, sound, recording or grading features because their fields/screens exist.
16. Document measured results, limitations and owner acceptance separately. Never call the core finished solely because a scripted sample passes.

## 15. Source and evidence guide

| Source | Best use | Caution |
| --- | --- | --- |
| `README.md` | Basic clone/run/build | Does not explain current acceptance problems; read this handoff first. |
| `PRODUCT_BUILD_PLAN.md` | Broad original vision, pedagogy, long-term services/data/privacy plan | First-interface/current-feature claims are stale. |
| `QURAN_APP_BUILD_PLAN.md` | Video-led structure and production phases | Simulated-recognition/current-source descriptions predate later work. |
| `MARKET_RESEARCH.md`, `TARTEEL_MARKET_RESEARCH.md` | Dated competitive rationale and original external sources | Prices, competitor capabilities and claims were not refreshed during this handoff. |
| `TARTEEL_VIDEO_BREAKDOWN.md` | Detailed observed screen/timestamp map | Original app reference, not implementation proof; marks inferred/unobserved behavior. |
| `research/tarteel-video-audit/` | 686 extracted frames and 43 contact sheets | Original MP4 absent; handle reference screenshots appropriately when sharing beyond collaborators. |
| `research/tarteel-features.md` | September 75-item capability/request inventory | Requests/beta features are not all shipped features or all implemented here. |
| `app/docs/offline-recitation.md` | Runtime/offline use and limits | Pair with current code/manifest and latest user report. |
| `app/scripts/offline-recitation-README.md` | Pinned preparation and smoke workflow | Apply the upstream-backup portability caveat. |
| `app/public/offline-recitation/model-manifest.json`, `NOTICE.md`, `licenses/` | Exact assets, hashes, adaptation and provenance | Upstream claims are not local app quality measurements. |
| `app/public/ATTRIBUTIONS.md` | Quran/font/translation/art sources | Public/commercial rights still require the existing planned review. |
| `app/docs/recitation-sessions.md` | Current credit, storage, resume, review and export semantics | Browser-local data; not full backup/sync. |
| `app/docs/tarteel-inspired-practice.md` | Current practice/search/listening/review features | Historical test counts are superseded by current verification totals. |
| `research/design-review/REVIEW.md` and screenshots/audit JSON | Visual/navigation/form/accessibility work, before-source snapshots | September browser checks, not fresh physical-device acceptance. |
| `research/responsive-review/REVIEW.md` | Breakpoints and tested viewport sizes | Simulated browser viewports only. |
| `research/swipe-review/REVIEW.md`, `continuous/REVIEW.md` | Swipe and black-gap correction | Apply later explicit Arabic direction correction/current code. |
| `research/quran-reader-final/`, `research/mushaf-reference/` | Saved rendering comparisons | Canonical integrity and human review remain separate checks. |
| `research/offline-recitation/verification.md` | Historical browser sample/offline-with-server-stopped tests | Did not test the user's physical microphone. |
| `research/recitation-sessions/verification.md` | Session integration/visual history | Fixture/simulated-device limitations apply. |
| `research/voice-improvement/benchmark-report.md`, `baseline*.json`, `after-v*.json`, worker snapshots | Tuning history and actual fixture metrics | Do not equate supplied-audio position or virtual backlog with UI latency. |
| `research/voice-improvement/fixtures/manifest.json`, `README.md`, `prepare.py` | Audio provenance and reproducible fixture conversion | Tiny/professional/synthetic corpus, not representative user evaluation. |
| `research/voice-improvement/browser-verification.md` | Partial/final sample display and save checks | Explicitly no owner-microphone capture. |
| `research/voice-word-hold/verification.md` | Sequential hold, cue, resume behavior | Static held-state screenshots were simulated from production reader code. |
| `research/recitation-audit-2026-09-16/AUDIT.md`, `voice-pipeline-findings.md`, `progress-practice-findings.md` | Original 15 issues and reproductions | Historical pre-fix defects, not automatically current bugs. |
| `research/recitation-audit-2026-09-16/FIXES.md` | What changed for those 15 issues | Explicit remaining speech/device limits still apply. |
| `research/recitation-fixes-2026-09-16/voice-changes.md`, JSON/probes | Recovery/metadata fixes and rejected FIR experiment | Candidate FIR is research, not shipped converter. |
| `research/recitation-start-location-2026-09-16/RESULTS.md` | Latest one-time locator behavior and prior tests | No fresh microphone accuracy claim. |
| `app/research/asr-diagnosis.*` | Earlier acoustic/export investigation | Not current live acceptance. |
| Ignored `app/scripts/offline-recitation-build/` | Original model backup and deeper development probes | Does not travel with Git clone. |
| `research/handoff-2026-09-26/VERIFICATION.md`, `worker-smoke-result.json` | Fresh handoff verification record | Smoke/integrity evidence, not user's microphone performance. |

Useful existing scripts, all under `app/scripts/`:

- Content sync/generation: `sync-quran-mushaf.mjs`, `generate-quran-word-index.mjs`, `generate-recitation-reference.mjs`, `generate-quran-search-index.mjs`. Regeneration can change canonical assets: inspect provenance/diffs and run integrity checks deliberately.
- Integrity: `validate-quran-mushaf.mjs`, `validate_quran_font_geometry.py` (network/fontTools requirements).
- Recognition: `test-recitation-alignment.mjs`, `test-recitation-audio.mjs`, `test-recitation-protocol.mjs`, `test-recitation-capture.mjs`, `test-recitation-segmentation.cjs`, `test-recitation-warning.mjs`, `test-recitation-cache.cjs`, `test-recitation-reference.mjs`, `test-recitation-locator.mjs`.
- Reader/domain: `test-recitation-sessions.mjs`, `test-reader-session.mjs`, `test-reader-word-hold.mjs`, `test-review-management.mjs`, `test-practice-tools.mjs`, `test-reader-practice.mjs`, `test-quran-search.mjs`, `test-settings-capabilities.mjs`, `test-offline-support.mjs`.
- Acoustic/replay evidence: `test-recitation-recorded-transcripts.mjs`, `benchmark-recitation-worker.cjs`, `offline-recitation-worker-smoke.cjs`, `offline-recitation-wasm-smoke.cjs`, `offline-recitation-smoke.py`.
- Pack preparation: `offline-recitation-download.py`, `offline-recitation-prepare.py`, `offline-recitation-sample.py`, `offline-recitation-requirements.txt`.

Some standalone scripts overwrite their default report locations. Choose a new explicit output path where supported to preserve historical baselines. For example, from `app/`:

```sh
node --expose-gc scripts/offline-recitation-worker-smoke.cjs --output ../research/my-new-audit/worker-smoke-result.json
node scripts/benchmark-recitation-worker.cjs --worker public/offline-recitation/recognizer-worker.js --fixtures ../research/voice-improvement/fixtures/manifest.json --cases normal,quiet04,quiet02,continuous,Alafasy_128kbps-112-complete,Husary_128kbps-112-complete --output ../research/my-new-audit/benchmark.json --label my-new-audit
```

Create the destination directory first. Those are reproduction examples, not additional checks claimed to have run here.

## 16. Compact instruction for the receiving AI

You are continuing **Quran-app-build / temporary Hifz**, a substantial responsive browser prototype with a complete Madani Quran reader and local speech inference. Read this entire handoff and inspect current code before changing behavior. The owner's latest real test detected only **3–4 of 10 words**, so **speech recognition and initial Surah/word detection are unfinished**. Existing test success does not change that status.

Preserve the owner-approved Quran layout, Arabic page gestures, on-device processing preference, strict unresolved-word hold, initial-only global discovery, conservative progress accounting, and private local history. Start by reproducing the actual voice failure and separating capture/segmentation/transcription from location/alignment/display. Use consented real-user/device evidence alongside existing fixtures, measure false credit as well as missed recognition, and make one justified improvement at a time. Do not silently replace the project with a new interface/cloud architecture or present prototype services and text matching as completed religious assessment.

The owner wants careful, concrete completion and honest reporting. The next useful outcome is a demonstrably better live recitation experience on the actual failing setup, with retained regression evidence and explicit remaining limits.
