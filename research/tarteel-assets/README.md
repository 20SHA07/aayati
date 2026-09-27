# TarteelAI GitHub repositories — what we took and what we skipped

Survey date: 2026-09-27 (https://github.com/orgs/TarteelAI/repositories, 15 repos).

## Imported (via `npm run fetch:tarteel -w @hifz/quran-data`)

All from `TarteelAI/quran-assets` (sha pinned in
`packages/quran-data/scripts/fetch-tarteel-assets.mjs`):

| source path | our asset | notes |
|---|---|---|
| `translations/tanzil/*.json`, `translations/quranenc/*.json` | `assets/translations/<source>-<id>.json` + `catalog.json` | 186 translations (113 Tanzil, 73 QuranEnc). QuranEnc `"(n) "` verse prefixes stripped. Git LFS. |
| `tafsir/*.json` | `assets/tafsir/<id>/<chapter>.json` + `catalog.json` | 15 tafsirs (ar ×5, en ×3, ur ×3, bn ×3, ru ×1). HTML sanitised to a tag whitelist at generation time. Git LFS. |
| `indopak-word-by-word/*.json` | `assets/quran-pages-indopak/<n>.json` + `indopak` manifest script | IndoPak words placed on the QCF V1 15-line page geometry. 7 ayahs segment words differently from V1 and are realigned deterministically (generic whitespace split plus an explicit `INDOPAK_ALIGNMENT` table: 4:91 and 26:92 split one token, 8:6 and 37:130 merge two, 88:21/97:3/98:5 split spaced tokens). No IndoPak font is bundled (`fontFile: null`, system Nastaliq/Naskh stack); QUL fonts 568/242 can be dropped in later. |
| `metadata/revelation-data.csv` | `assets/revelation-order-v1.json` | Shown in the reader's chapter drawer. |

## Already covered by our repo

- `quran-assets/pages/*.json` — QCF V1 codes; identical to `quran-pages-v1`.
- `quran-assets/audio/alafasy-ayah-manifest.json` — same `[word, startMs, endMs]`
  timings as `recitation-segments/alafasy.json` (Quran.com API v4).
- `quran-assets/metadata/{juz,hizb}-info.json`, `surah-info.json` — juz/hizb/rub
  and chapter names already derive from `quran-reference-v1.json` / quran-json.
- `quran-ttx` — TTX (XML) dumps of the QCF page fonts we ship as TTF/WOFF2.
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
