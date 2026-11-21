"""Cache-aware streaming run of onnx-community/nemotron-3.5-asr-streaming-0.6b-onnx-int4
over the voice-improvement fixtures.

Simulates live input: audio is consumed in 560 ms chunks (the graph's fixed size) and
each chunk's encoder frames are greedily RNNT-decoded immediately. Each chunk records a
result event at its *virtual* availability time: max(previous finish, chunk end in audio
time) + compute, i.e. a backlog builds if decoding is slower than real time.

--bias N emulates the reader's expected-word feed: the next N canonical words past a
cursor (advanced as completed output words match the window) get a log-prob bonus
--bias-score on every non-blank token whose diacritic-stripped letters keep the current
word a prefix of some window word. Matching is on normalized letters because the model
writes imla'i diacritics while the canonical text is Uthmani.

Scoring mirrors apps/web/scripts/benchmark-recitation-worker.cjs normalize()/score().

usage: python nemotron-stream.py --model DIR --repo DIR --manifest FILE --wavs DIR --output FILE
                                 [--lang ar|auto] [--threads 4] [--only id,id] [--bias 40 --bias-score 1.2]
"""
import argparse, json, time, re, unicodedata
import numpy as np, soundfile as sf, librosa, onnxruntime as ort

ap = argparse.ArgumentParser()
for a in ("model", "repo", "manifest", "wavs", "output"): ap.add_argument(f"--{a}", required=True)
ap.add_argument("--lang", default="ar"); ap.add_argument("--threads", type=int, default=4)
ap.add_argument("--only", default=""); ap.add_argument("--bias", type=int, default=0)
ap.add_argument("--bias-score", type=float, default=1.2); ap.add_argument("--topk", type=int, default=8)
args = ap.parse_args()

LANG = {"ar": 7, "auto": 101}[args.lang]
cfg = json.load(open(f"{args.model}/genai_config.json"))["model"]
SR, HOP, NFFT, WIN, NMEL = 16000, 160, 512, 400, 128
CHUNK_FR, PRE = cfg["chunk_samples"] // HOP, cfg["pre_encode_cache_size"]  # 56, 9
BLANK, MAXSYM = cfg["blank_id"], cfg["max_symbols_per_step"]
LOGZERO = float(np.log(2 ** -24))
vocab = [l.rstrip("\n") for l in open(f"{args.model}/vocab.txt", encoding="utf-8")]

so = ort.SessionOptions(); so.intra_op_num_threads = args.threads
mk = lambda n: ort.InferenceSession(f"{args.model}/{n}.onnx", so, providers=["CPUExecutionProvider"])
enc, dec, joint = mk("encoder"), mk("decoder"), mk("joint")

MEL = librosa.filters.mel(sr=SR, n_fft=NFFT, n_mels=NMEL, fmin=0, fmax=8000, norm="slaney", htk=False).astype(np.float32)
WINDOW = np.pad(np.hanning(WIN), (NFFT - WIN) // 2).astype(np.float32)  # torch.hann_window(periodic=False), centred

def norm(w):
    w = unicodedata.normalize("NFKC", w)
    w = re.sub("[ؐ-ًؚ-ٰٟۖ-ۭ]", "", w)
    w = re.sub("[أإآٱ]", "ا", w); w = re.sub("[ىی]", "ي", w); w = w.replace("ک", "ك")
    return re.sub("[^ء-غف-يٮ-ٯٱ-ۓۺ-ۼ]", "", w)

def forms(t): return {norm(t), norm(t.replace("ٰ", "ا"))} - {""}

SPECIAL = [v.startswith("<") and v.endswith(">") for v in vocab]
TOK_NEW = [v.startswith("▁") for v in vocab]
TOK_NORM = [norm(v) for v in vocab]

def logmel(x):
    x = np.concatenate([x[:1], x[1:] - 0.97 * x[:-1]]).astype(np.float32)
    x = np.pad(x, NFFT // 2)
    n = 1 + (len(x) - NFFT) // HOP
    frames = np.lib.stride_tricks.as_strided(x, (n, NFFT), (x.strides[0] * HOP, x.strides[0])) * WINDOW
    return np.log((np.abs(np.fft.rfft(frames, axis=1)) ** 2) @ MEL.T + 2 ** -24).astype(np.float32)

def dec_step(tok, h, c):
    o, h2, c2 = dec.run(None, {"targets": np.array([[tok]], np.int64), "h_in": h, "c_in": c})
    return o.transpose(0, 2, 1), h2, c2

def tokens_to_text(ids):
    return "".join(vocab[i] for i in ids if not SPECIAL[i]).replace("▁", " ").strip()

class Bias:
    """Expected-word window + cursor, emulating the reader's per-stream hotword feed."""
    def __init__(self, canon, start, n):
        self.canon, self.n, self.cursor = canon, n, start - 1
        self.refresh()
    def refresh(self):
        words = self.canon[self.cursor + 1:self.cursor + 1 + self.n]
        self.window = [forms(t) for _, t in words]
        self.prefixes = set()
        for fs in self.window:
            for f in fs: self.prefixes.update(f[:i] for i in range(1, len(f) + 1))
    def advance(self, completed):
        moved = False
        for w in completed:
            nw = norm(w)
            for j, fs in enumerate(self.window):
                if nw in fs: self.cursor += j + 1; self.refresh(); moved = True; break
        return moved

def run(audio, bias):
    feats = logmel(audio)
    pad = (-len(feats)) % CHUNK_FR
    feats = np.concatenate([feats, np.full((pad + CHUNK_FR, NMEL), LOGZERO, np.float32)])  # flush look-ahead
    cache_ch = np.zeros((1, 24, 56, 1024), np.float32); cache_t = np.zeros((1, 24, 1024, 8), np.float32)
    cache_len = np.zeros((1,), np.int64); pre = np.zeros((PRE, NMEL), np.float32)
    h = np.zeros((2, 1, 640), np.float32); c = np.zeros((2, 1, 640), np.float32)
    dout, hn, cn = dec_step(BLANK, h, c)
    ids, events, partial, done_words = [], [], "", 0
    compute = worst = finish = 0.0; boosted = 0
    for k in range(0, len(feats), CHUNK_FR):
        chunk = feats[k:k + CHUNK_FR]; t0 = time.perf_counter()
        x = np.concatenate([pre, chunk])[None]
        out, olen, cache_ch, cache_t, cache_len = enc.run(None, {
            "audio_signal": x, "length": np.array([x.shape[1]], np.int64), "cache_last_channel": cache_ch,
            "cache_last_time": cache_t, "cache_last_channel_len": cache_len, "lang_id": np.array([LANG], np.int64)})
        pre = chunk[-PRE:]
        for f in range(int(olen[0])):
            e = out[:, f:f + 1]
            for _ in range(MAXSYM):
                lg = joint.run(None, {"encoder_output": e, "decoder_output": dout})[0][0, 0, 0]
                if bias:
                    lp = lg - (lg.max() + np.log(np.exp(lg - lg.max()).sum()))
                    best, best_s = BLANK, lp[BLANK]
                    for i in np.argpartition(-lp, args.topk)[:args.topk]:
                        i = int(i)
                        if i == BLANK: continue
                        s = lp[i]
                        if TOK_NORM[i]:
                            cand = TOK_NORM[i] if TOK_NEW[i] else partial + TOK_NORM[i]
                            if cand in bias.prefixes: s += args.bias_score
                        if s > best_s: best, best_s = i, s
                    tok = best
                    if tok != BLANK and tok != int(lp.argmax()): boosted += 1
                else:
                    tok = int(lg.argmax())
                if tok == BLANK: break
                ids.append(tok); h, c = hn, cn
                partial = TOK_NORM[tok] if TOK_NEW[tok] else partial + TOK_NORM[tok]
                dout, hn, cn = dec_step(tok, h, c)
        text = tokens_to_text(ids)
        if bias:
            words = text.split()
            if len(words) - 1 > done_words: bias.advance(words[done_words:-1]); done_words = len(words) - 1
        dt = time.perf_counter() - t0; compute += dt; worst = max(worst, dt)
        finish = max(finish, (k + CHUNK_FR) * HOP / SR) + dt
        if not events or events[-1]["text"] != text:
            events.append({"t": round(finish, 3), "a": round((k + CHUNK_FR) * HOP / SR, 3), "text": text})
    return tokens_to_text(ids), events, compute, worst, boosted

def score(expected, words):
    act = [a for a in (norm(w) for w in words) if a]
    ref = [forms(t) for _, t in expected]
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

canon = []
for p in range(1, 605):
    for w in json.load(open(f"{args.repo}/packages/quran-data/assets/quran-pages-v1/{p}.json", encoding="utf-8"))["words"]:
        if w["charType"] == "word": canon.append((f"{w['chapterId']}:{w['verseId']}:{w['position']}", w["text"], w["chapterId"], w["verseId"]))
ordinal = {k: i for i, (k, *_ ) in enumerate(canon)}
text_of = {k: t for k, t, *_ in canon}
canon2 = [(k, t) for k, t, *_ in canon]

only = set(filter(None, args.only.split(",")))
results = []
for fx in json.load(open(args.manifest, encoding="utf-8"))["fixtures"]:
    if only and fx["id"] not in only: continue
    keys = fx.get("expectedWordKeys") or [k for k, _, ch, v in canon if ch == fx["chapterId"] and v in fx["verseIds"]]
    expected = [(k, text_of[k]) for k in keys]
    audio, sr = sf.read(f"{args.wavs}/{fx['path']}", dtype="float32", always_2d=True); audio = audio[:, 0]
    assert sr == SR, sr
    bias = Bias(canon2, ordinal[keys[0]], args.bias) if args.bias else None
    text, events, compute, worst, boosted = run(audio, bias)
    dur = len(audio) / SR; sc = score(expected, text.split())
    results.append({"id": fx["id"], "durationSeconds": round(dur, 2), "text": text, **sc, "rtf": round(compute / dur, 3),
                    "worstChunkMs": round(worst * 1000), "boostedTokens": boosted, "events": events})
    print(f"{fx['id']:28s} R {sc['recall']:.3f} P {sc['precision']:.3f} WER {sc['wer']:.3f}  RTF {compute / dur:.3f}  worst {worst*1000:.0f}ms  boosted {boosted} | {text[:90]}", flush=True)

json.dump({"model": "onnx-community/nemotron-3.5-asr-streaming-0.6b-onnx-int4", "langId": LANG, "chunkMs": 560,
           "threads": args.threads, "bias": {"window": args.bias, "score": args.bias_score, "topk": args.topk} if args.bias else None,
           "results": results}, open(args.output, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
