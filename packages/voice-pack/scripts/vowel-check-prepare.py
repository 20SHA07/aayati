"""Prepares the optional vowel check: downloads its two pinned models and writes the phonetic text of every word.

  python vowel-check-prepare.py --models            # ~49 MB from Hugging Face, hash-checked, gitignored
  python vowel-check-prepare.py --phonetic          # needs: pip install quran-transcript==0.11.0

Output goes to offline-recitation/vowels/. The phonetic text only has to be rebuilt if quran-transcript changes.
"""
import argparse, hashlib, json, re, sys, urllib.request
from pathlib import Path
PACK = Path(__file__).resolve().parent.parent
OUT = PACK / 'offline-recitation' / 'vowels'
REFERENCE = PACK.parent / 'quran-data' / 'assets' / 'quran-reference-v1.json'
HF = 'https://huggingface.co/{}/resolve/main/{}'
MODELS = {
    'letters.onnx': (HF.format('ridloabelian/quran-recitation-align-v2-onnx', 'onnx/quran-recitation-align-v2-int8.onnx'),
                     '3c37ad6d22327fc4cb992b99b14e0c83b2e7107407b54a4368861f6f73c8a97b'),
    'sounds.onnx': (HF.format('Hisnlabs/tajweed-v2', 'onnx/model-int8.onnx'), '79cca1a2fc7ef81e325a3071a5f26cfec69203ef2c63177549065cdc1022c373'),
}

def models():
    (OUT / 'models').mkdir(parents=True, exist_ok=True)
    for name, (url, sha) in MODELS.items():
        path = OUT / 'models' / name
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == sha: print(name, 'already here'); continue
        data = urllib.request.urlopen(url).read()
        if hashlib.sha256(data).hexdigest() != sha: sys.exit(f'{name}: the download does not match the pinned hash')
        path.write_bytes(data); print(name, len(data), 'bytes')

def phonetic():
    """For each word, how it sounds joined to its neighbours, when stopped on, and when started from."""
    from quran_transcript import Aya, MoshafAttributes, quran_phonetizer
    moshaf = MoshafAttributes(rewaya='hafs', madd_monfasel_len=4, madd_mottasel_len=4, madd_mottasel_waqf=4, madd_aared_len=4)
    reference = json.loads(REFERENCE.read_text(encoding='utf8'))
    bare = lambda w: re.sub('[^ء-غف-ي]', '', re.sub('[أإآٱ]', 'ا', w).replace('ى', 'ي')).replace('ا', '').replace('ء', '')
    def slices(words):
        try: q = quran_phonetizer(' '.join(words), moshaf, remove_spaces=True)
        except Exception: return None                                   # the library fails on a few fragments
        at = pos = 0; starts = []
        for w in words:
            live = [m.pos[0] for m in q.mappings[pos:pos + len(w)] if m.pos[1] > m.pos[0]]
            at = max(at, live[0]) if live else at; starts.append(at); pos += len(w) + 1
        starts.append(len(q.phonemes)); return [q.phonemes[starts[i]:starts[i + 1]] for i in range(len(words))]
    theirs = []                                                          # the library's words, matched to ours
    ours = reference['words']; at = 0; unmatched = 0
    for sura in range(1, 115):
        for aya in range(1, Aya(sura, 1).get().num_ayat_in_sura + 1):
            words = Aya(sura, aya).get().uthmani.split(' '); i = 0
            while i < len(words):
                # A word of ours may be two of theirs, or the other way round; leave those unchecked.
                if at < len(ours) and bare(words[i]) == bare(ours[at]): theirs.append(words[i]); at += 1; i += 1; continue
                for a, b in ((1, 2), (2, 1), (1, 3), (3, 1)):
                    if ''.join(map(bare, ours[at:at + a])) == ''.join(map(bare, words[i:i + b])):
                        joined = ' '.join(words[i:i + b]); theirs += [joined if a == 1 else None] + [None] * (a - 1); at += a; i += b; break
                else: theirs.append(words[i]); at += 1; i += 1; unmatched += 1
    if at != len(ours): sys.exit(f'matched {at} of {len(ours)} words')
    table, index, seen, missing = [], [], {}, 0
    for k, word in enumerate(theirs):
        entry = ''
        if word and ' ' not in word:
            before = theirs[k - 1] if k and theirs[k - 1] and ' ' not in theirs[k - 1] else None
            after = theirs[k + 1] if k + 1 < len(theirs) and theirs[k + 1] and ' ' not in theirs[k + 1] else None
            near = [w for w in (before, word, after) if w]; me = 1 if before else 0
            joined = slices(near) if after else None; stop = slices(near[:me + 1]); start = slices(near[me:]) if after else None
            joined = joined[me] if joined else ''; stop = stop[me] if stop else ''; start = start[0] if start else ''
            forms = [joined, stop, start]
            if any(forms): entry = '|'.join(forms)
        missing += not entry
        if entry not in seen: seen[entry] = len(table); table.append(entry)
        index.append(seen[entry])
        if k % 10000 == 0: print(k, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'phonetic.json').write_text(json.dumps({'source': 'quran-transcript 0.11.0', 'forms': ['joined', 'stopped', 'started'], 'words': len(index), 'table': table, 'index': index}, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
    print(len(index), 'words,', len(table), 'distinct,', missing, 'without phonetic text,', unmatched, 'spelled differently')

if __name__ == '__main__':
    p = argparse.ArgumentParser(); p.add_argument('--models', action='store_true'); p.add_argument('--phonetic', action='store_true'); a = p.parse_args()
    if not (a.models or a.phonetic): p.error('choose --models and/or --phonetic')
    if a.models: models()
    if a.phonetic: phonetic()
