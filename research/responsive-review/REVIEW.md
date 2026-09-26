# Responsive phone, tablet and web review

September 10, 2026. Preview: http://localhost:3000/

## Layout behavior

- Up to 440px: retains the approved phone composition.
- From 441px: the application uses the full available width, with larger cards, spacing and dialogs.
- From 680px: tablet layouts arrange related sections into columns. Settings, goals, activity, memorization, community, account and Premium each have appropriate wider compositions.
- From 1100px: desktop web navigation remains visible in a sidebar. Content fills the remaining workspace, with reading-width limits for comfortable text and forms. The sidebar scrolls on short windows.
- Quran page sizing uses the actual reader container's width and height. Wide but short landscape screens keep readable text and scroll through the full page instead of shrinking it to a miniature. Page changes reset reading scroll to the top.
- Light/Auto themes, keyboard navigation and saved preferences continue to work. New section navigation starts at the top; Back preserves the existing screen position.

## Browser checks

| Viewport | Verified |
| --- | --- |
| 440×955 | Approved phone Dashboard composition preserved |
| 540×960 | Surface and content use all 540px; no document overflow |
| 680×900 | Narrow tablet goal editor and advanced controls fit |
| 768×1024 | Tablet Dashboard columns and cards; no overlapping card text; reader font 25.53px, no horizontal Quran overflow |
| 1024×1366 | iPad Pro Settings, Mushaf preview, goals and navigation; reader font 36.93px and 677px page frame, no horizontal Quran overflow |
| 844×390 | Landscape reader font 28px, 842px full page in a vertically scrolling surface; no horizontal Quran overflow; next-page scroll resets to 0 |
| 1100×600 | Desktop sidebar account controls remain reachable through scrolling |
| 1440×1000 | Desktop Dashboard, Activity, Community, Memorization, Settings, Account, Premium and centered session/streak dialogs; light theme and navigation focus/scroll |

Nineteen screenshots accompany this review. These are browser viewport simulations, not physical-device Safari tests.

## Code checks

- Production build passed all five stages.
- Full ESLint passed.
- TypeScript passed.
- Reader validation again passed all 604 pages and 6,236 ayahs; source Quran data was not modified.
- Representative official font metrics checked on pages 1, 2, 443 and 604 to support the responsive line geometry.

The existing local-prototype service boundaries remain unchanged; this update is the responsive tablet and desktop web presentation of the same app.
