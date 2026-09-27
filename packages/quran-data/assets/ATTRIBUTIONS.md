# Quran rendering assets

- Quran page and line data: Quran Foundation Content API, Madani V1 / Mushaf 2.
- QCF V1 page fonts: Quran Foundation font CDN / King Fahd Glorious Quran Printing Complex.
- Bismillah vector: Quran.com frontend public asset, sourced from King Fahd Glorious Quran Printing Complex artwork.
- English translation: Umm Muhammad (Saheeh International), sourced from Tanzil through the installed quran-json 3.1.2 package by Risan Bagja Pradana. English transliteration: Tanzil. Original chapter records are included unchanged in quran-en. See the package README and LICENSE.txt for attribution and terms.
- Tajweed word markup (tajweed-v1.json) and word-level recitation segments (recitation-segments/*.json): Quran Foundation / Quran.com public content API v4 (https://quran.com, API docs https://api-docs.quran.com). Fetched 2026-09-27 via scripts/generate-tajweed.mjs and scripts/generate-recitation-segments.mjs; reciter ids 7 (Mishari Rashid Alafasy) and 6 (Mahmoud Khalil Al-Husary). The API documentation describes the content as freely usable with attribution; commercial terms live at https://api-docs.quran.com and the quran.com site terms — confirm before a commercial release.
- Translations (translations/*.json, catalog at translations/catalog.json): imported verbatim from TarteelAI/quran-assets @ a5284b17034d36567e4a4bac982a17ba56837448 (scripts/fetch-tarteel-assets.mjs). `tanzil-*` entries are Tanzil.net text, licensed CC-BY 3.0 — reproduced verbatim, attribute to Tanzil (https://tanzil.net). `quranenc-*` entries are from QuranEnc (https://quranenc.com); see their site for per-translation terms.
- Tafsirs (tafsir/<id>/<chapter>.json, catalog at tafsir/catalog.json): TarteelAI/quran-assets @ a5284b1, originally sourced from quran.com / Quran Foundation (QDC). HTML is sanitized at generation time; text is otherwise verbatim.
- IndoPak word-by-word text (quran-pages-indopak/*.json): TarteelAI/quran-assets indopak-word-by-word, laid out on the QCF V1 15-line Madani page geometry.
- Revelation order (revelation-order-v1.json): Tanzil metadata revelation-data.csv, CC-BY 3.0 (https://tanzil.net).

These assets are included for the local prototype. Confirm the upstream usage and redistribution terms before a public or commercial release.

## Interface artwork

- `art/goal-garden.png`: original generated garden illustration created for this prototype from a written art direction. It is not extracted from the reference app or recording.
