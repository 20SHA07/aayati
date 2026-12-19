import json, re, sys, time, glob
import numpy as np, soundfile as sf, torch
from transformers import WhisperForConditionalGeneration, WhisperProcessor
snap = glob.glob('C:/Users/shaha/Quran-app-build/packages/voice-pack/build/huggingface/models--tarteel-ai--whisper-base-ar-quran/snapshots/5c3c*')[0]
proc = WhisperProcessor.from_pretrained(snap)
model = WhisperForConditionalGeneration.from_pretrained(snap).eval()
torch.set_num_threads(4); FORCED = proc.get_decoder_prompt_ids(language='arabic', task='transcribe')
def norm(s):
    s = re.sub(r'[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]', '', s)
    s = re.sub('[أإآٱ]', 'ا', s).replace('ى', 'ي').replace('ة', 'ه').replace('ؤ', 'و').replace('ئ', 'ي').replace('ء', '')
    return s
def dist(a, b):
    p = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        r = [i]
        for j in range(1, len(b) + 1): r.append(min(p[j] + 1, r[j-1] + 1, p[j-1] + (a[i-1] != b[j-1])))
        p = r
    return p[-1]
def present(word, heard, tol):
    w = norm(word)
    return any(dist(w, h) <= (tol if len(w) >= 4 else 0) for h in heard)
jobs = json.load(open(sys.argv[1], encoding='utf-8')); limit = int(sys.argv[3]) if len(sys.argv) > 3 else 10**9
rows = []; t0 = time.time()
for clip in jobs[::3]:
    audio, sr = sf.read(clip['wav'], dtype='float32')
    if audio.ndim > 1: audio = audio.mean(1)
    assert sr == 16000
    words = clip['words']
    for i in range(5, len(words), 9):
        if len(rows) >= limit: break
        a = words[max(0, i - 3) - 1]['end'] if i - 3 > 0 else 0.0
        b = words[i]['end'] + 0.3
        seg = audio[int(a * 16000):int(b * 16000)]
        feats = proc(seg, sampling_rate=16000, return_tensors='pt').input_features
        with torch.no_grad():
            ids = model.generate(feats, forced_decoder_ids=FORCED, max_new_tokens=40)
        heard = norm(proc.batch_decode(ids, skip_special_tokens=True)[0]).split()
        w = words[i]
        rows.append({'clip': clip['name'], 'i': i, 'heard': heard, 'true': w['text'], 'swap': w['swap'], 'near': w['near'],
                     'secs': round(b - a, 2)})
    if len(rows) >= limit: break
print('transcribed', len(rows), 'in', round(time.time() - t0), 's')
json.dump(rows, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
for tol in (0, 1):
    kept = [r for r in rows if r['near']]
    ff = sum(1 for r in rows if not present(r['true'], r['heard'], tol))
    sw = sum(1 for r in rows if not present(r['swap'], r['heard'], tol))
    nr = sum(1 for r in kept if not present(r['near'], r['heard'], tol))
    print(f'tol={tol}: false flags on true words {ff}/{len(rows)} ({100*ff/len(rows):.1f}%)  swap caught {sw}/{len(rows)} ({100*sw/len(rows):.1f}%)  near caught {nr}/{len(kept)} ({100*nr/max(1,len(kept)):.1f}%)')
