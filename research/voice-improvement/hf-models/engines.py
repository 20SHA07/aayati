"""Loads each candidate (and the app's own encoder) and returns log-probabilities for a 16 kHz clip."""
import json, os, re, sys, wave
import numpy as np, onnxruntime as ort
ROOT = os.environ.get('HIFZ_ROOT', 'C:/Users/shaha/Quran-app-build')
D = ROOT + '/packages/voice-pack/build/hf-candidates'
sys.path.insert(0, D + '/deps')
def read(path):
    with wave.open(path) as f: return np.frombuffer(f.readframes(f.getnframes()), '<i2').astype(np.float32) / 32768
def session(p, threads=2):
    o = ort.SessionOptions(); o.intra_op_num_threads = threads; o.log_severity_level = 3
    return ort.InferenceSession(p, o, providers=['CPUExecutionProvider'])
def lsm(x): x = x.astype(np.float64); m = x.max(-1, keepdims=True); return x - m - np.log(np.exp(x - m).sum(-1, keepdims=True))
def slaney(n_fft):
    h2m = lambda f: np.where(f < 1000, 3 * f / 200, 15 + np.log(np.maximum(f, 1e-9) / 1000) * 27 / np.log(6.4))
    m2h = lambda m: np.where(m < 15, 200 * m / 3, 1000 * np.exp(np.log(6.4) / 27 * (m - 15)))
    e = m2h(np.linspace(0, float(h2m(np.array(8000.))), 82)); x = np.linspace(0, 8000, n_fft // 2 + 1)
    s = e[None] - x[:, None]
    return (np.maximum(0, np.minimum(-s[:, :-2] / (e[1:-1] - e[:-2]), s[:, 2:] / (e[2:] - e[1:-1]))) * (2 / (e[2:] - e[:-2]))).T
FB400, FB512 = slaney(400), slaney(512)
def stft_power(x, n_fft, win, mode):
    p = np.pad(x, (n_fft // 2, n_fft // 2), mode=mode); n = 1 + (len(p) - n_fft) // 160
    f = np.lib.stride_tricks.sliding_window_view(p, n_fft)[::160][:n]
    return (np.abs(np.fft.rfft(f * win, axis=1)) ** 2).T
def whisper_mel(x):
    pw = stft_power(x, 400, np.hanning(401)[:-1], 'reflect')[:, :-1]
    l = np.log10(np.maximum(FB400 @ pw, 1e-10)); return ((np.maximum(l, l.max() - 8) + 4) / 4).astype(np.float32)
W512 = np.pad(np.hanning(400), (56, 56))
def nemo_mel(x, normalise):
    x = np.concatenate([x[:1], x[1:] - 0.97 * x[:-1]])
    l = np.log(FB512 @ stft_power(x, 512, W512, 'constant') + 2 ** -24)
    if normalise: l = (l - l.mean(1, keepdims=True)) / (l.std(1, ddof=1, keepdims=True) + 1e-5)
    return l.astype(np.float32)
def in_chunks(run, m):
    """These Whisper-based models stop at 30 s: run longer clips in overlapping pieces and join them mid-overlap."""
    if m.shape[1] <= 3000: return run(m)
    out, at, T = [], 0, m.shape[1] // 2 * 2
    while True:
        end = min(T, at + 2800); lp = run(m[:, at:end]); last = end == T
        out.append(lp[(100 if at else 0): (None if last else len(lp) - 100)])
        if last: return np.concatenate(out)
        at = end - 400
class Align:
    def __init__(s):
        s.s = session(D + '/align/quran-recitation-align-v2-int8.onnx'); c = json.load(open(D + '/align/config.json', encoding='utf8')); s.vocab = c['vocab_harakat']; s.blank = 0
    def __call__(s, x):
        return in_chunks(lambda m: lsm(s.s.run(None, {'log_mel': m[None], 'mel_mask': np.ones((1, m.shape[1]), np.int64)})[1][0]), whisper_mel(x))
class V6:
    def __init__(s):
        s.s = session(D + '/v6/v6_encoder_int8.onnx'); s.d = session(D + '/v6/v6_decoder_joint_fp32.onnx', 1)
        c = json.load(open(D + '/v6/v6_config.json', encoding='utf8')); s.vocab = c['vocab']; s.blank = c['blank_id']
    def __call__(s, x, text=False):
        x = np.pad(x, 3200); m = nemo_mel(x, False)[None]
        e, n, c, cn = s.s.run(None, {'mel': m, 'mel_lens': np.array([m.shape[2]], np.int64)}); lp = lsm(c[0][: int(cn[0])])
        if not text: return lp
        p2 = p1 = np.array([s.blank], np.int64); out = []
        for t in range(int(n[0])):
            for _ in range(3):
                k = int(s.d.run(None, {'enc_frame': e[:, t].astype(np.float32), 'prev2': p2, 'prev1': p1})[0][0].argmax())
                if k == s.blank: break
                out.append(k); p2, p1 = p1, np.array([k], np.int64)
        return lp, ''.join(s.vocab[i] for i in out)
class Hisn:
    def __init__(s):
        s.s = session(D + '/hisn/model-int8.onnx'); c = json.load(open(D + '/hisn/config.json', encoding='utf8')); s.vocab = ['<b>'] + c['phonemes']; s.blank = 0
    def __call__(s, x):
        m = whisper_mel(np.pad(x, 6400)); m = m[:, : m.shape[1] // 2 * 2]; return in_chunks(lambda q: s.s.run(None, {'mel': q[None], 'riwaya': np.zeros(1, np.int64)})[0][0].astype(np.float64), m)
class Ours:
    """The app's shipped encoder with the follow engine's CTC head."""
    def __init__(s):
        p = ROOT + '/apps/web/public/offline-recitation'; s.s = session(p + '/models/encoder.onnx')
        s.vocab = [l.rsplit(None, 1)[0] if len(l.split()) > 1 else ' ' for l in open(p + '/models/tokens.txt', encoding='utf8').read().splitlines()]
        h = np.fromfile(p + '/follow/ctc-head.bin', np.float32); V = len(s.vocab)
        if (len(h) - V) % V: V += 1
        s.w, s.b, s.blank = h[:-V].reshape(V, -1), h[-V:], V - 1
    def __call__(s, x):
        m = nemo_mel(x, True)[None]; names = [i.name for i in s.s.get_inputs()]
        e = s.s.run(None, {names[0]: m, names[1]: np.array([m.shape[2]], np.int64)})[0][0]; return lsm(e.T @ s.w.T + s.b)
def greedy(lp, vocab, blank):
    out, prev = [], -1
    for i in lp.argmax(-1):
        if i != prev and i != blank: out.append(vocab[i])
        prev = i
    return ''.join(out)
