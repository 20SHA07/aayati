# Tarteel iPhone recording — complete product breakdown

Source: `IMG_5748.MP4`  
Recording length: 5 minutes 42.78 seconds  
Captured size: 880 × 1910 at approximately 60 fps  
Audit date: 24 August 2026

## Purpose and evidence boundary

This document treats the supplied recording as the source of truth for the replacement build. It inventories every page, subpage, modal, visible state, control, data element, and demonstrated interaction in the video.

The recording shows the dark-theme iPhone experience. Behaviors not opened in the video are explicitly marked as inferred or unobserved rather than invented. Personal account details visible in the recording must be replaced with demo data in the build.

## Timestamp map

| Time | Screen or interaction |
| --- | --- |
| 00:00–00:02 | Launch splash |
| 00:02–00:14 | Dashboard, complete vertical scroll |
| 00:14–00:21 | Goals empty state and Archived accordion |
| 00:21–00:27 | New Goal introduction and suggestions |
| 00:27–00:47 | Custom Review Goal form, Advanced Settings and Suggestions |
| 00:49–00:53 | Memorization overview |
| 00:53–00:57 | Memorization Completion chapter list |
| 00:57–01:05 | Memorization Goal form |
| 01:06–01:11 | Review Goal form |
| 01:11–01:24 | Activity, charts, range popover, lifetime statistics |
| 01:24–01:34 | Community and global group leaderboard |
| 01:34–01:41 | Account |
| 01:43–01:56 | Settings hub and category scroll |
| 01:56–02:01 | Recitation settings |
| 02:02–02:06 | Listening settings |
| 02:07–02:15 | Mushaf Layout settings and preview |
| 02:16–02:20 | Hidden Verses settings |
| 02:21–02:26 | Marking settings |
| 02:26–02:32 | Language selector |
| 02:32–02:36 | Theme selector |
| 02:37–02:38 | Reminders |
| 02:40–02:42 | Mistake Feedback sound and haptics |
| 02:44–02:46 | Session Start & Stop sound and haptics |
| 02:47–02:50 | Dropped Connection sound and haptics |
| 02:51–02:54 | Spot Testing sound and haptics |
| 02:56–03:00 | Reciter downloads |
| 03:02–03:09 | Translation downloads |
| 03:09–03:14 | Tafsir downloads |
| 03:15–03:18 | Data Usage and AI-training consent |
| 03:19–03:23 | Delete All Audio Data warning |
| 03:25–03:28 | Community loading and loaded states |
| 03:28–03:31 | Dashboard return |
| 03:31–03:38 | Premium upgrade and comparison |
| 03:41–03:44 | Current Streak information sheet |
| 03:45–03:46 | Add Session modal |
| 03:47–03:51 | Dashboard carousel and badge card |
| 03:51–04:01 | Quran reader, hidden verses, page navigation |
| 04:01–04:26 | Quran navigation drawer: Chapters, Parts, Bookmarks |
| 04:27–04:32 | Text and voice Search |
| 04:34–04:43 | Mistake history, similar phrases, reader layout sheet |
| 04:44–05:35 | Live recitation and word-following state |
| 05:35–05:42 | Session stop, page change, drawer reopen, reader return |

## Global application shell

### Main authenticated shell

- Dark, near-black background with charcoal cards and very fine gray borders.
- Circular Back control at upper left returns to the Quran reader from the dashboard shell.
- Centered Tarteel gradient mark.
- Profile/account icon and Settings gear at upper right.
- Horizontally scrollable primary tab bar:
  - Dashboard
  - Goals
  - Memorization
  - Activity
  - Community
- Active tab uses white text and a short white underline; inactive tabs are muted gray.
- Main-tab content scrolls vertically under the fixed shell.
- Full-screen child pages slide in from the right and slide out on Back.
- Loading states use restrained skeleton bars or a small spinner rather than a page-sized loader.

### Shared visual language

- Primary accent: bright mint green.
- Premium accents: yellow badge and cyan-to-green CTA gradient.
- Cards: approximately 12–14 px radius, near-black/charcoal fill, one-pixel outline.
- Buttons: full-width green primary buttons, outlined secondary pills, compact segmented controls.
- Controls: iOS-style toggles, radio rows, disclosure chevrons, accordions, bottom sheets, native-looking popovers.
- Type hierarchy is compact: page title, section title, row title, small explanatory copy.
- Page transitions briefly expose the previous screen at the left edge.

## 1. Launch splash

- Full dark screen.
- Centered white Arabic Basmala calligraphy.
- Tarteel mark and wordmark near the bottom.
- No visible action or loading copy.
- Automatically enters the authenticated Dashboard.

## 2. Dashboard

### Header status

- Personalized greeting.
- Gift icon, red `7` trial-day indicator, yellow `PREMIUM` pill and green check medallion.
- Copy explains that a Premium trial has seven days remaining.

### Streak card

- Circular flame graphic.
- Current streak: `1 Day`.
- Longest streak: `1 Day`.
- Seven-day strip, Friday through Thursday.
- Distinct missed, completed, current, future, and reward-day diamond states.
- Bell opens or relates to streak reminders.
- Green plus opens the Add Session modal.
- Tapping the card opens the Current Streak information sheet.

### Highlights carousel

- Horizontally swipeable cards.
- Testing Mode product card:
  - `New Feature`.
  - Tests memorization from random Quran locations.
  - `TEST YOURSELF NOW!` action.
- YouTube card:
  - Creator label.
  - Video title and supporting copy.
  - `WATCH YOUTUBE VIDEO` action.
- Badge-earned card:
  - `Goals - Badge Earned`.
  - `Committed 1` badge.
  - `Complete a Quran session.`

### Today's Goals

- `See All` action.
- Full-width `START A NEW GOAL` row with plus.
- `Ayah a Day` card showing `Al-Fath 15` and a chevron.

### My Groups

- `See All` action.
- Empty/promotion state based on Quran 83:26.
- Explains friendly group competition and leaderboards.
- `JOIN A GROUP` and `CREATE A GROUP`.

### Progress

Four compact metric cards:

- Completion percentage.
- Memorization percentage.
- Engagement time, with information icon.
- Verses recited.

### Activity summary

- `See All` action.
- Latest session card with passage, duration, verse count and date/time.
- `Load Session` resumes or reopens the session.

### Achievements and support

- `See All` action.
- Badge cards such as `Committed 1` and `Start Memorizing`.
- Bottom `Help Center` action.

## 3. Goals

### Goals overview

- `START A NEW GOAL` primary row.
- Active section with helper copy explaining swipe-right modification.
- `TODAY'S GOALS` empty or populated list.
- `UPCOMING GOALS` empty or populated list.
- Archived accordion with explanation and empty/populated list.

### New Goal introduction

- Full-screen child page with Back and `New Goal` title.
- Illustrated intention card:
  - Personalized `Bismillah` greeting.
  - Small-consistent-deeds hadith and attribution.
- Full-width `Start custom goal` button.
- Horizontally swipeable suggested challenges.
- Visible suggestions include a Surah Al-Baqarah challenge and a Juz Amma challenge.

### Custom goal editor

`Set Your Intention` is a sentence-like form made from interactive chips:

- Goal Name text field.
- Action: Memorize, Review or Recite.
- Portion: number plus unit such as pages.
- Range: whole Quran, Surah, Juz, pages or custom bounds.
- Schedule: frequency and interval.

Context changes the default action:

- Entering through Memorization Goal selects `memorize`.
- Entering through Review Goal selects `review`.
- The generic custom form in the recording selects `review`.

### Advanced Settings accordion

- Starting Time and start date/time selector.
- Strict Order toggle and explanatory copy.
- Included Sessions toggles:
  - Recitation Sessions.
  - Off Platform Sessions.
  - Reading Sessions.
  - Listening Sessions.
- Explanatory rules for which modes count toward memorization/review.
- Completion behavior: manually or automatically start a new khatma/completion.
- Falling Behind behavior, including `Do not readjust`.
- Session End rounding behavior, shown as `Down`.

### Suggestions accordion

- Reuses the quick-start scholar challenge carousel inside the editor.

### Plan preview and confirmation

- Dynamically calculated sessions, workload per day, duration and finish date.
- `View customized plan` action.
- Large glowing fingerprint control.
- Requires press-and-hold to commit, preventing accidental goal creation.

Unobserved: the chip editors, customized-plan page, challenge details and successful goal commitment are not opened in the recording.

## 4. Memorization

### Overview

- Memorization Completion card with percentage, thin progress and chevron.
- Goals section with independent Memorization and Review accordions.
- Each goal card shows `Not Set` or an active plan.
- Goal cards route into the shared New Goal editor with contextual action defaults.

### Memorization Completion detail

- Back, `Memorization` title and edit icon.
- Tabs:
  - Chapter (114).
  - Juz (30).
  - Hizb (60).
- Chapter list rows contain:
  - Number.
  - Transliterated name.
  - Verse count.
  - Meccan/Medinan classification.
  - Arabic name.
  - Disclosure caret.
  - Thin memorization-progress marker where applicable.

Unobserved: edit mode, chapter expansion, Juz content and Hizb content.

## 5. Activity

- Streak card repeated at the top.
- Session History count card and chevron.
- Achievements with `See All`.
- Activity Tracker calendar/heatmap.
- Pages chart with independent date-range selector.
- Engagement chart with independent date-range selector.
- Popover options:
  - Last 7 Days.
  - Last 90 Days.
  - Weekly.
  - Monthly.
- Statistics time filters:
  - Day.
  - Week.
  - Month.
  - Year.
  - Lifetime.
- Statistics shown:
  - Engagement.
  - Completion.
  - Verses Recited.
  - Recitation Time.
  - Earned Badges.
  - Deeds Estimated.
  - Search Queries.
  - Verses Shared.

Unobserved: complete Session History, achievement details and alternate chart ranges.

## 6. Community

### My Groups

- Quran 83:26 group-competition empty state.
- Join Group and Create Group actions.

### Global Group Leaderboard

- Hijri month and year selector with previous/next arrows.
- Last-updated timestamp.
- Engagement/Completions segmented control.
- Table columns: position, name and activity.
- Top three rows receive medal treatment.
- At least ten ranks are scrollable.
- Demonstrated skeleton-loading state before data appears.

Unobserved: joining, creating, opening a group and opening a leaderboard row.

## 7. Account

- Back and `Account` title.
- Initial avatar, display name and email.
- Joined date.
- Subscription status.
- Full-width Purchase Premium action.
- Restore Purchases.
- Switch Account and Log Out outlined buttons.
- Social links for Instagram, YouTube, TikTok, X, Discord and GitHub.
- Rows:
  - About.
  - Request a Feature.
  - Help Center.
  - Share Application.
  - Terms of Service.
  - Privacy Policy.
  - Switch to Email Login.
  - Delete Account in red.

The build must use demo identity data and must not reproduce the email visible in the recording.

## 8. Settings hub

### Tutorial carousel

- Testing Mode promotional card with `TEST YOURSELF`.
- Get Started tutorial card with `VIEW TUTORIALS`.

### Settings information architecture

- Experiences
  - Recitation.
  - Listening.
- Quran Appearance
  - Mushaf Layout.
  - Hidden Verses.
  - Marking.
- Appearance
  - Language.
  - Theme.
- Notifications
  - Reminders.
- Sounds & Haptics
  - Mistake Feedback.
  - Session Start & Stop.
  - Dropped Connection.
  - Spot Testing.
- Downloads
  - Reciters.
  - Translations.
  - Tafsir.
- Privacy
  - Data Usage.
  - Delete All Audio Data.

## 9. Recitation settings

- `Switch Experiences` instructional banner.
- Detect mistakes: ON.
- Detect Tashkeel mistakes: ON.
- Warning that the new feature may miss Tashkeel mistakes.
- Don't progress until mistake is fixed: OFF.
- Resumable Sessions: OFF.

## 10. Listening settings

- `Switch Experiences` instructional banner.
- Reciter dropdown, shown as Mahmoud Husary (Mujawwad).
- Manage downloads row.
- Playback speeds: 0.5×, 0.75×, 1×, 1.25×, 1.5× and 1.75×.
- 1× is selected.

## 11. Mushaf Layout settings

- `Switch Reading Layout` instructional banner.
- Reading-layout radio cards:
  - Book — Madani Mushaf (1405), selected.
  - Quran Text — resizable Quran text.
  - Translation / Transliteration — The Clear Quran.
- Nested Mushaf Layout and Font row.
- Large live layout preview.

## 12. Hidden Verses settings

- Hide Verses: ON.
- Hide verse markers: OFF.
- Explanation connects the setting to memorization practice.

## 13. Marking settings

- Show Tajweed Colors: OFF, with information icon.
- Highlight mistake history: OFF.
- Color similar phrases/Mutashabihat: OFF.
- Each control has explanatory copy.

## 14. Language

Single-choice radio list. Visible languages:

- English, selected.
- Arabic.
- French.
- Bahasa Melayu.
- Bahasa Indonesia.
- Russian.
- Turkish.
- Spanish.
- German.
- Hausa.
- Urdu.
- Portuguese.

## 15. Theme

- Auto (Light/Dark), selected.
- Light.
- Dark.

## 16. Reminders

- Streak Reminder toggle, OFF.
- No scheduling form is visible while disabled.

## 17. Mistake Feedback

- Play a sound: ON.
- Selectable sound effect, shown as `Bounce`.
- Vibrate my device: ON.
- Descriptions explicitly connect feedback to detected recitation mistakes.

## 18. Session Start & Stop

- Play a sound: ON.
- Vibrate my device: ON.
- Descriptions connect both signals to recitation-session start/stop events.

## 19. Dropped Connection

- Play a sound: ON.
- Vibrate my device: ON.
- Descriptions connect both signals to losing the network during recitation.

## 20. Spot Testing

- Play a sound: ON.
- Selectable sound effect; the displayed name appears to be `Hasbuk` but is not perfectly legible.
- Vibrate my device: ON.
- Descriptions show Spot Testing is round-based.

## 21. Reciter downloads

- Available Downloads list.
- Each reciter row has a chevron into reciter-specific download management.
- Visible reciters include Abdul Basit, Al-Sudais, Abu Bakr Al-Shatri, Ahmad Alnufais, Khalifa Al-Tunaiji, Maher Al-Muaiqly, Mahmoud Husary variants, Mansour Al Salimi, Mishari Al-Afasy, Al-Minshawy, Saad Ghamadi, Saud Al-Shuraim and Yasser Al-Dosari.

Unobserved: reciter detail page and actual download state transitions.

## 22. Translation downloads

- Downloaded translation section, showing The Clear Quran.
- Available Downloads grouped by language accordions.
- Expanded English list contains numerous named translations.
- Each downloadable work has a circular download button.
- More than twenty language groups are visible.

## 23. Tafsir downloads

- Available Downloads grouped by language.
- Arabic expanded by default in the recording.
- Visible sources include Ibn Kathir, Al-Muyassar, Al-Tabari, Al-Qurtubi, Al-Tahrir wa al-Tanwir, Al-Wasit, Al-Baghawi, Al-Sa'di and Al-Mukhtasar.
- Each source has a circular download button.

## 24. Data Usage

Two independent consent controls:

- Save audio data: ON.
  - Enables mistake replay, listening and sharing.
  - Disabling is not retroactive.
- Allow AI training: ON.
  - Describes model improvement and human review.
  - Disabling excludes future audio from AI improvement.

The replacement build should default both to OFF even though the recorded account shows ON, because a prototype should not imply consent.

## 25. Delete All Audio Data

- Full warning page with illustration.
- Explains irreversible deletion of all account audio.
- States recordings cannot be recovered.
- Lists affected functionality:
  - Session History.
  - Audio Playback.
  - Audio Sharing.
  - Mistake History.
- Full-width Continue.
- Underlined Not Now.
- Recording exits without deletion; a later confirmation is unobserved.

## 26. Premium upgrade

- Full-screen page with green gradient hero, product illustration, logo and close X.
- `UPGRADE TO PREMIUM — MEMORIZE MORE` headline.
- Trial-ending subscription copy.
- Horizontally arranged feature cards, including Mistake Detection and Memorization Plan.
- Free/Premium comparison table.
- Visible rows:
  - Hide Verses: both.
  - Mistake Detection: Premium.
  - Tashkeel Mistakes: Premium.
  - Tajweed Mistakes: neither.
  - Verse Peeking: Premium.
  - Mistake History: Premium.
  - Mistake Frequency: Premium.
  - Mistake Playback: Premium.
- `View full Premium feature list`.
- Persistent cyan-to-green `SUBSCRIBE` button.

## 27. Current Streak information

- Full-screen dark information sheet.
- Title and close X.
- Explains consecutive reading/recitation days.
- Silent reading and recitation are automatically tracked.
- Premium users can add off-platform sessions that also count.

## 28. Add Session modal

- Centered modal over a dimmed Dashboard.
- Starting Verse selector.
- Ending Verse selector.
- Starting Time selector.
- Session Duration.
- Recited from memory selection.
- Quick Add chips: 5, 10, 15, 30 and 60 minutes.
- Confirm Session disabled until valid data is entered.

## 29. Quran reader

### Header

- Hamburger opens Quran navigation drawer.
- Location card shows Surah, page, Juz and Hizb, with bookmark marker.
- Search icon.
- Red trial-day badge.
- Settings gear.

### Mushaf surface

- Book layout uses a dark Madani Mushaf page.
- Decorative Surah header, Arabic verses and ornate ayah markers.
- Horizontal swipe changes pages.
- Header location synchronizes after page changes.

### Status metrics

Three compact values appear at the lower left. The recording shows `0`, `0/pg` and `100%`. Mistakes, mistakes per page and accuracy are the strongest interpretation, but labels are not shown.

### Action bar

- Reading layout/open-book control.
- Hidden Verses control.
- When verses are hidden, extra single- and double-chevron reveal controls appear.
- Mistake-history highlight control.
- Similar-phrases control.
- Large glowing microphone or stop control.

### Hidden Verses live state

- Arabic words disappear but ruled lines and ayah markers remain.
- Toast confirms Enabled/Disabled state.
- Reveal controls appear only while hidden.

### Mistake History live toggle

- Action icon turns green.
- Toast reports Enabled/Disabled.
- A real mistake highlight is not demonstrated.

### Similar Phrases live toggle

- Action icon turns green.
- Toast reports Enabled/Disabled.
- Matching phrases become cyan/blue in the Mushaf.

## 30. Quran navigation drawer

An almost full-height rounded bottom sheet with grab handle.

### Recently Read

- Horizontally swipeable exact-position cards.
- Each contains verse reference, Surah and page.
- Tapping is expected to jump to the saved position.

### Chapter and Juz Lists

Tabs:

- Chapters.
- Parts.
- Bookmarks.

Shared controls:

- Sort selector.
- Progress-metric selector, shown as Memorization.
- Right-edge Juz quick index 1–30.

### Chapters tab

- Grouped by Juz.
- Chapter rows contain ordinal, transliteration, verse count, revelation type and Arabic name.
- Thin green memorization progress appears on relevant rows.
- Juz rail follows the scroll position.

### Parts tab

- Juz rows with starting references and Arabic opening phrases.
- Rows expand into smaller subdivisions, likely Hizb/Rub positions.
- Subdivision markers and memorization progress are visible.

### Sort popover

- Ascending.
- Descending.

### Bookmarks tab

- Quran Order Ascending sort label.
- Empty state explains that long-pressing an ayah exposes a bookmark command.

## 31. Search

- Full-screen page with Back and Search title.
- Bottom pill input above the iOS keyboard.
- Placeholder supports Surah name, verse reference and page number.
- Separate glowing voice-search microphone.
- Empty result surface before a query.

Unobserved: search results and voice-recognition result states.

## 32. Reader Mushaf Layout sheet

- Bottom sheet opened from the reader action bar.
- Book, Quran Text and Translation/Transliteration radio choices.
- Book is selected.
- Nested Mushaf Layout and Font row.
- Close X.

## 33. Live recitation session

### Session start

- Microphone becomes a short spinner, then a stop square.
- iOS microphone privacy indicator appears.
- Timer pill starts at 00:00 with a colored status dot.

### Initial phrase acquisition

- Small recognized Arabic phrase appears beside the timer before the app locks to an ayah.

### Ayah and word tracking

- Header adds the current verse reference.
- Current ayah receives a full-width dark gray band.
- Current word receives a lighter gray block.
- Word block advances right-to-left.
- The session follows all seven verses of Al-Fatihah in order.
- Metrics remain `0`, `0/pg`, `100%` in this clean recording.
- User can swipe to another page while the session continues.

### Session stop

- Stop square returns to the microphone.
- Timer disappears.
- Reader header synchronizes to the visible page.
- No results/summary screen appears in the recording.

## Recorded loading, empty and modal states

- Initial small header spinner.
- Community leaderboard skeleton.
- Goals Today/Upcoming/Archived empty states.
- Community group empty state.
- Bookmarks empty state.
- Search empty state.
- Disabled Add Session confirmation.
- Premium comparison page.
- Current Streak information sheet.
- Add Session modal.
- Reader layout bottom sheet.
- Activity range popover.
- Sort popover.
- Destructive Delete Audio warning.
- Microphone requesting/loading state.

## Interaction model to reproduce

- Mobile-first 440 logical-pixel viewport, expanding carefully on desktop without turning into a generic dashboard.
- Fixed shell header and horizontally scrollable primary tabs.
- Vertical content scrolling and horizontal carousels.
- Child pages with slide navigation and circular Back.
- Rounded bottom sheets, centered modal and anchored popovers.
- Accordions with rotating disclosure caret.
- Toggles, radios and segmented controls with immediate feedback.
- Toasts for reader-state changes.
- Long-press confirmation for goal commitment.
- Horizontal Mushaf page gestures.
- Press microphone to start; press stop square to end.
- Live timer, initial phrase acquisition, ayah tracking and word tracking.
- Quran navigation via Chapter, Juz/Parts, recently read, bookmarks, direct search and voice search.

## Build priorities derived directly from the recording

### Must be implemented in the replacement prototype

1. Exact dark mobile shell and top-tab navigation.
2. Dashboard content order, scrolling, carousels and all three demonstrated overlays.
3. Goals overview, intro, reusable editor, accordions, generated preview and hold-to-commit interaction.
4. Memorization overview and Chapter/Juz/Hizb progress surface.
5. Activity charts, range menu and statistics.
6. Community group state, leaderboard metric toggle and loading state.
7. Account and complete Settings information architecture.
8. Every recorded Settings subpage and functional toggle/radio/accordion.
9. Premium comparison.
10. Reader layout, hidden verses, marking, similar phrases, drawer, search and page navigation.
11. Real microphone permission/level handling plus a transparent simulated Quran word-following timeline until a Quran-specific model is connected.
12. Mobile responsiveness that preserves the recorded app proportions on phones and centers/adapts the same product on wider screens.

### Must remain transparent in the prototype

- Word correctness is not genuinely assessed without a Quran-specific ASR service.
- Tajweed grading is unavailable and must not be claimed.
- Subscription checkout, cloud account state, downloads and audio deletion are demonstrative until backends exist.
- Content source, edition, translation, tafsir and reciter licenses require production approval.

## Unobserved or uncertain functionality

- Testing Mode itself is advertised but not opened.
- Join/Create Group flows are not opened.
- Goal chip editors and successful goal creation are not demonstrated.
- Memorization edit mode and Juz/Hizb detail are not opened.
- Full Session History and Achievement pages are not opened.
- Premium checkout is not opened.
- Reciter-specific download detail is not opened.
- Search results are not shown.
- Bookmark context menu is described but not shown.
- Actual mistake annotation is not triggered.
- Exact labels for reader metrics and hidden-verse reveal buttons are not visible.
- A post-recitation summary is not shown.
- Final account deletion and final audio-deletion confirmation are not shown.
