# Saved recitation sessions

Hifz keeps recitation history and progress on the current browser and origin. There is no account synchronization or server upload. A session stores identifiers, timestamps, active listening duration, memorization-mode choice, confirmed Quran word keys, review flags, microphone activation segments, and the next word to resume. **Microphone audio and complete transcripts are not saved.** A review flag can retain a short recognized phrase (up to 500 characters) to explain a possible extra or different word. This text remains in local session data and is included when you download that session. Downloaded recognition models and Quran files use separate caches.

## Capture, pause, and resume

- Final recognized matches update the saved session; provisional recognition does not confirm words. Canonical word keys distinguish repeated words and exclude verse markers.
- A detected skipped word holds forward tracking at that word. Words heard beyond the gap are not saved as new confirmed progress. The final checkpoint stores the missed word as the resume position even when nothing before it matched; pausing or reloading does not bypass it. Reciting the missing word resolves its review flag and lets tracking continue in order.
- Active sessions receive periodic checkpoints, plus checkpoints when pausing, finishing, leaving the reader, or hiding the page. Hidden pages stop microphone capture.
- Explicitly resuming a paused or interrupted session keeps its ID, confirmed words, accumulated active duration, and exact next word. A new microphone activation adds a segment; time spent paused is not counted. An automatically found starting place remains locked across pauses, so restarting cannot bypass a held word by searching elsewhere. The resumable-session preference controls other implicit continuation in the reader.
- A new ordinary recitation can find its first unique phrase anywhere in the Quran. Until then, no words or mistake flags are credited against the displayed page. Detection updates the empty session's starting position while preserving its listening clock, mode and hints, then records only the final recognized phrase. A final drained after stopping may save that evidence, but cannot trigger a delayed page jump.
- Finishing closes the session. Starting another recitation creates a new ID. Opening a saved passage never starts the microphone automatically.
- The supplied recording is saved as **Sample test**. Samples can appear in history but never contribute to real progress, goals, streaks, milestones, or the review queue.

## Progress and goals

Dashboard, activity, calendar, charts, and streaks derive from saved real recitations and valid manually added sessions. A verse or page is complete only when all canonical words are covered. Repeated words do not inflate unique coverage; daily practice charts can count a revisited verse on another day. Aggregate **Words covered** includes manual verse ranges, while per-session confirmed words describe recognition evidence.

Calendar periods use local dates. The reader splits active listening duration at local midnight. Final word matches belong to the segment/day when recognition finalizes; there are no individual spoken-word timestamps. Older unsplit segments retain their starting-date attribution. Manual sessions use their entered date and duration. Current streaks allow today to remain unfinished when yesterday was active.

Goals respect their start time, calendar frequency, Quran range, selected recitation/manual sources, and strict Quran order when enabled. Memorize/review goals require memorization-mode practice or manual records marked as memorization. Only whole pages or verses count. Reading, listening, and samples do not count. Missed periods do not shift the schedule or increase later targets; unsupported automatic restart and rounding controls are not offered. Existing stored preferences are retained. Al-Baqarah occupies pages 2–49 in the bundled Mushaf.

Personal chapter, Juz, and Hizb memory marks remain separate and independently editable. Recognition coverage measures practice, not proof of memorization.

## Review and storage limits

Skipped or uncertain words describe recognition evidence, **not pronunciation or tajweed grading**. Suggestions can distinguish a missed word, a different word, and extra speech where final recognition provides enough evidence. Recognition may have missed speech, so the user can repeat the word. Review opens the exact word in context. A later matching recitation can clear an older suggestion; users can also mark it reviewed or choose **Not a mistake**. Dismissal is recorded separately and never awards confirmed words or reading progress. Undo preserves any newer recitation or review change. Continuing a saved session returns to an unresolved word held by the tracker; dismissed suggestions are excluded from that hold. Previously saved recognition evidence is retained, but does not move the new tracker past an unresolved gap.

The review page offers **Due today**, **All waiting words**, **Reviewed**, **Not a mistake**, and **All history**. Sorting by most repeated uses the number of distinct real sessions that flagged a word; samples and duplicate session records do not inflate it. A word can be moved to tomorrow or next week, then brought back to today. Due dates follow the local calendar and do not send background notifications. Reviewed or dismissed words can be explicitly added to today's review again. Scheduling changes do not count as practice.

CSV and JSON downloads are available on session details and the review page. A session download contains that session; the review-page download contains all saved recitation and sample sessions, with samples identified and excluded from aggregate progress. JSON includes validated session records, derived recitation progress, and review history. CSV includes session summaries and individual flags, including short recognized phrases; spreadsheet formula-like text is escaped. These downloads do not include manual sessions, account settings, or microphone audio. JSON import is not provided.

Versioned, validated records live individually in `localStorage`. Damaged records are skipped without discarding other sessions. Interrupted active sessions recover from the latest checkpoint. Abrupt browser/process termination can lose work after that checkpoint. Unavailable or full storage produces a visible warning; unsaved in-memory changes do not survive closing the page.

Tabs synchronize records and protect recent recording ownership. A closed tab's ownership can take about 30 seconds to expire. Stale writes cannot remove newer confirmed evidence or recreate deleted sessions. Removal erases the session payload and leaves a small deletion marker; the immediate undo action can restore it. Deleting sessions updates derived progress without deleting personal memory marks, goals, manual records, or downloaded voice files. Clearing browser site data removes local history; no cloud backup is provided.

## Validation

Run from `apps/web/` (or `npm run verify` from the repo root):

```sh
npm run lint
npx tsc --noEmit
npm run test:sessions
node --experimental-strip-types --test scripts/test-reader-session.mjs
node --experimental-strip-types --test scripts/test-review-management.mjs
npm run test:recitation
npm run test:offline
```

Automated checks cover session validation, storage/recovery, coverage, dates, source/range rules, review behavior, recognition alignment, and offline caching. Browser QA should also exercise real microphone permission, pause/resume/reload, sample exclusion, manual removal/undo, goals, and two-tab conflicts. Desktop browser checks do not establish physical-phone or tablet validation.
