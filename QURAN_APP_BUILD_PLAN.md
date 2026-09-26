# Quran memorization app — structured product and build plan

Date: 24 August 2026  
Evidence source: the supplied 5:42 iPhone recording, indexed in `TARTEEL_VIDEO_BREAKDOWN.md`

## 1. Product objective

Build a Quran companion that supports four connected jobs:

1. Read and navigate the Quran quickly.
2. Memorize new portions with hidden-text practice and live recitation guidance.
3. Review previously memorized portions on a sustainable schedule.
4. Understand consistency and progress through goals, streaks, activity and community.

The prototype recreates the recorded product structure and interaction model under temporary Hifz branding. Production branding, licensed content, subscriptions and cloud services remain replaceable layers.

## 2. Product principles

- Quran accuracy comes before feature speed.
- Never claim a recitation mistake unless the model and confidence rules support that claim.
- Keep the reader usable without an account.
- Make private audio opt-in, purpose-limited and deletable.
- Treat streaks as encouragement rather than guilt.
- Make every primary task reachable within one or two actions from the reader or home tabs.
- Preserve Arabic readability, right-to-left behavior and Mushaf conventions across devices.

## 3. Information architecture

### Primary authenticated shell

- Dashboard
- Goals
- Memorization
- Activity
- Community
- Account
- Settings
- Quran reader

### Goal flow

- Goals overview
- New Goal introduction
- Suggested goal cards
- Custom goal editor
- Advanced settings
- Generated plan preview
- Press-and-hold commitment

### Memorization flow

- Completion summary
- Memorization goal
- Review goal
- Chapter progress
- Juz progress
- Hizb progress

### Reader flow

- Mushaf
- Search
- Chapter/Juz/Bookmark drawer
- Reading layout sheet
- Hidden verses
- Mistake history
- Similar phrases
- Live recitation session
- Long-press verse/bookmark action

### Settings tree

- Experiences: Recitation, Listening
- Quran Appearance: Mushaf Layout, Hidden Verses, Marking
- Appearance: Language, Theme
- Notifications: Reminders
- Sounds & Haptics: Mistake, Session, Connection, Spot Testing
- Downloads: Reciters, Translations, Tafsir
- Privacy: Data Usage, Delete All Audio Data

## 4. Prototype architecture

### Client experience

- Next/Vinext React application.
- Mobile-first 440 px product surface matching the recorded iPhone proportions.
- Dark design tokens and shared cards, toggles, radio rows, segmented controls, sheets and toasts.
- Page-stack navigation for account, settings, goals and reader transitions.
- Local preference persistence.
- Chapter JSON loaded on demand so the initial application remains small.
- Real browser microphone permission and audio-level handling.
- Deterministic word-following demonstration while a Quran-specific speech model is not connected.

### Current source boundaries

- `app-model.ts`: navigation and preference contracts.
- `ui.tsx`: reusable controls and sheets.
- `home-pages.tsx`: Dashboard and four top-level product tabs, goal flows and memorization detail.
- `settings-pages.tsx`: Account, Settings, setting details, Premium, streak and manual-session overlays.
- `reader.tsx`: Quran reader, drawer, search, bookmarks and recitation demo.
- `data.ts`: Quran indexes and prototype analytics fixtures.

## 5. Production system plan

### Frontend

- Native iOS/Android or a cross-platform native shell for reliable microphone, audio-session and offline behavior.
- Shared design system with tested Arabic typography, RTL layouts and accessibility semantics.
- Offline Quran text and selected reciters/translations.
- Background-safe session state and interruption recovery.

### Core backend

- Account and authentication service.
- Quran content/edition registry with immutable version identifiers.
- Goal planner and scheduling service.
- Session, streak and progress ledger.
- Group membership and leaderboard service.
- Subscription and entitlement service.
- Notification scheduler.
- Download manifest and signed media delivery.
- Privacy request, export and deletion jobs.

### Recitation intelligence

1. On-device voice activity detection.
2. Streaming audio transport with explicit consent.
3. Quran-constrained automatic speech recognition.
4. Ayah alignment and word timing.
5. Confidence calibration and false-positive suppression.
6. Optional Tashkeel model with separate confidence and UI language.
7. Mistake event store with model/version provenance.
8. Human-reviewed evaluation set covering accents, ages, devices and noise conditions.

Tajweed grading is a separate research track and must not be represented as available until independently validated.

## 6. Data model

### User

- Account ID
- Locale and timezone
- Quran edition and reading layout
- Consent flags
- Subscription entitlement
- Notification preferences

### Goal

- Action: memorize, review, read, recite or listen
- Quran range
- Portion size
- Schedule and start time
- Included session types
- Strict-order behavior
- Falling-behind behavior
- Completion and rounding behavior

### Session

- Quran range and verse timestamps
- Mode and duration
- On-platform/off-platform source
- From-memory flag
- Completion contribution
- Optional encrypted audio reference
- Recognition model/version
- Mistake events and confidence

### Progress

- Chapter/Juz/Hizb completion
- Memorization confidence
- Review due date
- Streak ledger
- Achievement events

### Community

- Group
- Membership and role
- Month/period
- Engagement and completion aggregates
- Ranking snapshot

## 7. Delivery phases

### Phase A — evidence-led prototype

- Complete video inventory.
- Reconstruct every recorded page/state.
- Connect local interactions and navigation.
- Use demo identity and synthetic activity data.
- Label simulated or unavailable capabilities honestly.

Status: implemented in the current workspace.

### Phase B — Quran content foundation

- Choose an approved Arabic edition and font.
- Confirm translation, tafsir and reciter licenses.
- Add verse/page/Juz/Hizb metadata and checksum validation.
- Build offline download/update mechanism.
- Conduct scholar/content QA.

### Phase C — accounts, goals and progress

- Authentication and account recovery.
- Cloud-synced preferences.
- Goal planner and generated schedules.
- Session ledger, manual sessions and streak rules.
- Memorization/review progress calculations.
- Data export and account/audio deletion.

### Phase D — listening and downloads

- Reciter catalog and per-surah downloads.
- Playback speed and background audio.
- Translation and tafsir download management.
- Storage controls and offline error states.

### Phase E — recitation engine

- Microphone/audio pipeline.
- Quran-constrained ASR.
- Live ayah/word alignment.
- Mistake and Tashkeel detection with confidence thresholds.
- Playback, history and privacy controls.
- Large-scale evaluation before release.

### Phase F — community and premium

- Group creation/invites/moderation.
- Privacy-preserving leaderboards.
- Subscription checkout, restoration and entitlements.
- Feature gating that never blocks basic Quran reading.

### Phase G — launch readiness

- Accessibility audit.
- Arabic/RTL and supported-language QA.
- Performance and battery tests.
- Security and privacy review.
- Store listing, support and incident workflows.
- Analytics and model-quality monitoring.

## 8. Quality gates

- Quran text checksum matches the approved source.
- Every verse reference maps correctly across chapter, page, Juz and Hizb.
- Reader works offline after content download.
- No audio leaves the device before explicit consent.
- Audio deletion is independently verifiable.
- Recitation false-positive and false-negative targets are defined and tested.
- Screen reader, dynamic type, contrast, reduced motion and keyboard behavior pass.
- All destructive actions require a final explicit confirmation.
- Subscription state works across reinstall and account switch.
- Core reading is usable when the backend is unavailable.

## 9. Success metrics

- Day 1, Day 7 and Day 30 retained readers.
- Weekly Quran sessions per active reader.
- Goal creation-to-first-session conversion.
- Goal completion and review adherence.
- Recitation session completion rate.
- Mistake feedback accepted/corrected rate.
- ASR alignment latency and error rate.
- Audio-consent opt-in and deletion completion rate.
- Community participation without abuse reports.
- Accessibility task completion.

Avoid optimizing only for time in app; successful users may complete a focused Quran session quickly.

## 10. Inputs needed before a production build

- Final product name, logo and visual identity.
- Target platforms and first launch countries.
- Approved Quran text/Mushaf edition and Arabic font.
- Approved translations, tafsir and reciter licenses.
- Scholar/content-review process.
- Authentication provider.
- Subscription prices and free/premium boundaries.
- Audio retention, AI-training and human-review policy.
- Chosen Quran-specific speech/recitation model or research partner.
- Privacy policy, terms and age/parental requirements.
- Notification and streak rules.
- Group moderation and reporting policy.
- Analytics/crash-reporting choices.

Until these are supplied, the current build uses reversible local substitutes and clearly labels simulated capabilities.
