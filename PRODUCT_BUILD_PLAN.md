# Product and build plan

Working name: **Hifz** (temporary)

## Product vision

Build the most trustworthy daily system for memorizing, reviewing, understanding, and maintaining the Quran: a quiet companion that plans the next useful session, listens when appropriate, explains every likely weakness, and makes it easy to involve a teacher.

The app is not a replacement for a qualified teacher. It must never claim authoritative Tajweed correction before that capability has been separately trained, reviewed, and measured.

## What is being built now

The first deliverable is a polished responsive PWA that behaves like a real product on phone, tablet, and desktop. It will include the complete navigational and interaction model with realistic seeded content and browser-local persistence.

Included now:

- Home dashboard and daily intention.
- Full product navigation.
- Quran browser and adaptive reader sample.
- Read, Listen, Recite, and Test modes.
- Hidden verses, word reveal, peeking, and a realistic simulated recitation state machine.
- Microphone permission/level visualization where the browser permits it; no unverified scoring claim.
- Study view with translation, word meaning, roots/morphology examples, tafsir source labels, notes, and bookmarks.
- Goal list and goal-creation flow.
- Memorization map, session history, mistake notebook, strength indicators, streaks, and activity heatmap.
- Sabaq, sabqi, and manzil daily lanes.
- Settings for theme, Arabic size, script, translation, recording, privacy, and training consent.
- Responsive bottom navigation on mobile and side navigation on larger screens.
- PWA metadata and local demo persistence.

Alternatives used for this sample:

- A simulated Quran-recognition timeline demonstrates correct, uncertain, mistake, peek, pause, and completed states. It is explicitly labelled as a prototype, not real religious assessment.
- Only a small, reviewed seed set is embedded in the interactive reader. Production will use an approved versioned Quran content source and manifest.
- The demo profile, goals, activity, notes, and preferences are stored only in the current browser.
- No account, payment, teacher portal, cloud database, or stored audio is created yet.

## Users and jobs

| User | Primary job |
| --- | --- |
| New memorizer | Learn a small portion with listening, meaning, repetition, and manageable daily steps. |
| Hifz student | Submit new memorization, revise recent lessons, and maintain older memorization without losing balance. |
| Hafiz/Hafiza | Find weak passages, test from random starts, and maintain a sustainable manzil. |
| Teacher | Review AI-triaged sessions, confirm mistakes, comment on exact audio/words, and assign the next portion. |
| Parent/family | Encourage consistency and see agreed progress without invasive surveillance or a public social feed. |
| General reader | Read, listen, study, bookmark, take notes, and build a consistent relationship with the Quran. |

## Information architecture

### Primary navigation

1. **Home** — daily intention, next session, sabaq/sabqi/manzil queue, streak, and quick progress.
2. **Quran** — Surah/Juz/page browser and Read/Listen/Recite/Test reader.
3. **Memorize** — memorization map, due review, weakest passages, methods, and mistake notebook.
4. **Study** — exact ayah search, translation, word details, roots, morphology, tafsir, notes, and comparisons.
5. **Goals** — suggested/custom intentions, schedules, flexible portions, and completion cycles.
6. **Progress** — strength, sessions, accuracy, time, mistakes, activity calendar, and insights.
7. **Saved** — bookmarks, notes, collections, recordings, and downloads.
8. **Settings** — reading, audio, recitation, privacy, offline, accessibility, language, account, and data controls.

### Mobile navigation

Use Home, Quran, a raised Practice action, Goals, and Progress. Memorize, Study, Saved, and Settings remain one tap away from Home or the profile sheet.

## Core flows

### Daily practice

`Home → choose Sabaq/Sabqi/Manzil → preview range and mode → practice → session summary → confirm self-rating → schedule next review`

### Hidden recitation

`Quran → Recite → select range → hide words/markers → consent and microphone → calibration → live follow-along → peek if stuck → end → review possible mistakes → dismiss false flags → update strength`

### Random test

`Memorize/Test → choose Your Memorization or custom range → choose question count/length → random prompt → recite/reveal → rate recall → next card → weak-set summary`

### Study and retain

`Quran/Study → select ayah or word → translation/meaning/root/tafsir → save note or collection → add verse to memorization/review plan`

### Teacher review (production)

`Student submits session → AI creates possible-mistake timeline → teacher listens at timestamp → confirms/rejects/adds comment → student receives teacher-verified correction → schedule adapts`

## Feature plan

### Release 0 — interactive reference build (this delivery)

- Original high-contrast jade, ink, and warm-paper visual system inspired by the category rather than copied from Tarteel.
- Responsive dashboard, reader, memorization, study, goals, progress, saved, and settings surfaces.
- Real navigation, modals, tabs, toggles, goal creation, notes, bookmarks, theme, text size, and local persistence.
- Recitation and Test demonstrations with transparent prototype labels.
- Accessibility basics: semantic controls, visible focus, keyboard navigation, Arabic language/direction attributes, scalable type, high contrast, and reduced motion support.
- Production architecture, content, privacy, and AI notes kept in this plan.

### Release 1 — verified non-AI MVP

- Secure Quran Foundation/Tanzil permissions and select the production content strategy.
- Bundle immutable Hafs text with attribution and checksum; connect translations, tafsir, word data, and reciter audio through licensed sources.
- Surah/Juz/page navigation; adaptive and fixed Mushaf views.
- Search by Arabic, translation, topic, and reference.
- Per-ayah and continuous audio with repeat, delay, speed, reciter, timing, and offline download.
- Bookmarks, notes, reading position, memorization map, goals, SRS queue, streaks, session logging, export, and deletion.
- Passwordless or Quran Foundation OAuth account with offline-first sync.
- Native mobile shell investigation while retaining the PWA for desktop.

### Release 2 — guided recitation beta

- User must select an expected passage.
- Low-latency microphone capture, VAD/noise checks, streaming transport, and reconnect.
- Quran-specific ASR with constrained decoding and monotonic word alignment.
- Conservative wrong, missed, extra, repeated, and reordered word signals.
- Confidence per flag, delayed confirmation, retraction, and one-tap false-positive dismissal.
- Session review, optional audio saving, mistake heatmap, and targeted follow-up queue.
- Closed beta across accents, ages, genders, devices, microphones, speeds, and noise conditions.

### Release 3 — production speech and collaboration

- Open Quran location and voice search.
- Custom production streaming model and GPU autoscaling.
- React Native iOS/Android apps with native PCM audio capture and licensed offline content.
- Teacher/academy portal, assignments, timestamped feedback, parent role, and family plan.
- Regional subscriptions, school pricing, sponsored AI minutes, and scholarship/waqf program.
- Child-safe mode with appropriate parental-consent and audio-retention controls.

### Release 4 — research features

- Separate tashkeel/phoneme model.
- Scholar-reviewed Tajweed evaluation for clearly defined rules.
- On-device/offline ASR after device benchmarking.
- Additional riwayat, each with its own text, pronunciation graph, recitations, model, and QA.
- Mutashabihat similarity engine and richer meaning-based memory prompts.

## Production architecture

### Applications

- Responsive React PWA for web/tablet/desktop.
- React Native iOS and Android apps after the core domain is stable.
- Shared TypeScript packages for Quran types, goal/review logic, alignment events, normalization mappings, and design tokens.

### Services

- TypeScript backend/BFF for content, users, goals, progress, permissions, and signed URLs.
- Python GPU inference service for ASR.
- REST for content/progress, WebSocket for live recitation, gRPC between gateway and inference.
- PostgreSQL for durable metadata, Redis for live session/reconnect state, encrypted object storage only for recordings a user expressly saves, and a worker queue for summaries/deletion.
- Feature flags and model-version tracking for safe cohorts and rollback.

### Recitation state machine

`idle → permission → calibration → locating/tracking → paused/reconnecting → finalizing → review`

Every session start records edition, riwayah, selected range, sample format, client/model version, save preference, and consent version.

## Data model

Canonical content:

- Editions/riwayat, Surahs, ayahs, words, Mushaf pages/lines.
- Content resources, translations, tafsir, reciters, recitations, audio, timings.
- Tajweed annotations, similar passages, source/license manifests.

User domain:

- User, profile, roles, household/academy, and preferences.
- Bookmark, collection, note, and reading position.
- Memorization ranges, self/teacher verification, review schedule, and goals.
- Recitation/test/listening/reading sessions and append-only events.
- Possible mistakes, dismissed flags, teacher confirmations, and saved recordings.
- Consent, export/deletion request, subscription, and entitlement.

AI events remain append-only. Dismissing a false positive stops it affecting strength but preserves the audit record. Only the user or teacher marks a passage memorized; AI never does so autonomously.

## Spaced-revision model

Use three balanced lanes:

1. **Sabaq** — new memorization, deliberately small.
2. **Sabqi** — recently memorized material with short review intervals.
3. **Manzil** — established memorization distributed across a sustainable cycle.

Each passage has:

- Last reviewed time.
- Self-rated recall.
- Teacher status.
- High-confidence possible mistakes and dismissed flags.
- Peeks and test performance.
- Stability and target interval.

The scheduler prioritizes overdue weak material but caps the daily burden. New memorization automatically shrinks when the revision backlog is unsafe. Users can pause, recover, or follow a teacher-defined plan without streak punishment.

## Privacy and religious safety

- Request microphone only after a direct user action and clear purpose explanation.
- Process ephemerally and delete after inference by default.
- “Save my recitation,” “use it to improve AI,” and “allow human review” are three separate opt-ins, all default off and available to every user.
- No audio, transcripts, Quran notes, or religious behavior go to advertising SDKs.
- Do not create speaker identities or voiceprints.
- Provide free export, recording deletion, and account deletion.
- Warn before listening to external/prayer audio because other voices may be captured.
- Label model output “possible mistake”; show confidence; keep “Tajweed not assessed” visible until it genuinely is.
- Never generate or rewrite Quranic Arabic. AI study answers retrieve exact verse IDs and cite named translations/tafsir.
- Establish a qualified Quran review board and two-person release approval for canonical content.
- Children use ephemeral/local processing or a verified parental-consent flow.

## Monetization recommendation

Free forever, no ads on Quran surfaces:

- Complete reader, search, translations, tafsir, listening, repetition, bookmarks, notes, basic goals/revision, offline core, and all privacy controls.
- A useful daily allowance of guided word checking when inference launches.

Paid:

- Higher/unlimited AI minutes, advanced analytics, long-term mistake audio, teacher collaboration, family/academy features, premium offline audio packs where licensed, and advanced planning.

Access:

- Regional pricing, family and academy plans, sponsored AI minutes, gift plans, and pay-what-you-can/waqf access.

## Success measures

Product:

- Activation: first useful reading/practice session completed.
- Day 7 and day 30 meaningful practice retention.
- Weekly review completion and manageable overdue backlog.
- Goal completion without streak anxiety or inflated daily load.
- Teacher response and student correction closure rates.

Speech quality:

- Precision/recall separately for omissions, substitutions, insertions, repetitions, and location.
- False flags per recitation minute.
- Verse-location accuracy.
- p50/p95 highlight latency and reconnect recovery.
- Results sliced by age, gender, accent, proficiency, pace, device, microphone, and noise.
- User-dismissal and teacher-reversal rates by model version.

Do not use WER alone as the product quality score.

## Quality gates

### Quran content

- Versioned source and license manifest.
- Automated count/reference checks and cryptographic hash.
- No source diff accepted automatically.
- Qualified human review before release.
- Golden rendering checks for Basmala, waqf/annotation marks, sajdah, page/line boundaries, ayah markers, and font fallback.

### Product

- Mobile 360px, tablet landscape, laptop, and wide desktop layouts.
- Keyboard-only critical flows and visible focus.
- Screen-reader names, correct reading order, and Arabic language/direction.
- Color-blind-safe status styles that do not rely on color alone.
- Light/dark themes, 200% text zoom, reduced motion, offline and reconnect states.
- Chromium, Safari/iOS, Android, and low-end device checks.

### Speech beta

- Conservative false-positive threshold and retractable partials.
- Clear beta and teacher disclaimers.
- Representative closed evaluation before public scoring.
- Suggested beta target: p95 visual feedback around 600–800 ms with conservative flags; do not promise Tarteel-like sub-200 ms parity without production load evidence.

## Build order

1. Research and product specification — complete.
2. Responsive app shell and first recognizable dashboard/reader slice.
3. Reader and Read/Listen/Recite/Test interactions.
4. Memorization/SRS, Study, Goals, Progress, Saved, and Settings.
5. Local state, theme, notes, goal creation, microphone visualization, and prototype session summary.
6. Accessibility/responsive review, production build, interaction verification, and refinement.
7. Publish the prototype.
8. Secure content credentials/licensing and brand decisions before Release 1.

## Inputs needed before production

The current prototype can proceed without these. They become necessary for the real product:

- Final product name, logo, color/typography direction, and domain.
- Target launch platforms and first launch countries/languages.
- Whether the business is commercial, nonprofit/waqf, or hybrid.
- Quran scholar/reviewer and preferred Mushaf editions/riwayat.
- Quran Foundation/Tanzil/font/audio licensing decisions and API credentials.
- Speech-model strategy, training-data rights, GPU budget, and target accuracy/latency.
- Authentication, billing provider, regional pricing, scholarship, family, and academy rules.
- Teacher/parent workflows and child-age policy.
- Privacy counsel, retention periods, consent wording, and production policies.
