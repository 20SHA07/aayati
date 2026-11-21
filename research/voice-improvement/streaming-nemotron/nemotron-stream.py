"""Cache-aware streaming run of onnx-community/nemotron-3.5-asr-streaming-0.6b-onnx-int4
over the voice-improvement fixtures. Scratch only.

Simulates live input: audio is consumed in 560 ms chunks (the graph's fixed size);
each chunk's encoder frames are greedily RNNT-decoded immediately. Expected words
come from packages/quran-data quran-pages-v1; scoring mirrors
apps/web/scripts/benchmark-recitation-worker.cjs (normalize + LCS/edit distance).

usage: python nemotron-stream.py <modeldir> <repo-root> <manifest> <wav-root> <out.json> [ar|auto] [threads] [ids,...]
"""
import sys, json, time, re, unicodedata
import numpy as np, soundfile as sf, librosa, onnxruntime as ort

MD, REPO, MANIFEST, WAVROOT, OUT = sys.argv[1:6]
LANG = {"ar": 7, "auto": 101}[sys.argv[6] if len(sys.argv) > 6 else "ar"]
THREADS = int(sys.argv[7]) if len(sys.argv) > 7 else 4
ONLY = set(sys.argv[8].split(",")) if len(sys.argv) > 8 else None

cfg = json.load(open(f"{MD}/genai_config.json"))["model"]
SR, HOP, NFFT, WIN, NMEL = 16000, 160, 512, 400, 128
CHUNK_FR, PRE = cfg["chunk_samples"] // HOP, cfg["pre_encode_cache_size"]  # 56, 9
BLANK, MAXSYM = cfg["blank_id"], cfg["max_symbols_per_step"]
LOGZERO = float(np.log(2 ** -24))
vocab = [l.rstrip("\n") for l in open(f"{MD}/vocab.txt", encoding="utf-8")]

so = ort.SessionOptions(); so.intra_op_num_threads = THREADS
mk = lambda n: ort.InferenceSession(f"{MD}/{n}.onnx", so, providers=["CPUExecutionProvider"])
enc, dec, joint = mk("encoder"), mk("decoder"), mk("joint")

MEL = librosa.filters.mel(sr=SR, n_fft=NFFT, n_mels=NMEL, fmin=0, fmax=8000, norm="slaney", htk=False).astype(np.float32)
WINDOW = np.pad(np.hanning(WIN), (NFFT - WIN) // 2).astype(np.float32)  # torch.hann_window(periodic=False), centred in n_fft

def logmel(x):
    x = np.concatenate([x[:1], x[1:] - 0.97 * x[:-1]]).astype(np.float32)
    x = np.pad(x, NFFT // 2)  # center=True, zero pad
    n = 1 + (len(x) - NFFT) // HOP
    frames = np.lib.stride_tricks.as_strided(x, (n, NFFT), (x.strides[0] * HOP, x.strides[0])) * WINDOW
    spec = np.abs(np.fft.rfft(frames, axis=1)) ** 2
    return np.log(spec @ MEL.T + 2 ** -24).astype(np.float32)  # [T, 128]

def dec_step(tok, h, c):
    o, h2, c2 = dec.run(None, {"targets": np.array([[tok]], np.int64), "h_in": h, "c_in": c})
    return o.transpose(0, 2, 1), h2, c2  # [1,1,640]

def tokens_to_text(ids):
    s = "".join(vocab[i] for i in ids if not (vocab[i].startswith("<") and vocab[i].endswith(">")))
    return s.replace("▁", " ").strip()

def run(audio, pre_fill):
    feats = logmel(audio)
    pad = (-len(feats)) % CHUNK_FR
    feats = np.concatenate([feats, np.full((pad + CHUNK_FR, NMEL), LOGZERO, np.float32)])  # one extra chunk to flush look-ahead
    cache_ch = np.zeros((1, 24, 56, 1024), np.float32); cache_t = np.zeros((1, 24, 1024, 8), np.float32)
    cache_len = np.zeros((1,), np.int64); pre = np.full((PRE, NMEL), pre_fill, np.float32)
    h = np.zeros((2, 1, 640), np.float32); c = np.zeros((2, 1, 640), np.float32)
    dout, hn, cn = dec_step(BLANK, h, c)
    ids, emit_t, compute, worst = [], [], 0.0, 0.0
    for k in range(0, len(feats), CHUNK_FR):
        chunk = feats[k:k + CHUNK_FR]
        t0 = time.perf_counter()
        x = np.concatenate([pre, chunk])[None]
        out, olen, cache_ch, cache_t, cache_len = enc.run(None, {
            "audio_signal": x, "length": np.array([x.shape[1]], np.int64), "cache_last_channel": cache_ch,
            "cache_last_time": cache_t, "cache_last_channel_len": cache_len, "lang_id": np.array([LANG], np.int64)})
        pre = chunk[-PRE:]
        for f in range(int(olen[0])):
            e = out[:, f:f + 1]
            for _ in range(MAXSYM):
                tok = int(joint.run(None, {"encoder_output": e, "decoder_output": dout})[0][0, 0, 0].argmax())
                if tok == BLANK: break
                ids.append(tok); h, c = hn, cn
                dout, hn, cn = dec_step(tok, h, c)
        dt = time.perf_counter() - t0; compute += dt; worst = max(worst, dt)
        emit_t += [round((k + CHUNK_FR) * HOP / SR + dt, 2)] * (len(ids) - len(emit_t))
    return ids, emit_t, compute, worst

def norm(w):
    w = unicodedata.normalize("NFKC", w)
    w = re.sub("[ؐ-ًؚ-ٰٟۖ-ۭ]", "", w)
    w = re.sub("[أإآٱ]", "ا", w); w = re.sub("[ىی]", "ي", w); w = w.replace("ک", "ك")
    return re.sub("[^ء-غف-يٮ-ٯٱ-ۓۺ-ۼ]", "", w)

def score(expected, words):
    act = [a for a in (norm(w) for w in words) if a]
    ref = [{norm(t), norm(t.replace("ٰ", "ا"))} for _, t in expected]
    R, A = len(ref), len(act)
    L = [[0] * (A + 1) for _ in range(R + 1)]
    E = [[j if i == 0 else (i if j == 0 else 0) for j in range(A + 1)] for i in range(R + 1)]
    for i in range(1, R + 1):
        for j in range(1, A + 1):
            m = act[j - 1] in ref[i - 1]
            L[i][j] = L[i - 1][j - 1] + 1 if m else max(L[i - 1][j], L[i][j - 1])
            E[i][j] = min(E[i - 1][j] + 1, E[i][j - 1] + 1, E[i - 1][j - 1] + (0 if m else 1))
    n = L[R][A]
    return {"expectedWords": R, "predictedWords": A, "matched": n, "recall": round(n / R, 3),
            "precision": round(n / A, 3) if A else 0, "wer": round(E[R][A] / R, 3)}

pages = {}
for p in range(1, 605):
    for w in json.load(open(f"{REPO}/packages/quran-data/assets/quran-pages-v1/{p}.json", encoding="utf-8"))["words"]:
        if w["charType"] == "word": pages[f"{w['chapterId']}:{w['verseId']}:{w['position']}"] = (w["chapterId"], w["verseId"], w["text"])

PRE_FILL = float(sys.argv[9]) if len(sys.argv) > 9 else 0.0
results = []
for fx in json.load(open(MANIFEST, encoding="utf-8"))["fixtures"]:
    if ONLY and fx["id"] not in ONLY: continue
    keys = fx.get("expectedWordKeys") or [k for k, (ch, v, _) in pages.items() if ch == fx["chapterId"] and v in fx["verseIds"]]
    expected = [(k, pages[k][2]) for k in keys]
    audio, sr = sf.read(f"{WAVROOT}/{fx['path']}", dtype="float32", always_2d=True); audio = audio[:, 0]
    assert sr == SR, sr
    ids, emit_t, compute, worst = run(audio, PRE_FILL)
    text = tokens_to_text(ids); dur = len(audio) / SR
    sc = score(expected, text.split())
    results.append({"id": fx["id"], "durationSeconds": round(dur, 2), "text": text, **sc,
                    "rtf": round(compute / dur, 3), "worstChunkMs": round(worst * 1000)})
    print(f"{fx['id']:28s} R {sc['recall']:.3f} P {sc['precision']:.3f} WER {sc['wer']:.3f}  RTF {compute / dur:.3f}  worst {worst*1000:.0f}ms | {text[:100]}", flush=True)

json.dump({"model": "onnx-community/nemotron-3.5-asr-streaming-0.6b-onnx-int4", "langId": LANG, "chunkMs": 560,
           "threads": THREADS, "preFill": PRE_FILL, "results": results}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
