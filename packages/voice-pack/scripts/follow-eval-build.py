"""Builds an evaluation set for the follow engine from the reciter audio and
word timings the app already ships (packages/quran-data/assets/recitation-segments).

For each passage and reciter the ayah MP3s are downloaded (cached), joined
into one 16 kHz mono wav, and the true end time of every timed word is written
next to it. With --speeds, time-stretched copies (same pitch, different pace)
are added for a subset.

  python scripts/follow-eval-build.py [--out build/follow-eval] [--speeds 0.7,1.4,1.8]

Everything lands in the gitignored build/ scratch area.
"""
import argparse, json, os, sys, urllib.request
import numpy as np, soundfile as sf, librosa

HERE = os.path.dirname(os.path.abspath(__file__))
PACK = os.path.join(HERE, "..")
SEGMENTS = os.path.join(PACK, "..", "quran-data", "assets", "recitation-segments")
# (chapter, first ayah, ayah count): long and short surahs, Meccan and Medinan,
# refrains and near-repeats (55, 77, 109), long lists (33:35).
PASSAGES = [(1, 1, 7), (2, 1, 5), (2, 255, 1), (2, 285, 2), (3, 190, 3), (4, 1, 1), (9, 128, 2), (12, 1, 6), (18, 1, 6), (19, 1, 9),
            (20, 1, 12), (24, 35, 1), (33, 35, 1), (36, 1, 12), (55, 1, 16), (56, 1, 16), (59, 22, 3), (67, 1, 4), (73, 1, 9), (77, 15, 14),
            (78, 1, 16), (89, 1, 14), (93, 1, 11), (94, 1, 8), (99, 1, 8), (103, 1, 3), (109, 1, 6), (112, 1, 4), (113, 1, 5), (114, 1, 6)]
RECITERS = ["alafasy", "husary", "sudais"]
SPEED_SUBSET = [(1, 1, 7), (2, 255, 1), (36, 1, 12), (55, 1, 16), (78, 1, 16), (112, 1, 4)]


def fetch(url, path):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return
    request = urllib.request.Request(url, headers={"User-Agent": "generic-client"})
    with urllib.request.urlopen(request, timeout=60) as response, open(path, "wb") as out:
        out.write(response.read())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=os.path.join(PACK, "build", "follow-eval"))
    parser.add_argument("--speeds", default="")
    args = parser.parse_args()
    speeds = [float(v) for v in args.speeds.split(",") if v]
    os.makedirs(os.path.join(args.out, "mp3"), exist_ok=True)
    manifest = []
    for slug in RECITERS:
        data = json.load(open(os.path.join(SEGMENTS, slug + ".json"), encoding="utf-8"))
        base = data["audioBase"]
        for chapter, first, count in PASSAGES:
            audio, words, offset, ok = [], [], 0.0, True
            for ayah in range(first, first + count):
                entry = data["ayahs"].get(f"{chapter}:{ayah}")
                if not entry:
                    ok = False; break
                url = entry["url"]
                url = ("https:" + url) if url.startswith("//") else url if url.startswith("http") else base + url
                mp3 = os.path.join(args.out, "mp3", f"{slug}-{chapter:03d}{ayah:03d}.mp3")
                try:
                    fetch(url, mp3)
                    pcm, rate = sf.read(mp3, dtype="float32", always_2d=True)
                except Exception as error:  # noqa: BLE001 - report and skip the passage
                    print("skip", slug, chapter, ayah, error, file=sys.stderr); ok = False; break
                pcm = pcm.mean(axis=1)
                if rate != 16000:
                    pcm = librosa.resample(pcm, orig_sr=rate, target_sr=16000)
                for position, _, end_ms in entry["segments"]:
                    words.append({"key": f"{chapter}:{ayah}:{position}", "end": round(offset + end_ms / 1000, 3)})
                audio.append(pcm); offset += len(pcm) / 16000
            if not ok or not audio:
                continue
            joined = np.concatenate(audio)
            name = f"{slug}-{chapter:03d}-{first:03d}"
            for speed in [1.0] + (speeds if (chapter, first, count) in SPEED_SUBSET else []):
                pcm = joined if speed == 1.0 else librosa.effects.time_stretch(joined, rate=speed)
                tag = name if speed == 1.0 else f"{name}-x{speed}"
                sf.write(os.path.join(args.out, tag + ".wav"), pcm, 16000, subtype="PCM_16")
                manifest.append({"name": tag, "reciter": slug, "start": f"{chapter}:{first}:1", "ayahs": [chapter, first, count], "speed": speed,
                                 "seconds": round(len(pcm) / 16000, 2), "words": [{"key": w["key"], "end": round(w["end"] / speed, 3)} for w in words]})
            print(name, round(len(joined) / 16000, 1), "s", len(words), "timed words", flush=True)
    json.dump(manifest, open(os.path.join(args.out, "manifest.json"), "w", encoding="utf-8"))
    print(len(manifest), "clips ->", args.out)


if __name__ == "__main__":
    main()
