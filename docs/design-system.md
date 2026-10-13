# Hifz design system — "Illuminated Manuscript"

Shared source of truth for `apps/web` (CSS custom properties) and `apps/mobile`
(Flutter `ThemeData` + `HifzTokens` extension). Any change here must land in both.

## 1. Idea

Hifz should feel like opening a beautifully bound mushaf, not a fitness tracker.
Warm parchment, deep ink, restrained emerald and gold, hairline geometry. Calm,
unhurried, legible. Nothing gamified-loud: no diamonds, badges, flames, neon.

Principles:
- **Quran first.** The reader is the hero; every other screen exists to bring you
  back to it. Home leads with "Continue".
- **Quiet hierarchy.** One serif display voice, one sans UI voice, one accent.
- **Ornament is structural.** Gold hairlines, double rules and the girih star
  pattern frame content; they never decorate for their own sake.
- **Light-first, night-ready.** `Auto` follows the system; both themes are
  first-class and every colour goes through a token.

## 2. Colour tokens

| token            | light (`.theme-light`, default) | dark (`.theme-dark`) | use |
|------------------|--------------------------------|----------------------|-----|
| `--bg`           | `#F5EFE3` parchment            | `#131110` ink        | page background |
| `--bg-deep`      | `#EDE4D3`                      | `#0D0C0B`            | sidebar / canvas behind cards |
| `--surface`      | `#FFFCF5`                      | `#1C1916`            | cards, sheets |
| `--surface-2`    | `#F3ECDD`                      | `#252119`            | nested surfaces, inputs |
| `--surface-3`    | `#E8DFCB`                      | `#302A22`            | pressed / selected fills |
| `--line`         | `#DCD1BC`                      | `#352E25`     | card borders |
| `--line-soft`    | `#EAE2D1`                      | `#28231C`            | dividers inside cards |
| `--hairline`     | `rgba(184,137,46,.45)`         | `rgba(216,178,94,.35)` | gold inner hairline on framed cards |
| `--text`         | `#1E1B17`                      | `#F2EBDD`            | primary text |
| `--text-2`       | `#4E4739`                      | `#C9BFAD`            | secondary text |
| `--muted`        | `#7B7261`                      | `#9C927F`            | tertiary / captions |
| `--accent`       | `#1F6F50` emerald              | `#5FB98E`            | primary actions, active nav, progress |
| `--accent-ink`   | `#FFFFFF`                      | `#0F2A1E`            | text on accent |
| `--accent-soft`  | `#DDEEE4`                      | `#1B3328`            | accent tints (chips, icon wells) |
| `--gold`         | `#B8892E`                      | `#D8B25E`            | ornament, highlights, "today" |
| `--gold-soft`    | `#F5E9CB`                      | `#3A3020`            | gold tints |
| `--danger`       | `#A63A3A`                      | `#E07A7A`            | destructive |
| `--danger-soft`  | `#F6E0DE`                      | `#3A1F1F`            | |
| `--focus`        | `#1F6F50`                      | `#5FB98E`            | focus ring (2px, offset 2px) |
| `--shadow`       | `0 10px 30px rgba(60,40,10,.10)` | `0 10px 30px rgba(0,0,0,.45)` | elevated sheets/popovers only |

Reader surface (mushaf page) overrides: light page `#FBF6EA` text `#1A1714`;
dark page `#15130F` text `#EFE7D6`. Active word highlight: `--accent-soft`
background + `--accent` text. Similar/review word: `--gold`. Tajweed colours keep
their existing palette (they are semantic, not brand).

Never hard-code hex in component CSS/Dart; extend the token table instead.

## 3. Typography

- **Display / headings**: `Fraunces` (variable, Google Fonts via `next/font`;
  Flutter: bundle `Fraunces` static weights 500/600 via `google_fonts` or asset).
  Weight 500–600, tight tracking (`-0.02em`), optical size on.
  Sizes: h1 30/34, h2 22/26, h3 18/22, card-title 17/22.
- **UI / body**: `Inter` (existing). 15/22 body, 13/18 caption, 11/14 overline
  (uppercase, `.08em` tracking, `--muted`).
- **Arabic UI text** (quotes, surah names in lists): `Noto Naskh Arabic`
  (existing) 20–24px, line-height 1.9. Mushaf glyph fonts unchanged.
- Numerals in stats: Fraunces 28–36 with `font-variant-numeric: tabular-nums`.

## 4. Shape, space, motion

- Radius: `--r-sm 10px`, `--r-md 14px`, `--r-lg 20px`, `--r-xl 28px`, pills 999.
- Spacing scale: 4 / 8 / 12 / 16 / 20 / 24 / 32 / 48.
- Card = `--surface` + 1px `--line`, radius `--r-md`. **Framed card** (hero and
  key stats) adds `box-shadow: inset 0 0 0 1px var(--surface), inset 0 0 0 2px
  var(--hairline)` — a gold hairline sitting 1px inside the edge, recalling an
  illuminated border. Use framed cards sparingly (≤2 per screen).
- Ornament: `girih` 8-point-star tile as an inline SVG data-URI background,
  `--gold` at 6–8% opacity, on the Home hero and splash only. A `rule` element:
  1px `--line` with a centred small 8-point star in `--gold` — used as section
  divider on Home and in sheet headers.
- Motion: 160–220ms ease-out for state changes; page transitions none (route
  stack shows/hides). Respect `prefers-reduced-motion`.
- Touch targets ≥ 44px. Focus ring visible on all controls.

## 5. Components

- **Buttons**: primary (accent fill, accent-ink text, pill, 48px), secondary
  (1px `--line`, `--surface`, `--text`), ghost (text only, `--accent`), danger.
- **Icon button**: 40px circle, `--surface-2` on hover.
- **Chips / segmented**: pill group on `--surface-2`, active = `--surface` +
  1px `--line` + `--text`.
- **Progress**: 6px bar, `--surface-3` track, `--accent` fill, radius pill. Ring
  variant for goal cards (SVG, 3px stroke).
- **List rows**: 56–64px, leading 36px icon well (`--accent-soft` circle),
  title 15/500, detail 13 `--muted`, trailing chevron `--muted`.
- **Sheets**: `--surface`, radius `--r-xl` top corners (mobile) / centred
  dialog 560px (desktop), grabber `--line`, gold rule under the title.
- **Toast**: `--text` background with `--bg` text (inverted), pill.
- **Stat tile**: overline label, Fraunces number, optional caption.

## 6. Information architecture

Primary destinations (web sidebar ≥1100px; bottom tab bar below that; Flutter
bottom tabs):

1. **Home** — Continue, Today's plan, Review, Progress, Recent
2. **Quran** — the reader (full-screen route; on the web the sidebar stays)
3. **Plan** — goals (was "Goals")
4. **Memorize** — memorization marks, hifz lanes, review entry
5. **Activity** — sessions history, streak, charts, stats

Secondary (reachable from Home header and sidebar footer): Settings, Account.
Removed: the "Community" tab, local groups card, leaderboard, Highlights
carousel (product/YouTube/badge cards), "Ayah a Day" row, medals/milestones row,
streak-diamond week card. Streak survives as a quiet stat (number + 7 dots).

### Home composition (top → bottom)

1. **Header**: `Salam, <name>` in Fraunces + today's Gregorian and Hijri date
   (Intl `islamic-umalqura` calendar) as a caption. Right: Settings, Account.
2. **Continue** (framed card, girih wash): last reading position (surah name in
   Arabic via `surah-names` glyph font + transliteration, page, juz) with a
   preview of the first words of the verse. Actions: *Continue reading*
   (primary) and *Recite* (secondary, opens reader with the mic mode chooser).
   If a paused/interrupted recitation exists, it takes priority: *Resume
   recitation* + saved duration.
3. **Today** — active goals due in the current period as rows with progress
   rings; header action "Plan" → Plan tab. Empty: one quiet row "Set a daily
   plan" (→ new goal).
4. **Review** — `N words to revisit` row (hidden when 0).
5. **Progress** — 2×2 stat tiles: Quran covered %, Memorized verses, Practice
   time, Streak (with 7 dots). Tap → Activity / Memorize.
6. **Recent** — last 3 sessions (recitation or manual) as compact rows; "All"
   → Activity. Manual "Add session" lives here as a ghost button.
7. Footer: Help link (ghost).

Desktop (≥900px): two columns — left: Continue, Today, Recent; right: Review,
Progress. Max content width 1180px.
