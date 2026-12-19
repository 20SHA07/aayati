"""Vowel check by comparison: for every word, does the audio fit some one-vowel change better than the Quran text?
Writes <clips>/scores-<engine>.json. Usage: python score.py <align|v6|hisn|ours>"""
import itertools, time
from engines import *
import torch
A, I, U, SH, SK = '\u064e', '\u0650', '\u064f', '\u0651', '\u0652'
TAN = '\u064b\u064d\u064c'
def plain(w):  # Uthmani marks -> ordinary spelling, dagger alif kept as \u0670
    w = w.replace('\u0656', TAN[1]).replace('\u0657', TAN[0]).replace('\u065e', TAN[2]).replace('\u06e1', SK).replace('ٱ', 'ا').replace('ىٰ', 'ى').replace('وٰ', 'ا')
    w = w.replace('ءَا', 'آ').replace('\u0654ا', 'ا').replace('\u06e5', '').replace('\u06e6', '')
    w = re.sub('[^ء-ْ\u0670]', '', w)
    w = re.sub('(?<=^.)' + SH, '', w)                                   # assimilation from the previous word
    return re.sub('([' + A + I + U + TAN + '])' + SH, SH + r'\1', w)    # shadda before the vowel
def spellings(w, align):
    p = plain(w); out = set()
    for dag, drop, tail in itertools.product(('', 'ا'), (0, 1), ('', 'و', 'ي') if w[-1] in '\u06e5\u06e6' or p.endswith(('هُ', 'هِ')) else ('',)):
        s = p.replace('\u0670', dag)
        if drop: s = re.sub('[' + A + I + U + TAN + ']$', '', s)       # stopping on a word drops its last vowel
        s += tail
        if align: s = s.replace('آ', 'ءَا').translate(str.maketrans({'أ': 'ا', 'إ': 'ا', 'ؤ': 'و', 'ئ': 'ي', 'ى': 'ا' if not tail else 'ي'}))
        out.add(s)
    return sorted(out)
def changes(s):  # every audible one-vowel change of a spelling
    for i, ch in enumerate(s):
        group = A + I + U if ch in A + I + U else TAN if ch in TAN else ''
        if not group: continue
        rest = s[i + 1:].lstrip(SH)
        if rest and rest[0] in 'اويى\u06e5\u06e6ۥۦ' and (len(rest) == 1 or rest[1] not in A + I + U + TAN + SH + SK or rest[0] in 'ۥۦ'): continue  # long vowel
        for g in group:
            if g != ch: yield s[:i] + g + s[i + 1:]
def units(text, vocab):  # longest-match tokenising into the model's units
    out, i, size = [], 0, max(map(len, vocab))
    while i < len(text):
        for n in range(min(size, len(text) - i), 0, -1):
            if text[i:i + n] in vocab: out.append(vocab[text[i:i + n]]); i += n; break
        else: i += 1
    return out
class Scorer:
    def __init__(s, name):
        s.name, s.m = name, dict(align=Align, v6=V6, hisn=Hisn, ours=Ours)[name]()
        s.vocab = {t: i for i, t in enumerate(s.m.vocab)}
        if name == 'v6':
            for t, i in list(s.vocab.items()):
                if SH in t: s.vocab.setdefault(re.sub('([' + A + I + U + TAN + '])' + SH, SH + r'\1', t), i)
        if name == 'ours': s.toks = {t.replace('▁', ' '): i for t, i in s.vocab.items() if t not in ('<unk>', '<blk>', '<blank>')}
    def logp(s, lp, texts):
        if s.name == 'ours': return lattice(lp, texts, s.toks, s.m.blank)
        ids = [units(t, s.vocab) for t in texts]; n = len(ids); T = lp.shape[0]
        if s.name == 'v6' and s.m.blank: pass
        l = torch.tensor([len(i) for i in ids]); t = torch.zeros(n, int(l.max()), dtype=torch.long)
        for k, i in enumerate(ids): t[k, :len(i)] = torch.tensor(i)
        x = torch.from_numpy(lp).unsqueeze(1).expand(T, n, lp.shape[1])
        return -torch.nn.functional.ctc_loss(x, t, torch.full((n,), T), l, blank=s.m.blank, reduction='none').numpy()
    def words(s, case):
        if s.name != 'hisn': return [spellings(w, s.name == 'align') for w in case['words']]
        from quran_transcript import quran_phonetizer, MoshafAttributes, Aya
        m = MoshafAttributes(rewaya='hafs', madd_monfasel_len=4, madd_mottasel_len=4, madd_mottasel_waqf=4, madd_aared_len=4)
        sura, aya, w0 = map(int, case['start'].split(':')); text = []
        bare = lambda w: re.sub('[^ء-غف-ي]', '', re.sub('[أإآٱ]', 'ا', w).replace('ى', 'ي')).replace('ا', '').replace('ء', '')
        for d in (0, -1, 1, -2, 2):                                      # its word numbering differs in a few ayahs
            text, v = [], aya
            try:
                t = Aya(sura, v).get().uthmani.split(' '); text = t[max(0, w0 - 1 + d):]
                while len(text) < 8: v += 1; text += Aya(sura, v).get().uthmani.split(' ')
            except Exception: continue
            if sum(bare(x) == bare(y) for x, y in zip(text, case['words'])) >= 7: break
        else: return None
        out, seg = [], []
        for k, w in enumerate(text[:8]):                                 # each breath has its own stop at the end
            seg.append(w)
            if case['paused'][k] or k == 7:
                extra = [] if case['paused'][k] else ['قَالَ']
                q = quran_phonetizer(' '.join(seg + extra), m, remove_spaces=True); at = pos = 0; starts = []
                for w in seg + extra:                                    # where each word begins in the sound string
                    live = [x.pos[0] for x in q.mappings[pos:pos + len(w)] if x.pos[1] > x.pos[0]]
                    at = max(at, live[0]) if live else at; starts.append(at); pos += len(w) + 1
                starts.append(len(q.phonemes)); out += [q.phonemes[starts[i]:starts[i + 1]] for i in range(len(seg))]; seg = []
        if not all(out): return None
        return [[w, re.sub('[' + A + I + U + ']$', '', w)] for w in out]
    def score(s, lp, opts):
        sep = '' if s.name == 'hisn' else ' '; join = lambda ws: (' ' if s.name == 'ours' else '') + sep.join(ws)
        cur = [o[0] for o in opts]
        for _ in range(2):                                             # settle on the spelling this model uses
            tries = [(k, o) for k, os_ in enumerate(opts) for o in os_ if len(os_) > 1]
            if not tries: break
            r = s.logp(lp, [join(cur[:k] + [o] + cur[k + 1:]) for k, o in tries])
            for k in range(len(opts)):
                b = [(v, o) for v, (kk, o) in zip(r, tries) if kk == k]
                if b: cur[k] = max(b)[1]
        # If the "stopped here" spelling won, still try changes to the last vowel it dropped.
        full = [[w] + [o for o in os_ if o[:-1] == w and o[-1] in A + I + U + TAN] for w, os_ in zip(cur, opts)]
        alts = [(k, c) for k, ws in enumerate(full) for c in dict.fromkeys(c for w in ws for c in changes(w))]
        r = s.logp(lp, [join(cur)] + [join(cur[:k] + [c] + cur[k + 1:]) for k, c in alts])
        out = [[-99.0, ''] for _ in cur]
        for (k, c), v in zip(alts, r[1:]):
            if v - r[0] > out[k][0]: out[k] = [float(v - r[0]), c]
        return out, float(r[0] / len(lp)), s.misfit(lp, cur, sep)
    def misfit(s, lp, cur, sep):
        """Per word: how much better unconstrained decoding explains the word's own stretch of audio."""
        if s.name == 'ours': return None
        ids, owner = [], []
        for k, w in enumerate(cur):
            u = units(w, s.vocab); ids += u; owner += [k] * len(u)
            if sep and k < 7: ids.append(s.vocab[' ']); owner.append(-1)
        b = s.m.blank; ext = [b]; own = [-1]
        for i, (t, o) in enumerate(zip(ids, owner)): ext += [t, b]; own += [o, o if i + 1 < len(ids) and owner[i + 1] == o else -1]
        ext = np.array(ext); n = len(ext); dp = np.full(n, -1e9); dp[:2] = lp[0, ext[:2]]; bp = np.zeros((len(lp), n), int)
        skip = np.array([i >= 2 and ext[i] != b and ext[i] != ext[i - 2] for i in range(n)])
        for t in range(1, len(lp)):
            c = np.stack([dp, np.r_[-1e9, dp[:-1]], np.where(skip, np.r_[-1e9, -1e9, dp[:-2]], -1e9)]); bp[t] = c.argmax(0); dp = c.max(0) + lp[t, ext]
        q = n - 1 if dp[-1] > dp[-2] else n - 2; gap = np.zeros(8); best = lp.max(1)
        for t in range(len(lp) - 1, -1, -1):
            if own[q] >= 0: gap[own[q]] += best[t] - lp[t, ext[q]]
            q -= bp[t, q]
        return [round(float(g), 2) for g in gap]
def lattice(lp, texts, toks, blank):
    """CTC likelihood of a text summed over every way of cutting it into the model's word pieces."""
    size = max(map(len, toks)); res = []
    for text in texts:
        arcs = [(i, i + n, toks[text[i:i + n]]) for i in range(len(text)) for n in range(1, min(size, len(text) - i) + 1) if text[i:i + n] in toks]
        a, e, k = map(np.array, zip(*arcs)); P = len(text) + 1; N = len(arcs)
        pre = [[j for j in range(N) if e[j] == a[i] and k[j] != k[i]] for i in range(N)]; w = max(1, max(map(len, pre)))
        pi = np.full((N, w), N); [pi.__setitem__((i, slice(0, len(p))), p) for i, p in enumerate(pre)]
        en = [[j for j in range(N) if e[j] == q] for q in range(P)]; w = max(map(len, en)); ei = np.full((P, w), N); [ei.__setitem__((q, slice(0, len(p))), p) for q, p in enumerate(en)]
        nb = np.full(N + 1, -1e9); bl = np.full(P, -1e9); bl[0] = 0
        for row in lp:
            n2 = np.full(N + 1, -1e9)
            n2[:N] = np.logaddexp(np.logaddexp(nb[:N], bl[a]), np.logaddexp.reduce(nb[pi], 1)) + row[k]
            bl = np.logaddexp(bl, np.logaddexp.reduce(nb[ei], 1)) + row[blank]; nb = n2
        res.append(np.logaddexp(bl[-1], np.logaddexp.reduce(nb[ei[-1]])))
    return np.array(res)
if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf8'); name = sys.argv[1]; lim = int(sys.argv[2]) if len(sys.argv) > 2 else None
    clips = D + '/clips/'; cases = json.load(open(clips + 'run.json', encoding='utf8')) + json.load(open(clips + 'same.json', encoding='utf8'))[:150]
    s = Scorer(name); rows = []; t_model = t_score = sec = failed = 0
    if lim: cases = cases[::max(1, len(cases) // lim)]
    for c in cases:
        opts = s.words(c)
        if opts is None: failed += 1; continue
        row = dict(name=c['name'], kind=c['kind'], said=c['said'], expected=c['expected'])
        for tag, f in (('bad', c['name']), ('ok', c['name'] + '-ok')):
            x = read(clips + f + '.wav'); t0 = time.time()
            if name == 'v6': lp, row[tag + '_text'] = s.m(x, True)
            else: lp = s.m(x); row[tag + '_text'] = greedy(lp, s.m.vocab, s.m.blank)
            t1 = time.time(); row[tag], row[tag + '_fit'], row[tag + '_gap'] = s.score(lp, opts); t_model += t1 - t0; t_score += time.time() - t1; sec += len(x) / 16000
        rows.append(row)
        if lim: print(c['name'], c['expected'], '<-', c['said'], 'bad', [round(v[0], 1) for v in row['bad']], row['bad'][4][1], '| ok', [round(v[0], 1) for v in row['ok']], round(row['ok_fit'], 2), row['bad_gap'], row['ok_gap'])
    json.dump(dict(rows=rows, model_rtf=t_model / sec, score_rtf=t_score / sec), open(clips + f'scores-{name}.json', 'w', encoding='utf8'), ensure_ascii=False)
    print(name, len(rows), 'cases,', failed, 'skipped; model', round(t_model / sec, 4), 'x real time, scoring', round(t_score / sec, 4))
