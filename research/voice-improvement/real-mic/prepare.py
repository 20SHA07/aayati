"""Convert raw tester recordings in recordings/ into benchmark fixtures.

Reads recipes.json (see recipes.example.json), decodes every clip, mixes to
mono, resamples to 16 kHz, writes wavs/<id>.wav (PCM16) and manifest.json in
the schema apps/web/scripts/benchmark-recitation-worker.cjs --fixtures reads.

Usage (repo root, voice-pack venv):
    packages/voice-pack/build/venv/Scripts/python research/voice-improvement/real-mic/prepare.py
"""
from pathlib import Path
from math import gcd
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

HERE = Path(__file__).resolve().parent
RAW = HERE / 'recordings'
OUT = HERE / 'wavs'
RECIPES = HERE / 'recipes.json'


def decode(source):
    """Return float32 mono samples + sample rate, via soundfile or ffmpeg."""
    try:
        audio, rate = sf.read(source, dtype='float32', always_2d=True)
        return audio.mean(axis=1), rate
    except Exception as direct_error:
        ffmpeg = shutil.which('ffmpeg')
        if not ffmpeg:
            raise SystemExit(
                f'Cannot decode {source.name}: {direct_error}\n'
                'libsndfile handles wav/flac/ogg/mp3. For .m4a/.aac install '
                'ffmpeg, or export the recording as WAV from the recorder app.')
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp:
            temp_path = Path(tmp.name)
        try:
            subprocess.run([ffmpeg, '-y', '-i', str(source), '-ar', '16000',
                            '-ac', '1', '-f', 'wav', str(temp_path)],
                           check=True, capture_output=True)
            audio, rate = sf.read(temp_path, dtype='float32', always_2d=True)
            return audio.mean(axis=1), rate
        finally:
            temp_path.unlink(missing_ok=True)


def verse_spec(recipe):
    if 'verses' in recipe:
        match = re.fullmatch(r'(\d+):(\d+)-(\d+)', str(recipe['verses']))
        if not match:
            raise SystemExit(f'{recipe["file"]}: verses must look like "112:1-4"')
        chapter, first, last = map(int, match.groups())
        return chapter, list(range(first, last + 1))
    chapter = recipe.get('chapterId')
    verse_ids = recipe.get('verseIds')
    if not isinstance(chapter, int) or not isinstance(verse_ids, list):
        raise SystemExit(f'{recipe["file"]}: needs "verses" or chapterId+verseIds')
    return chapter, verse_ids


def main():
    if not RECIPES.is_file():
        raise SystemExit(f'No {RECIPES} — copy recipes.example.json and describe your clips')
    recipes = json.loads(RECIPES.read_text(encoding='utf-8'))
    if not isinstance(recipes, list) or not recipes:
        raise SystemExit('recipes.json must be a non-empty list')
    OUT.mkdir(exist_ok=True)
    fixtures = []
    for recipe in recipes:
        source = RAW / recipe['file']
        if not source.is_file():
            raise SystemExit(f'Missing recording: {source}')
        identifier = recipe.get('id') or source.stem
        chapter, verse_ids = verse_spec(recipe)
        audio, rate = decode(source)
        if rate != 16000:
            divisor = gcd(rate, 16000)
            audio = resample_poly(audio, 16000 // divisor, rate // divisor).astype(np.float32)
        if not np.all(np.isfinite(audio)):
            raise SystemExit(f'{source.name}: non-finite samples after decode')
        peak = float(np.abs(audio).max()) if audio.size else 0.0
        if peak < 0.001:
            raise SystemExit(f'{source.name}: peak amplitude {peak:.5f} — likely silent or corrupt')
        wav_path = OUT / f'{identifier}.wav'
        sf.write(wav_path, audio, 16000, subtype='PCM_16', format='WAV')
        info = sf.info(wav_path)
        fixture = dict(id=identifier, path=f'wavs/{wav_path.name}',
                       reciter=recipe.get('speaker') or identifier,
                       chapterId=chapter, verseIds=verse_ids,
                       durationSeconds=round(info.duration, 3), sampleRate=16000,
                       channels=1, frames=info.frames, subtype='PCM_16',
                       source=dict(file=recipe['file'], notes=recipe.get('notes'),
                                   sha256=hashlib.sha256(source.read_bytes()).hexdigest()),
                       sha256=hashlib.sha256(wav_path.read_bytes()).hexdigest())
        if recipe.get('expectedPrefix'):
            fixture['expectedPrefix'] = recipe['expectedPrefix']
        if isinstance(recipe.get('repeat'), int) and recipe['repeat'] > 1:
            fixture['repeat'] = recipe['repeat']
        fixtures.append(fixture)
        print(f'{identifier}: {info.duration:.1f}s peak {peak:.2f} '
              f'{chapter}:{verse_ids[0]}-{verse_ids[-1]}')
    manifest = dict(
        version=1,
        description='Real-microphone tester recordings; see README.md.',
        processing='Decoded raw tester audio; mono mix; polyphase resample to 16kHz; PCM16 WAV. No gain normalisation, trimming, or noise handling.',
        fixtures=fixtures)
    (HERE / 'manifest.json').write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'wrote manifest.json with {len(fixtures)} fixtures')


if __name__ == '__main__':
    main()
