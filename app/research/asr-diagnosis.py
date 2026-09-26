"""Isolated read-only model/feature probe. Never edits shipped runtime files."""
from pathlib import Path
import json
import numpy as np
import onnxruntime as ort
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1] / 'public' / 'offline-recitation'
options = ort.SessionOptions()
options.intra_op_num_threads = 2
sessions = {name: ort.InferenceSession(str(ROOT / 'models' / (name + '.onnx')), options) for name in ('encoder', 'decoder', 'joiner')}
vocabulary = [line.rsplit(' ', 1)[0] for line in (ROOT/'models'/'tokens.txt').read_text(encoding='utf8').splitlines()]

def hz_to_mel(frequencies):
    frequencies = np.asarray(frequencies, dtype=float)
    mel = frequencies / (200 / 3)
    log = frequencies >= 1000
    mel[log] = 15 + np.log(frequencies[log] / 1000) / (np.log(6.4)/27)
    return mel

def mel_to_hz(mels):
    mels = np.asarray(mels, dtype=float)
    hz = (200/3) * mels
    log = mels >= 15
    hz[log] = 1000 * np.exp((np.log(6.4)/27) * (mels[log] - 15))
    return hz

def features(audio, preemphasis=.97, normalization=True, mel_normalization=True):
    audio = np.concatenate((audio[:1], audio[1:] - preemphasis * audio[:-1]))
    window = np.pad(np.hanning(400), (56, 56))
    audio = np.pad(audio, (256, 256), mode='reflect')
    frames = np.lib.stride_tricks.sliding_window_view(audio, 512)[::160]
    spectrum = np.abs(np.fft.rfft(frames * window, axis=1))**2
    edges = mel_to_hz(np.linspace(hz_to_mel(np.array([0]))[0], hz_to_mel(np.array([8000]))[0], 82))
    fftfreqs = np.linspace(0, 8000, 257)
    differences = np.diff(edges)
    ramps = edges[:, None] - fftfreqs[None, :]
    bank = np.maximum(0, np.minimum(-ramps[:-2]/differences[:-1,None], ramps[2:]/differences[1:,None]))
    if mel_normalization: bank *= (2 / (edges[2:] - edges[:-2]))[:, None]
    output = np.log(bank @ spectrum.T + 2**-24)
    if normalization: output = (output-output.mean(axis=1, keepdims=True))/(output.std(axis=1, ddof=1, keepdims=True)+1e-5)
    return output.astype(np.float32)

def decode(signal):
    zeros = np.zeros((1,1,640), dtype=np.float32)
    def decoder(token, state):
        return sessions['decoder'].run(None, dict(zip([x.name for x in sessions['decoder'].get_inputs()], [np.array([[token]],dtype=np.int32),np.array([1],dtype=np.int32),*state])))
    dec = decoder(1024, (zeros,zeros))
    state = dec[2:]
    tokens = []
    score_gaps = []
    for t in range(signal.shape[2]):
        for emission in range(10):
            scores = sessions['joiner'].run(None, {'encoder_outputs':signal[:,:,t:t+1], 'decoder_outputs':dec[0]})[0].ravel()
            token = int(np.argmax(scores))
            if emission == 0: score_gaps.append(float(scores[1024] - scores[:1024].max()))
            if token == 1024: break
            tokens.append(token)
            dec = decoder(token, state)
            state = dec[2:]
    return dict(tokens=tokens, text=''.join(vocabulary[t] for t in tokens).replace('▁',' '), blankGap=[float(np.min(score_gaps)),float(np.mean(score_gaps)),float(np.max(score_gaps))])

if __name__ == '__main__':
    audio, sample_rate = sf.read(ROOT/'sample.wav', dtype='float32')
    audio = np.concatenate((audio, np.zeros(32000,dtype=np.float32)))
    results=[]
    for preemphasis, normalization, mel_normalization in [(.97,True,True),(0,True,True),(.97,False,True),(.97,True,False)]:
        x = features(audio,preemphasis,normalization,mel_normalization)[:,:1609]
        encoder = sessions['encoder'].run(None, {'audio_signal':x[None,:,:], 'length':np.array([x.shape[1]],dtype=np.int64), 'cache_last_channel':np.zeros((1,17,70,512),dtype=np.float32), 'cache_last_time':np.zeros((1,17,512,4),dtype=np.float32), 'cache_last_channel_len':np.array([0],dtype=np.int64)})
        result=dict(preemphasis=preemphasis,normalization=normalization,mel_normalization=mel_normalization, featureRange=[float(x.min()),float(x.max())], encoderRange=[float(encoder[0].min()),float(encoder[0].max())], encoderShape=list(encoder[0].shape), **decode(encoder[0]))
        results.append(result)
        print(json.dumps(result,ensure_ascii=True), flush=True)
    (Path(__file__).parent/'asr-diagnosis.json').write_text(json.dumps(results, ensure_ascii=False,indent=2),encoding='utf8')
