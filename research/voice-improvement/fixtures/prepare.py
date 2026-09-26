"""Convert existing attributed test clips locally. No network access or training."""
from pathlib import Path
from math import gcd
import hashlib
import json

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

OUTPUT = Path(__file__).resolve().parent
WORKSPACE = OUTPUT.parents[2]
SOURCE = WORKSPACE / 'app' / 'scripts' / 'offline-recitation-build'
QURAN = WORKSPACE / 'app' / 'public' / 'quran-pages-v1' / '604.json'
RECITERS = ('Alafasy_128kbps', 'Husary_128kbps')
words = json.loads(QURAN.read_text(encoding='utf-8'))['words']


def expected(verses):
    selected = [word for word in words if word['charType'] == 'word'
                and word['chapterId'] == 112 and word['verseId'] in verses]
    return (' '.join(word['text'] for word in selected),
            [f"112:{word['verseId']}:{word['position']}" for word in selected])


def write_fixture(identifier, reciter, verses, audio, sources):
    path = OUTPUT / f'{identifier}.wav'
    sf.write(path, audio, 16000, subtype='PCM_16', format='WAV')
    info = sf.info(path)
    assert info.samplerate == 16000 and info.channels == 1 and info.subtype == 'PCM_16'
    assert info.frames == len(audio)
    text, keys = expected(verses)
    return dict(id=identifier, path=path.name, reciter=reciter, chapterId=112,
                verseIds=verses, expectedText=text, expectedWordKeys=keys,
                durationSeconds=info.duration, sampleRate=16000, channels=1,
                frames=info.frames, subtype='PCM_16', source=sources,
                sha256=hashlib.sha256(path.read_bytes()).hexdigest())


fixtures = []
for reciter in RECITERS:
    converted = []
    sources = []
    for verse in range(1, 5):
        basename = f'{reciter}-112{verse:03d}'
        source = SOURCE / f'{basename}.mp3'
        if not source.is_file():
            raise FileNotFoundError(f'Existing local test clip required: {source}')
        audio, rate = sf.read(source, dtype='float32', always_2d=True)
        audio = audio.mean(axis=1)
        if rate != 16000:
            divisor = gcd(rate, 16000)
            audio = resample_poly(audio, 16000 // divisor, rate // divisor).astype(np.float32)
        assert np.all(np.isfinite(audio))
        provenance = dict(url=f'https://everyayah.com/data/{reciter}/112{verse:03d}.mp3',
                          localPath=str(source.relative_to(WORKSPACE)).replace('\\', '/'),
                          sha256=hashlib.sha256(source.read_bytes()).hexdigest())
        fixture = write_fixture(basename, reciter, [verse], audio, [provenance])
        fixtures.append(fixture)
        # Concatenate the exact quantized fixture samples, with no inserted gaps.
        clip, _ = sf.read(OUTPUT / fixture['path'], dtype='int16')
        converted.append(clip)
        sources.append(provenance)
    fixtures.append(write_fixture(f'{reciter}-112-complete', reciter, [1, 2, 3, 4],
                                  np.concatenate(converted), sources))

manifest = dict(version=1, description='Additional attributed local reciter fixtures; not user microphone recordings.',
                canonicalTextSource='app/public/quran-pages-v1/604.json',
                processing='Decoded existing MP3; equal-channel mono mix; polyphase resample to 16kHz; PCM16 WAV. No gain, trimming, added silence, model training, or network access.',
                fixtures=fixtures)
(OUTPUT / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps([dict(id=item['id'], seconds=item['durationSeconds'], words=len(item['expectedWordKeys'])) for item in fixtures], indent=2))
