"""Recreate the optional attributed Al-Fatihah fixture. No inference involved."""
from pathlib import Path
from math import gcd
import urllib.request
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

root = Path(__file__).resolve().parents[1]
build = root / 'scripts' / 'offline-recitation-build'
build.mkdir(parents=True, exist_ok=True)
clips = []
for verse in range(1, 4):
    path = build / f'001{verse:03d}.mp3'
    if not path.exists():
        urllib.request.urlretrieve(f'https://everyayah.com/data/Alafasy_128kbps/{path.name}', path)
    audio, sample_rate = sf.read(path, dtype='float32', always_2d=True)
    divisor = gcd(sample_rate, 16000)
    audio = resample_poly(audio, 16000 // divisor, sample_rate // divisor, axis=0)
    clips.append(audio.mean(axis=1))
wave = np.concatenate(clips)
sf.write(root / 'public' / 'offline-recitation' / 'sample.wav', wave, 16000, subtype='PCM_16')
print(f'Optional fixture: {len(wave) / 16000:.6f}s, PCM16 mono 16kHz. See NOTICE.md for attribution.')
