# Importing QUL mushaf data as a pluggable script

How a Quran Universal Library (https://qul.tarteel.ai) download becomes a
script entry in `assets/mushaf-manifest.json` plus `quran-pages-<id>/` and
`quran-fonts/<id>/` directories.

QUL downloads require a (free) QUL account — anonymous users cannot download
resource files. Per-resource license terms are shown on the resource page
after signing in; record them in the manifest `source`/`license` fields when
importing. The site-wide terms are https://www.tarteel.ai/terms.

## QUL export shapes

### Mushaf layout (`resources/mushaf-layout/<id>`, formats: sqlite/docx/images)

One row per physical line (the `pages` table):

| field | meaning |
|---|---|
| `page_number` | 1-based page |
| `line_number` | 1-based row on the page |
| `line_type` | `surah_name` | `basmallah` | `ayah` |
| `is_centered` | line is centred, not justified |
| `first_word_id` / `last_word_id` | inclusive global word-id range (ayah lines only) |
| `surah_number` | chapter for `surah_name` (and usually `basmallah`) rows |

Word ids are global across the mushaf and **include ayah-end markers** (each
ayah's final marker is a `words` row with `char_type_name = 'end'`).

JSON form we consume (write this shape when converting the sqlite download):

```json
{ "pages": [ { "page_number": 1, "line_number": 1, "line_type": "surah_name",
               "is_centered": true, "first_word_id": null, "last_word_id": null,
               "surah_number": 1 } ] }
```

A bare array of the same rows is also accepted.

### Quran script, word-by-word (`resources/quran-script/<id>`, formats: json/sqlite)

Keyed by `surah:ayah` verse key:

```json
{ "1:1": { "verse_key": "1:1", "text": "<verse text>", "script_type": "code_v1",
           "font_family": "p1-v1", "page_number": 1,
           "words": [ { "position": 1, "text": "<glyph code or unicode>",
                        "location": "1:1:1" } ] } }
```

For glyph scripts (`script_type` `code_v1`/`code_v2`) `words[].text` is the
glyph code string rendered by the per-page font. Ayah-end markers appear as
the last `words[]` entry per ayah (`char_type` `end`, `text` = ayah number
glyph).

Extensions our importer honours (not part of the stock QUL JSON, but trivially
produced from the sqlite `words` table — see `export-qul-shape.mjs`):

- `words[].id` — global word id, used to resolve layout `first/last_word_id`
  ranges. Without it the importer assigns dense ids `1..N` in Quran order.
- `words[].char_type` — `"word"` or `"end"`; when absent, the last word of
  each ayah is treated as the end marker.
- `words[].unicode` — canonical Uthmani text for a glyph word (populate from
  a Unicode-text wbw resource such as `KFGQPC Hafs script` id 312). Falls
  back to `text`.
- `lines[].is_centered` → written to the page JSON as `centeredLines`.

`--layout` and `--words` also accept the sqlite download directly (`.db`): the
`pages` and `words` tables are read with `node:sqlite` (Node >= 22.13) via
`scripts/lib/qul-sqlite.mjs` and normalized to the JSON shapes above (`''`
empty strings → `null`, `is_centered` 0/1 → bool; `words` provides
`id`/`location`/`surah`/`ayah`/`word`/`text`, so `char_type` defaults to "last
word of the ayah is the end marker").

### Recitation with word segments (`resources/recitation/<id>`, tag "With segments")

Two package shapes exist; the importer detects which one it was given:

- **Ayah-by-ayah** — json `{ "1:1": { surah_number, ayah_number, audio_url,
  duration, segments: [[wordPosition, startMs, endMs], ...] }, ... }`; sqlite
  has a `verses` table with the same columns (`segments` is a JSON string).
- **Surah-by-surah** — a directory with `surah.json`
  (`{ "<surah>": { surah_number, audio_url, duration } }`) and
  `segments.json` (`{ "s:a": { segments, duration_sec, duration_ms,
  timestamp_from, timestamp_to } }`, absolute ms inside the surah file);
  sqlite has `surah_list` + `segments` tables.

QUL asks that recitation audio be **self-hosted in production** rather than
hotlinking `audio-cdn.tarteel.ai` — mirror the files the pack's `audioBase`
points at before shipping.

```sh
node scripts/import-qul-recitation.mjs --input <file.json|file.db|dir> \
  --slug <slug> --name "<Reciter name>" \
  [--style murattal|mujawwad|muallim] [--qul <resource id>] [--allow-gaps]
node scripts/generate-segments-catalog.mjs   # regenerate catalog.json
```

Output `assets/recitation-segments/<slug>.json`:

```json
{ "version": 1,                                  // 2 for surah-by-surah packs
  "source": { "qul": "…", "kind": "ayah",        // "surah" for version 2
              "importedAt": "YYYY-MM-DD",
              "note": "word-level timing; segments are [wordPosition, startMs, endMs]" },
  "reciterId": null, "name": "…", "style": "murattal",
  "audioBase": "https://…/",                     // common prefix of audio_urls
  "ayahs": { "1:1": { "url": "<remainder>",      // v2 adds "startMs"/"endMs"
                      "segments": [[pos, ms, ms], ...] } } }
```

Segments are validated against our `quran-pages-v1` word counts: out-of-range
positions are dropped (reported), an ayah with no usable segments keeps
`segments: []` (plays as a whole ayah), and an ayah missing from the package
aborts the import unless `--allow-gaps`. `catalog.json` is rebuilt by scanning
every `<slug>.json` in the directory (`writeSegmentsCatalog`).

### Word-by-word translation (`resources/translation/<id>` filtered "Word by word")

json `{ "s:a:wordPosition": "text", ... }`; sqlite table `word_translation`
(`surah_number`, `ayah_number`, `word_number`, `text`).

```sh
node scripts/import-qul-word-translation.mjs --input <file.json|file.db> \
  --id <en-wbw-qul> --name "<Name>" --language en [--qul <id>] [--license "..."]
```

Output `assets/word-translations/<id>/<chapter>.json`:

```json
{ "id": "en-wbw-qul", "chapter": 1,
  "verses": { "1": ["In", "the", "name", "…"] } }
```

Gloss arrays are dense 1..n (n = max position seen or our word count; missing
positions are `""`), HTML tags are stripped and whitespace collapsed; verses
whose gloss count differs from our word count produce a warning, not a
failure. `assets/word-translations/catalog.json`
(`{ version: 1, wordTranslations: [{ id, name, language, languageName,
license, path }] }`) is merged by id and sorted by languageName then name.
The per-chapter files are Git LFS; the catalog is plain JSON.

### Mutashabihat (`resources/mutashabihat/<id>`) and similar ayah (`resources/similar-ayah/<id>`)

Mutashabihat is a directory with `phrases.json` (`{ "<phraseId>": { surahs,
ayahs, count, source: { key, from, to }, ayah: { "<key>": [[from, to], ...] } }
}`) and `phrase_verses.json` (`{ "<key>": [phraseId, ...] }`). Similar-ayah is
json `{ "<key>": [{ matched_ayah_key, matched_words_count, coverage, score,
match_words: [[from, to], ...] }] }`; sqlite table `similar_ayahs` with the
same columns plus `match_words_range` (JSON string).

```sh
node scripts/import-qul-mutashabihat.mjs --input <mutashabihat dir> \
  [--similar <matching_ayah.json|.db>] [--qul 73] [--similar-qul 74]
```

Outputs `assets/mutashabihat-v1.json`
(`{ version, source, phrases, byVerse }` — `byVerse` ids sorted by phrase
`count` desc) and `assets/similar-ayah-v1.json`
(`{ version, source, byVerse: { "<key>": [{ key, words, coverage, score,
ranges }] } }` — matches sorted by score then coverage desc). Both are small
plain JSON mirrored to `public/` normally. Word ranges are clipped or dropped
against our word counts (similar-ayah validates against the *matched* ayah),
phrases left with no ranges are removed, and dangling ids are pruned from
`byVerse`.

### Fonts (`resources/font/<id>`)

Per the font tutorial (`docs/tutorial-font-end-to-end`), font resources ship
`woff`/`woff2`/`ttf` downloads plus a glyph-preview tab; woff2 is preferred for
web with ttf kept as fallback, and callers should always define a fallback
font stack (our readers fall back to Noto Naskh Arabic).

- Glyph scripts: one font file per page, named `p<n>` (ttf/woff/woff2); QUL
  CDN pattern `static-cdn.tarteel.ai/qul/fonts/quran_fonts/<set>/<fmt>/p<n>.<ext>`.
- Text scripts: a single (often variable) font file shared by all pages.

Glyph-style and Unicode-style fonts are not interchangeable (the tutorial
explicitly warns against assuming they are): `kind: "glyph"` pages render
`word.code` through the per-page font, `kind: "text"` pages render `word.text`
through the script's single `fontFamily`. Do not mix the two within a script.

### Data model (`docs/data-model`)

QUL models Quran → Surah → Ayah → Word with join keys `surah_id`,
`ayah_number`, `word_position`. The script resource's `words[].location`
(`surah:ayah:position`) is exactly that triple; the importer maps it to our
`chapterId`/`verseId`/`position` and `wordKey`. Join other resources
(translation, morphology) on the same keys if needed later.

## Our layout

```
assets/mushaf-manifest.json        # script registry — see schema below
assets/quran-pages-<id>/<n>.json   # per-page data (our schema)
assets/quran-fonts/<id>/p<n>.woff2 # kind=glyph: per-page fonts
assets/quran-fonts/<id>/<file>     # kind=text: one shared font file
```

`qpc-v1` keeps its historical paths (`quran-pages-v1/`, `quran-fonts/v1/`).

### `mushaf-manifest.json`

```json
{ "version": 1, "default": "qpc-v1",
  "scripts": [ {
    "id": "qpc-v1",
    "name": "Madani (Uthman Taha 1405H) — QPC V1",
    "kind": "glyph",                // "glyph": per-page fonts + word.code
                                    // "text":  single font + word.text
    "pages": 604,
    "linesPerPage": 15,
    "pagesPath": "quran-pages-v1",  // under assets/ (and public/ on web)
    "fontsPath": "quran-fonts/v1",  // directory of p<n>.woff2 (glyph)
    "fontFile": null,               // kind=text: file inside fontsPath
    "fontFamilyPrefix": "qcf-p",    // glyph: family = prefix + page number
    "fontFamily": null,             // text: single registered family name
    "pageEndOrdinals": [29, "…"],   // word ordinal ending each page (optional;
                                    // omit when identical to the default)
    "source": "…", "edition": "1405H" } ] }
```

Page JSON adds one optional field over the v1 schema:
`"centeredLines": [lineNumber, …]` — when present it overrides the reader's
built-in centring table. `kind: "text"` pages carry `word.text` instead of
`word.code` (code may be absent).

## Mapping rules (implemented by `scripts/import-qul-mushaf.mjs`)

| QUL | our page JSON |
|---|---|
| `line_type: surah_name` | `specialLines[] {kind:'surah-header', chapterId: surah_number}` |
| `line_type: basmallah` | `specialLines[] {kind:'basmala', chapterId}` — chapterId from the row's `surah_number`, else the preceding `surah_name` |
| `line_type: ayah` | `words[]` entries with `first_word_id <= id <= last_word_id`, `lineNumber = line_number` |
| `words[].location` | `chapterId`/`verseId`/`position` |
| end-marker words | `charType: 'end'` |
| `is_centered` ayah lines | `page.centeredLines` |
| page | `firstVerse`/`lastVerse` from its words |

## Usage

```sh
node scripts/import-qul-mushaf.mjs \
  --script qpc-v2 --kind glyph \
  --layout /path/layout.json --words /path/script-wbw.json \
  --fonts /path/fonts-v2 \
  --name "Madani (1421H) — QPC V2" --edition 1421H \
  --source "QUL quran-script/61 + mushaf-layout/10 + font/249 (KFGQPC)"
node scripts/validate-quran-mushaf.mjs --script qpc-v2
```

## Owner download checklist (QUL resource ids)

All links are `https://qul.tarteel.ai/resources/<category>/<id>` — sign in
first, pick the **json** (script) / **sqlite→convert** (layout) / **woff2**
(fonts) download.

| script | quran-script (wbw) | mushaf-layout | font |
|---|---|---|---|
| QPC V1 (reference) | 57 (glyph wbw; +312 for unicode text) | 15 | 238 |
| QPC V2 | 61 (+312 for unicode text) | 10 | 249 |
| IndoPak 15-line (Qudratullah) | 565 (Digital Khatt Indopak wbw) or 59 (Nastaleeq wbw) | 12 | 568 (Digital Khatt Indopak otf) or 242 (Indopak Nastaleeq) |
| IndoPak 16-line (Taj) | same as 15-line | 11 | same as 15-line |
| Digital Khatt (V2 Madani text) | 48 | 21 | 247 (Digital Khatt V2 otf) |

Layouts are also distributed as sqlite only; `import-qul-mushaf.mjs` reads the
`.db` directly, or export the `pages` table to the JSON shape above
(`sqlite3 file.db '.mode json' 'select * from pages'` or a small script).

Non-mushaf downloads:

| what | QUL resource | format | importer |
|---|---|---|---|
| Recitations | `resources/recitation` — filter tag "With segments" | json or sqlite; ayah-by-ayah or surah-by-surah packages | `import-qul-recitation.mjs` |
| Word-by-word | `resources/translation` filtered by "Word by word" | json or sqlite | `import-qul-word-translation.mjs` |
| Mutashabihat | `resources/mutashabihat/73` | json directory | `import-qul-mutashabihat.mjs` |
| Similar ayah | `resources/similar-ayah/74` | json or sqlite | `import-qul-mutashabihat.mjs --similar` |

QUL asks that recitation audio be self-hosted in production rather than
hotlinking `audio-cdn.tarteel.ai` — mirror the files before a public release.

### IndoPak script note

`assets/quran-pages-indopak/` is generated by `scripts/fetch-tarteel-assets.mjs`
from TarteelAI's indopak-word-by-word text laid out on the QCF V1 geometry
(manifest id `indopak`, `kind: "text"`, `fontFile: null` — system font stack).
To upgrade to the proper calligraphy, download QUL font resource 568 (Digital
Khatt Indopak) or 242 (Indopak Nastaleeq) into `assets/quran-fonts/indopak/`
and set `fontFile` on the `indopak` manifest entry. A true IndoPak page
layout still needs `import-qul-mushaf.mjs` with the QUL layout/script/font
ids in the table above.
