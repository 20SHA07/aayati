# Additional local reciter fixtures

These ten WAV files are test media, **not user microphone recordings**. They were converted from the eight MP3 clips already present under `app/scripts/offline-recitation-build/`. This preparation performs no download, model training, or network access.

The original clips are Mishary Rashid Alafasy (`Alafasy_128kbps`) and Mahmoud Khalil Al-Husary (`Husary_128kbps`), Al-Ikhlas 112:1–4, previously obtained from EveryAyah. Each exact source URL, source-file SHA-256, and generated-file SHA-256 is recorded in `manifest.json`. Attribution identifies the source; it does not assert a new distribution license for the recordings.

Each fixture is mono, 16,000 Hz, signed PCM16 WAV. Stereo channels, where present, are averaged before polyphase resampling. No gain adjustment, trimming, noise suppression, or artificial silence is applied. The two `*-112-complete.wav` files concatenate the exact four quantized verse files in Quran order, retaining their existing leading/trailing pauses.

`manifest.json` contains a `fixtures` array. `path` is relative to this directory. `expectedText` and `expectedWordKeys` come from the app's canonical `app/public/quran-pages-v1/604.json`, excluding verse markers. The first-verse clips previously transcribed as 112:1 without an introductory basmala in `app/scripts/offline-recitation-build/reciter-probe-result.json`; no `expectedPrefix` is specified. Their previous durations were about 2.92 seconds (Alafasy) and 5.83 seconds (Husary).

Recreate from existing clips using the already-installed NumPy, SciPy, and SoundFile libraries:

```powershell
python research/voice-improvement/fixtures/prepare.py
```

These fixtures provide additional reciter/pacing checks beyond the supplied Al-Fatihah sample. They are a small evaluation set and do not establish accuracy across speakers, accents, room conditions, or microphones.
