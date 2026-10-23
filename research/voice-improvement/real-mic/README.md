# Real-microphone validation fixtures

Every fixture under `../fixtures/` is studio-quality reciter audio or a
synthetic amplitude/repetition transform of it. None of it is a phone
microphone in a real room. This directory turns recordings made by actual
testers into benchmark fixtures so that gap is measured, not assumed.

## 1. Record

Use any voice recorder that can export WAV, MP3, FLAC, or OGG (the
`recordings/` drop folder accepts whatever `soundfile` can decode; `.m4a`
needs `ffmpeg` on PATH). Phone mic in a normal room is exactly what we want —
do NOT use a quiet studio setup; background noise, fan hum, and an arm's-length
phone are the point.

Record short clips, 5–30 seconds each, of a contiguous verse range you know
the reference text for (short surahs like 112–114 or a few ayat of Al-Fatiha
are ideal). Capture a spread:

- a clean, careful recitation (baseline for your voice)
- the same verses at conversational distance / with fan or street noise
- a clip where you deliberately skip or substitute a word (proves the
  aligner notices)
- different speakers if possible (other family members, different accents)

Drop the files into `recordings/`.

## 2. Describe

Copy `recipes.example.json` to `recipes.json` and add one entry per file:

```json
{
  "file": "phone-desk-ikhlas.m4a",
  "id": "shaha-phone-desk-112",
  "speaker": "shaha-phone",
  "verses": "112:1-4",
  "notes": "Pixel voice recorder, desk, quiet room"
}
```

- `file` — name inside `recordings/` (required)
- `id` — fixture id; defaults to the filename stem (optional)
- `speaker` — free label shown in benchmark reports; include device/setting
  (e.g. `shaha-pixel-noisy`); defaults to `id`
- `verses` — `"<chapter>:<first>-<last>"`, or use `chapterId` + `verseIds`
- `expectedPrefix`: `"basmala"` if the clip starts with the basmala
- `repeat`: N if the clip loops the range N times with no gap
- `notes` — free text kept in the manifest for provenance

## 3. Prepare

```sh
packages/voice-pack/build/venv/Scripts/python research/voice-improvement/real-mic/prepare.py
```

(any Python 3.10+ with `soundfile scipy numpy` works; the voice-pack venv has
them). Writes `wavs/<id>.wav` (16 kHz mono PCM16) and `manifest.json`.

## 4. Benchmark

```sh
cd apps/web
node scripts/benchmark-recitation-worker.cjs \
  --fixtures ../../research/voice-improvement/real-mic/manifest.json \
  --output ../../research/voice-improvement/real-mic/report.json
```

Each scenario reports `sequenceRecall`, `sequencePrecision`,
`wordErrorRate`, and `maxSimulatedBacklogMs` (virtual chunk delay — watch it
against the live hook's 12 s unacknowledged-PCM fail-stop). Then the
transcript triage tool can classify what the recognizer actually heard:

```sh
node --experimental-strip-types scripts/triage-recitation-transcripts.mjs \
  --report ../../research/voice-improvement/real-mic/report.json
```

## Git

`recordings/` is gitignored — raw phone audio often contains names,
conversations, and formats we don't want in history. `wavs/` and
`manifest.json` are committable once you're happy with them; add
`recordings/` entries to `.gitignore` yourself if you prefer to keep the
whole directory local.
