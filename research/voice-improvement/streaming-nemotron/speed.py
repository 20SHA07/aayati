"""Where Nemotron's streaming time goes, and how it scales with threads.

Streams one wav in 560 ms chunks (no bias) and times, per chunk, the encoder call and
the greedy RNNT decode loop (joint + prediction network) separately. Repeats for each
thread count. RTF = compute / audio; a chunk "keeps up" if its compute < 560 ms.

usage: python speed.py --model DIR --wav FILE [--seconds 60] [--threads 1,2,4,8] --output FILE
"""
import argparse, json, time, statistics as st
import numpy as np, soundfile as sf, librosa, onnxruntime as ort

ap = argparse.ArgumentParser()
ap.add_argument("--model", required=True); ap.add_argument("--wav", required=True)
ap.add_argument("--seconds", type=float, default=60); ap.add_argument("--threads", default="1,2,4,8")
ap.add_argument("--output", required=True)
args = ap.parse_args()

cfg = json.load(open(f"{args.model}/genai_config.json"))["model"]
SR, HOP, NFFT, WIN, NMEL, CH, PRE, BLANK = 16000, 160, 512, 400, 128, 56, 9, cfg["blank_id"]
MEL = librosa.filters.mel(sr=SR, n_fft=NFFT, n_mels=NMEL, fmin=0, fmax=8000, norm="slaney").astype(np.float32)
WINDOW = np.pad(np.hanning(WIN), (NFFT - WIN) // 2).astype(np.float32)

def logmel(x):
    x = np.concatenate([x[:1], x[1:] - 0.97 * x[:-1]]).astype(np.float32); x = np.pad(x, NFFT // 2)
    n = 1 + (len(x) - NFFT) // HOP
    fr = np.lib.stride_tricks.as_strided(x, (n, NFFT), (x.strides[0] * HOP, x.strides[0])) * WINDOW
    return np.log((np.abs(np.fft.rfft(fr, axis=1)) ** 2) @ MEL.T + 2 ** -24).astype(np.float32)

audio, sr = sf.read(args.wav, dtype="float32", always_2d=True); audio = audio[: int(args.seconds * SR), 0]
t0 = time.perf_counter(); feats = logmel(audio); feat_s = time.perf_counter() - t0
feats = feats[: len(feats) // CH * CH]
dur = len(feats) * HOP / SR

def load(threads):
    so = ort.SessionOptions(); so.intra_op_num_threads = threads; so.inter_op_num_threads = 1
    return [ort.InferenceSession(f"{args.model}/{n}.onnx", so, providers=["CPUExecutionProvider"]) for n in ("encoder", "decoder", "joint")]

def stream(enc, dec, joint):
    cc = np.zeros((1, 24, 56, 1024), np.float32); ct = np.zeros((1, 24, 1024, 8), np.float32); cl = np.zeros((1,), np.int64)
    pre = np.zeros((PRE, NMEL), np.float32); h = c = np.zeros((2, 1, 640), np.float32)
    run_dec = lambda t, h, c: (lambda o: (o[0].transpose(0, 2, 1), o[1], o[2]))(dec.run(None, {"targets": np.array([[t]], np.int64), "h_in": h, "c_in": c}))
    dout, hn, cn = run_dec(BLANK, h, c)
    enc_ms, dec_ms, toks = [], [], 0
    for k in range(0, len(feats), CH):
        chunk = feats[k:k + CH]; x = np.concatenate([pre, chunk])[None]; pre = chunk[-PRE:]
        a = time.perf_counter()
        out, olen, cc, ct, cl = enc.run(None, {"audio_signal": x, "length": np.array([x.shape[1]], np.int64), "cache_last_channel": cc,
                                               "cache_last_time": ct, "cache_last_channel_len": cl, "lang_id": np.array([7], np.int64)})
        b = time.perf_counter()
        for f in range(int(olen[0])):
            for _ in range(10):
                tok = int(joint.run(None, {"encoder_output": out[:, f:f + 1], "decoder_output": dout})[0][0, 0, 0].argmax())
                if tok == BLANK: break
                toks += 1; h, c = hn, cn; dout, hn, cn = run_dec(tok, h, c)
        enc_ms.append((b - a) * 1000); dec_ms.append((time.perf_counter() - b) * 1000)
    return enc_ms, dec_ms, toks

report = {"wav": args.wav, "audioSeconds": round(dur, 2), "featureSeconds": round(feat_s, 3), "runs": []}
for th in [int(t) for t in args.threads.split(",")]:
    sessions = load(th); stream(*sessions)  # warm-up pass
    enc_ms, dec_ms, toks = stream(*sessions)
    tot = [e + d for e, d in zip(enc_ms, dec_ms)]
    r = {"threads": th, "chunks": len(tot), "tokens": toks,
         "encoderMsMedian": round(st.median(enc_ms), 1), "decodeMsMedian": round(st.median(dec_ms), 1),
         "chunkMsMedian": round(st.median(tot), 1), "chunkMsP90": round(sorted(tot)[int(.9 * (len(tot) - 1))], 1),
         "chunkMsMax": round(max(tot), 1), "rtf": round(sum(tot) / 1000 / dur, 3),
         "chunksOver560ms": sum(t > 560 for t in tot)}
    report["runs"].append(r); print(json.dumps(r), flush=True)
json.dump(report, open(args.output, "w"), indent=1)
