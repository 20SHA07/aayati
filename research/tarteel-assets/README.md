# TarteelAI GitHub repositories — what we took and what we skipped

Survey date: 2026-09-27 (https://github.com/orgs/TarteelAI/repositories, 15 repos).

## Imported (via `npm run fetch:tarteel -w @hifz/quran-data`)

All from `TarteelAI/quran-assets` (sha pinned in
`packages/quran-data/scripts/fetch-tarteel-assets.mjs`):

| source path | our asset | notes |
|---|---|---|
| `translations/tanzil/*.json`, `translations/quranenc/*.json` | `assets/translations/<source>-<id>.json` + `catalog.json` | 186 translations (113 Tanzil, 73 QuranEnc). QuranEnc `"(n) "` verse prefixes stripped. Git LFS. |
| `tafsir/*.json` | `assets/tafsir/<id>/<chapter>.json` + `catalog.json` | 15 tafsirs (ar ×5, en ×3, ur ×3, bn ×3, ru ×1). HTML sanitised to a tag whitelist at generation time. Git LFS. |
| `pages/*.json` per-word `indopak` text | `assets/quran-pages-indopak/<n>.json` + `indopak` manifest script | IndoPak text placed on the QCF V1 15-line page geometry, aligned per-word (V1 occasionally merges two upstream words, e.g. "بَعْدَ مَا"; matched by normalized text). Note: `indopak-word-by-word/*.json` uses a *different* word segmentation (2,721 ayahs differ from V1) and is not used. The QUL IndoPak Nastaliq TTF (font 242) is bundled at `quran-fonts/indopak/indopak.ttf` (`fontFile: "indopak.ttf"`, family `indopak-text`). |
| `metadata/revelation-data.csv` | `assets/revelation-order-v1.json` | Shown in the reader's chapter drawer. |

## Imported QUL downloads (2026-10, `packages/quran-data/build/qul-downloads/`)

| resource (QUL id) | our asset | notes |
|---|---|---|
| translation/92 English wbw | `word-translations/en-wbw-qul/` | 114 chapter files, LFS |
| translation/93 Urdu wbw | `word-translations/ur-wbw-qul/` | " |
| translation/94 Bengali wbw | `word-translations/bn-wbw-qul/` | " |
| translation/96 Indonesian wbw | `word-translations/id-wbw-qul/` | " |
| translation/99 Turkish wbw | `word-translations/tr-wbw-qul/` | " |
| recitation/102 Abdur-Rahman as-Sudais | `recitation-segments/sudais.json` | ayah-by-ayah, `audioBase https://audio.qurancdn.com/Sudais/mp3/`; 1 out-of-range segment dropped (37:130) |
| recitation/408 Abdul Basit Murattal | `recitation-segments/abdul-basit.json` | surah-by-surah, `audioBase https://audio-cdn.tarteel.ai/quran/surah/abdulBasit/murattal/mp3/`; 3 out-of-range segments dropped (8:6, 2:181, 13:37) |
| recitation/422 Yasser Ad-Dussary | `recitation-segments/yasser-ad-dussary.json` | surah-by-surah, `audioBase https://audio-cdn.tarteel.ai/quran/surah/yasserAlDosari/murattal/mp3/`; 3 out-of-range segments dropped (8:6, 13:37, 2:181) |
| font/242 IndoPak Nastaliq | `quran-fonts/indopak/indopak.ttf` | wired via the `indopak` manifest script's `fontFile` |

Licence (all of the above, no per-resource licence text was displayed): per QUL resource page (`https://qul.tarteel.ai/resources/<kind>/<id>`); site terms https://www.tarteel.ai/terms. Recitation audio should be self-hosted for production.

## Already covered by our repo

- `quran-assets/pages/*.json` — QCF V1 codes; identical to `quran-pages-v1`.
- `quran-assets/audio/alafasy-ayah-manifest.json` — same `[word, startMs, endMs]`
  timings as `recitation-segments/alafasy.json` (Quran.com API v4).
- `quran-assets/metadata/{juz,hizb}-info.json`, `surah-info.json` — juz/hizb/rub
  and chapter names already derive from `quran-reference-v1.json` / quran-json.
- `quran-ttx` — TTX (XML) dumps of the QCF page fonts we ship as WOFF2. Our
  `quran-fonts/v1/p*.woff2` were rebuilt from these sources @ cd7631f3
  (main, 2026-10-08 — includes the kasra move 7:188:26→7:188:27) via
  `npm run build:fonts:ttx -w @hifz/quran-data`. Page 254 is kept from the
  original KFGQPC set: upstream inserted a glyph at U+FB90 there, renumbering
  FB91–FC14, and our `quran-pages-v1` codes predate that change.
- `quranic-universal-library` — we already have `import-qul-mushaf.mjs`;
  QUL data is downloaded from qul.tarteel.ai with an account, not from GitHub.

## Not usable for us (kept for reference only)

- `quran-assets/text/alphabet-{DI,UD}.json`, `vocab-*.txt`, `words-*.txt` and
  `language-models/{3,5}-gram-*.arpa` (KenLM n-grams over the Quran, diacritised
  and undiacritised). These target a CTC/DeepSpeech decoder with external LM.
  Our recogniser is a sherpa-onnx transducer (FastConformer hybrid, WASM
  build) whose runtime does not do n-gram shallow fusion; the Quran-constrained
  decoding we need is already done downstream by `recitation-core`'s aligner
  against the reference text. Revisit only if we move to a k2/sherpa build
  with LODR/LM fusion or a CTC model with a beam-search decoder.
- `tarteel-ml` (archived 2021) — DeepSpeech-era preprocessing/training scripts;
  `utils/text.py` normalisation is a subset of our `normalizeArabic`.
- `tnkeeh`, `tkseem` — ARBML forks (generic Arabic cleaning/tokenisation).
- `voice` — react-native-voice fork (we use sherpa-onnx on web and Flutter).
- `NeMo`, `Speech`, `nemo2riva` — upstream NVIDIA forks with no Tarteel-specific
  public commits of interest; `fastlane`, `celery-exporter`, `1click-hpc`,
  `pinax-badges`, `marafiq` — infra/vendor forks.
