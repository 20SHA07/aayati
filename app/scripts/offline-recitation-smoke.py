"""Recognize the sample using real native inference; no expected text is fed in."""
from pathlib import Path
import time
import json
import re
import numpy as np
import soundfile as sf
import sherpa_onnx

root = Path(__file__).resolve().parents[1] / 'public' / 'offline-recitation'
p = root / 'models'
started = time.perf_counter()
r = sherpa_onnx.OfflineRecognizer.from_transducer(
    encoder=str(p / 'encoder.onnx'), decoder=str(p / 'decoder.onnx'),
    joiner=str(p / 'joiner.onnx'), tokens=str(p / 'tokens.txt'), num_threads=2,
    model_type='nemo_transducer')
loaded = time.perf_counter()
audio, sr = sf.read(root / 'sample.wav', dtype='float32')
partials = []
for seconds in (2, 4, 6, 8, 10, 12, 14, len(audio) / sr):
    s = r.create_stream()
    began = time.perf_counter()
    s.accept_waveform(sr, audio[:round(sr * seconds)])
    r.decode_stream(s)
    partials.append({'atSeconds': seconds, 'inferenceSeconds': time.perf_counter()-began,
                     'text': s.result.text})
silence_results = []
for seconds in (2, 8):
    silent_stream = r.create_stream()
    silent_stream.accept_waveform(sr, np.zeros(sr * seconds, np.float32))
    r.decode_stream(silent_stream)
    silence_results.append({'seconds': seconds, 'text': silent_stream.result.text})
    assert not silent_stream.result.text.strip(), 'Silence was incorrectly transcribed'
report = {'runtime': 'sherpa-onnx native', 'loadSeconds': loaded-started,
          'inferenceSeconds': time.perf_counter()-loaded,
          'audioSeconds': len(audio)/sr, 'text': partials[-1]['text'], 'partials': partials,
          'silenceResults': silence_results}
(root / 'native-smoke-result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=True, indent=2))
normalized = re.sub(r'[\u064b-\u065f\u0670]', '', report['text']).strip()
assert normalized == 'بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم', 'Sample transcription changed'
