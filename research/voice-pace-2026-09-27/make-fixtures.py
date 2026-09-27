"""Create no-pause synthetic fixtures for the phrase-commit benchmark.

Alafasy_112_nopause: every internal silence >150ms in the complete Al-Ikhlas
recitation is shortened to 120ms (energy-based detection, threshold from the
file's own noise floor). Alafasy_112x3_nopause: that file concatenated 3x.

Scratch tooling; output WAVs land in research/voice-improvement/fixtures/.
"""
import json
import struct
import wave
import hashlib
import os

FIX = os.path.join(os.path.dirname(__file__), "..", "voice-improvement", "fixtures")
SRC = os.path.join(FIX, "Alafasy_128kbps-112-complete.wav")
SR = 16000


def read_wav(path):
    with wave.open(path, "rb") as w:
        assert w.getsampwidth() == 2 and w.getnchannels() == 1 and w.getframerate() == SR
        n = w.getnframes()
        data = struct.unpack(f"<{n}h", w.readframes(n))
    return list(data)


def write_wav(path, samples):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(struct.pack(f"<{len(samples)}h", *samples))


def silence_runs(samples, frame=160):  # 10ms frames
    """Return [(start_sample, end_sample)] of quiet runs, threshold = 5x noise floor rms."""
    rms = []
    for i in range(0, len(samples) - frame + 1, frame):
        rms.append((sum(s * s for s in samples[i:i + frame]) / frame) ** 0.5)
    floor = sorted(rms)[len(rms) // 20]  # bottom 5% as noise-floor proxy
    thresh = max(floor * 5, 30.0)
    quiet = [r < thresh for r in rms]
    runs, i = [], 0
    while i < len(quiet):
        if quiet[i]:
            j = i
            while j < len(quiet) and quiet[j]:
                j += 1
            runs.append((i * frame, min(j * frame, len(samples))))
            i = j
        else:
            i += 1
    return [r for r in runs if (r[1] - r[0]) / SR > 0.15], thresh


def shrink_silences(samples, runs, target_ms=120):
    target = int(target_ms * SR / 1000)
    out = []
    pos = 0
    for s, e in runs:
        out.extend(samples[pos:s + target // 2])
        pos = e - target // 2
    out.extend(samples[pos:])
    return out


def meta(path, samples):
    data = open(path, "rb").read()
    return {
        "durationSeconds": len(samples) / SR,
        "sampleRate": SR, "channels": 1, "frames": len(samples), "subtype": "PCM_16",
        "sha256": hashlib.sha256(data).hexdigest(),
    }


def main():
    src = read_wav(SRC)
    runs, thresh = silence_runs(src)
    print(f"noise threshold {thresh:.1f}; silences>150ms: {[(r[0]/SR, r[1]/SR) for r in runs]}")

    np1 = shrink_silences(src, runs)
    out1 = os.path.join(FIX, "Alafasy_112_nopause.wav")
    write_wav(out1, np1)
    print("Alafasy_112_nopause", meta(out1, np1))

    np3 = np1 * 3
    out3 = os.path.join(FIX, "Alafasy_112x3_nopause.wav")
    write_wav(out3, np3)
    print("Alafasy_112x3_nopause", meta(out3, np3))


if __name__ == "__main__":
    main()
