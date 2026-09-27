# Quran rendering assets

- Quran page and line data: Quran Foundation Content API, Madani V1 / Mushaf 2.
- QCF V1 page fonts: Quran Foundation font CDN / King Fahd Glorious Quran Printing Complex.
- Bismillah vector: Quran.com frontend public asset, sourced from King Fahd Glorious Quran Printing Complex artwork.
- English translation: Umm Muhammad (Saheeh International), sourced from Tanzil through the installed quran-json 3.1.2 package by Risan Bagja Pradana. English transliteration: Tanzil. Original chapter records are included unchanged in quran-en. See the package README and LICENSE.txt for attribution and terms.
- Tajweed word markup (tajweed-v1.json) and word-level recitation segments (recitation-segments/*.json): Quran Foundation / Quran.com public content API v4 (https://quran.com, API docs https://api-docs.quran.com). Fetched 2026-09-27 via scripts/generate-tajweed.mjs and scripts/generate-recitation-segments.mjs; reciter ids 7 (Mishari Rashid Alafasy) and 6 (Mahmoud Khalil Al-Husary). The API documentation describes the content as freely usable with attribution; commercial terms live at https://api-docs.quran.com and the quran.com site terms — confirm before a commercial release.

These assets are included for the local prototype. Confirm the upstream usage and redistribution terms before a public or commercial release.

## Interface artwork

- `art/goal-garden.png`: original generated garden illustration created for this prototype from a written art direction. It is not extracted from the reference app or recording.
