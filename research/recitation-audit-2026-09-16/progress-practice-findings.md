# Recitation audit: progress, review, and practice

Audit date: 2026-09-16. Read-only audit of production code. Added only audit reproduction scripts and this report.

## Scope and useful existing safeguards

Read `recitation-sessions.ts`, `use-recitation-sessions.ts`, `reader-session.ts`, `review-management.ts`, `session-pages.tsx`, `reader-practice.tsx`, `practice-tools.ts`, `quran-search.ts`, `quran-search-panel.tsx`, and relevant reader/settings integration.

The system already separates samples from actual user progress, accepts only canonical word references, requires all words to complete a verse/page, preserves deletion tombstones, protects many stale saves, retains local work after ordinary failed storage writes, supports explicit false-alert dismissal, and does not grant recitation credit for manual review dismissal. The journal splits ongoing listening time at local midnight. These should be retained.

The audio practice component guards asynchronous playback and navigation by generation/abort, cleans up sound when closed or hidden, validates ranges, and advances its random question bag only after successful navigation. Text search returns escaped original Quran text and literal shared-word matches, with bounded results. These are sensible foundations.

The root auditor ran the normal session/practice suites. The extra scripts below intentionally assert the currently observed defects; their passing status means the defect was reproduced, not fixed.

## Proven actionable defects

### P2 — An unrelated successful operation hides an outstanding unsaved session

- Location: `app/app/recitation-sessions.ts:357–358`, `:445–452`, `:469–470`.
- Trigger: a write for session A fails because browser storage is full; A remains in the store's `dirty` set. After space becomes available, the user saves or removes a different session B.
- Actual behavior: a successful operation publishes `storageError: null` regardless of other dirty sessions. A's newest words remain only in memory. Reloading loses those words without any current global storage warning. The dirty marker exists but is not exposed as a pending-save status or recovery action.
- Evidence: first case in `research/recitation-audit-2026-09-16/repro-progress-practice.mjs` saves one extra word only to memory, successfully saves another session, asserts a null warning, reloads the store, and observes the lost word.
- Fix: derive persistence status from all outstanding dirty records, not the most recent operation. Expose a durable-save queue/retry-all action and show each unsaved session's state. A successful unrelated operation must not clear the warning.

### P2 — Retrying an old journal can overwrite a newer unsaved review choice

- Location: `app/app/recitation-sessions.ts:415–434`, `:451–452`; reader retry integration at `app/app/reader.tsx:331–342`.
- Trigger: a recitation checkpoint fails to save. While storage is still unavailable, the user dismisses a review word; the newer dismissal remains in store memory. Storage recovers and the user retries the older Reader journal.
- Actual behavior: the merge and stale-evidence checks compare the incoming checkpoint with disk only. They ignore newer dirty memory. The old checkpoint saves successfully, overwrites the dismissal, and even replaces the later in-memory timestamp with the earlier timestamp. The Reader intentionally avoids refreshing its journal while `sessionSaved` is false, so this is a relevant interaction between the two recovery paths.
- Evidence: second case in `repro-progress-practice.mjs` reproduces a dismissal present in the store immediately before retry, absent from both memory and disk after the reported-success retry.
- Fix: reconcile with both the newest in-memory record and persisted record. Preserve newer review choices and monotonic evidence across dirty checkpoints. Have retry save a reconciled record and refresh the journal from the accepted result.

### P2 — Listening settings silently change the chosen voice and speed

- Location: `app/app/settings-pages.tsx:146`, `:197`, `:210`; `app/app/reader-practice.tsx:23–24`; supported voices `app/app/practice-tools.ts:7–12`.
- Trigger: select a supported Settings choice such as Yasser Al-Dosari and 1.75×, then open Listen and repeat.
- Actual behavior: Settings offers 16 voices and 1.75×; practice only implements four voices and up to 1.5×. It silently uses Husary Mujawwad and 1× for these saved values. Settings continues to show the old choice because no preference update is made.
- Evidence: `research/recitation-audit-2026-09-16/audit-practice-settings-2026-09-16.mjs` executes the actual component with those preferences and verifies that `Audio.play()` is called using Husary's URL and playback rate 1. The test also verifies that no preference update is made.
- Fix: share one supported-reciter/speed catalog between settings and playback. Either implement all listed choices or remove/disable unavailable choices with a clear explanation. Avoid silently replacing a selected reciter.

### P2 — Several recitation feedback controls are saved but do nothing

- Location: `app/app/settings-pages.tsx:133–142`, `:200`; corresponding defaults `app/app/app-model.ts:81`, `:89–94`.
- Actual behavior: Session Start & Stop sound/vibration, Dropped Connection sound/vibration, and Spot Testing sound/vibration are displayed as working settings. Their preference fields have no production consumers beyond settings and defaults. The testing sound picker only previews a sound; actual test navigation never uses it. `tajweedColors` likewise has no reader/rendering consumer, despite the toggle promising Tajweed colors.
- Evidence: repository-wide reference inspection with `rg` over `app/app` finds no runtime reads of `sessionSound`, `sessionVibrate`, `connectionSound`, `connectionVibrate`, `testingSound`, `testingVibrate`, or `tajweedColors` outside their settings/type/default declarations.
- Fix: connect applicable events to a shared accessible feedback service or mark/remove unavailable controls. Offline recitation does not require a network connection, so the meaning of a dropped-connection alarm should be reconsidered.
- Distinction: mistake sound and mistake vibration are implemented (`reader.tsx:257`, `:447`) and should not be described as inert. Tajweed color rendering is separate from automatic pronunciation grading.

### P3 — Guidance contradicts the implemented practice system

- Location: `app/app/settings-pages.tsx:109`, `:216–220`.
- Actual behavior: the testing tutorial says automatic random testing is unavailable even though the actual Test me flow exists. Premium comparison advertises Tashkeel feedback and mistake playback while the app has neither Tashkeel assessment nor saved user recordings; the preview qualification appears only deeper in the premium sheet. Recitation settings correctly explain that pronunciation/Tashkeel grading is unsupported, making the app internally inconsistent.
- Fix: remove reference-app marketing from the functional app flow or clearly label it at entry, and rewrite the tutorial around the actual controls and limitations.

## Conditional risk, not a completed browser reproduction

### P2 candidate — A copied sessionStorage owner bypasses the other-tab recording guard

- Location: `app/app/use-recitation-sessions.ts:15–18`, `app/app/recitation-sessions.ts:373`, `:395`, `:441`.
- The owner token is persisted in sessionStorage and reused without an instance-identity handshake. Browser documents with an opener can receive a copy of the opener's sessionStorage. This browser behavior is documented by [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage).
- The third case in `repro-progress-practice.mjs` proves that two store instances supplied the same copied owner treat a currently active session as their own: the second initialization marks it interrupted, and its save bypasses the foreign-owner guard.
- This is a proven store-level conditional failure, not an observed production-browser tab-cloning failure in this audit. The actual opener/duplicate-tab user path still needs a real browser test.
- Improvement: use a per-document writer identity plus explicit recovery metadata, and enforce writer exclusivity with Web Locks or an atomic storage transaction. Do not use a clonable sessionStorage value alone as proof of sole ownership.

## Improvements and coverage gaps, separate from bugs

1. **Practice evidence:** retain per-segment display mode and hint use, so future reports can distinguish unaided practice from words shown on screen. The root auditor separately reproduced hidden/visible mode misclassification in the actual Reader harness; use the root finding rather than counting it again here.
2. **Review quality:** “Most repeated” counts sessions that contain a flag, not every failed attempt. That is accurately labelled in the review UI, but a repeatedly retried word within one session does not get a higher frequency. An event history would support meaningful attempt trends and better spaced review later.
3. **Portability:** export is useful, but there is no matching validated import/restore workflow. Downloads are copies, not yet a complete user-facing backup/restore system.
4. **Storage scale:** complete sessions are serialized synchronously to localStorage every checkpoint. Long histories and large sessions need a measured low-end-device benchmark, schema migration strategy, and transactional storage design. Deletion tombstones also accumulate without a retention/compaction plan. No numerical performance failure was measured in this subaudit.
5. **Search access:** results are capped at 20 with no pagination. The count is honest, but many matching verses are inaccessible unless the user narrows the query. Similar phrases use literal three-word groups, not a semantic/confusable-verse model; explain that distinction.
6. **Practice continuity:** audio deliberately stops when the document becomes hidden. Background/lock-screen listening, downloaded reciter recordings, and a timed final repetition turn are product choices that could improve practice, not failures of the current stated internet-only player.
7. **Random test persistence:** test order is saved best-effort to localStorage. When storage is unavailable, questions may repeat; the UI's absolute “Questions change until you have tried every verse” promise should be qualified or backed by an in-memory bag that survives reopening the sheet.
8. **Real-world verification:** add real-browser storage-pressure and multi-tab cases; actual mobile audio/autoplay/background cases; and end-to-end tests of toggling settings then using the corresponding feature. Current unit boundary mocks cannot establish browser-specific behavior.

## Reproduction commands and observed results

From the repository root:

```text
node --experimental-strip-types research/recitation-audit-2026-09-16/repro-progress-practice.mjs
```

Observed: both dirty-storage bugs reproduced; the equal-owner conditional guard failure reproduced. Exit 0.

```text
node --experimental-strip-types --test research/recitation-audit-2026-09-16/audit-practice-settings-2026-09-16.mjs
```

Observed: the actual practice component used Husary Mujawwad at 1× when configured for Yasser Al-Dosari at 1.75×; one reproduction test passed. Exit 0.

