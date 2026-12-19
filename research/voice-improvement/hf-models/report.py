"""Turns scores into catch rate vs wrong flags. Usage: python report.py"""
from score import *
if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf8')
C = D + '/clips/'
cases = {c['name']: c for f in ('run.json', 'same.json') for c in json.load(open(C + f, encoding='utf8'))}
def one_vowel(c):
    norm = lambda w: re.sub('[ٰ' + SK + ']', '', plain(w).translate(str.maketrans('أإآى', 'اااي')))
    a, b = norm(c['expected']), norm(c['said'])
    return len(a) == len(b) and sum(x != y for x, y in zip(a, b)) == 1 and re.sub('[ً-ْ]', '', a) == re.sub('[ً-ْ]', '', b)
def wilson(k, n):
    p, z = k / n, 1.96; d = 1 + z * z / n; m = p + z * z / 2 / n; h = z * (p * (1 - p) / n + z * z / 4 / n / n) ** .5; return f'{100*k/n:.0f}% ({k}/{n}, 95% CI {100*(m-h)/d:.0f}-{100*(m+h)/d:.0f})'
rate = lambda v, t: 100 * np.mean(np.array(v) > t)
def auroc(p, n): s = np.sort(n); return np.mean([(np.searchsorted(s, x) + np.searchsorted(s, x, 'right')) / 2 for x in p]) / len(n)
ov = {n for n, c in cases.items() if c['kind'] == 'vowel' and one_vowel(c)}
print('vowel cases', sum(c['kind'] == 'vowel' for c in cases.values()), 'of which a single changed vowel', len(ov))
g = json.load(open(C + 'text-grades.json'))
print('\n== Transcript graded by the app\'s existing vowel check')
for e, r in g.items():
    sl = lambda pre: [r[n][4] for n in r if n[0] == pre and not n.endswith('-ok')]
    v = [r[n][4] for n in ov if n in r]; ok = [x for n in r if n.endswith('-ok') for x in r[n][1:7]]; lost = sum(x is None for x in ok)
    if v: print(e, '| one-vowel caught', wilson(sum(x == 1 for x in v), len(v)), '| not heard as the word', sum(x is None for x in v), '| wrong flags', wilson(sum(x == 1 for x in ok), len(ok)), '| correct words not found', f'{100*lost/len(ok):.0f}%', '| same-word splice', [x for x in [sum(y == 1 for y in sl('s'))]], '/', len(sl('s')))
print('\n== Comparing the audio against each one-vowel change')
for e in ('align', 'v6', 'hisn', 'ours'):
    if not os.path.exists(C + f'scores-{e}.json'): continue
    j = json.load(open(C + f'scores-{e}.json', encoding='utf8')); R = j['rows']
    pos = [r['bad'][4][0] for r in R if r['name'] in ov]; allv = [r['bad'][4][0] for r in R if r['kind'] == 'vowel']; same = [r['bad'][4][0] for r in R if r['kind'] == 'same']
    neg = [v[0] for r in R for v in r['ok'][1:7]]
    print(f"\n{e}: {len(R)} cases, model {j['model_rtf']:.3f}x real time, AUROC one-vowel {auroc(pos, neg):.4f}")
    for lab, t in [('0', 0)] + [(f'{q}% wrong flags', float(np.quantile(neg, 1 - q / 100))) for q in (1, 2, 5)]:
        print(f'  threshold {t:6.2f} ({lab}): one-vowel {wilson(sum(p > t for p in pos), len(pos))}, all vowel cases {rate(allv, t):.0f}%, wrong flags {rate(neg, t):.1f}%, same-word splices flagged {rate(same, t):.1f}%')
    # choose the threshold on two reciters, test on the third
    for rec in ('alafasy', 'husary', 'sudais'):
        inr = lambda r: cases[r['name']]['reciter'] == rec
        t = float(np.quantile([v[0] for r in R if not inr(r) for v in r['ok'][1:7]], .98)); p = [r['bad'][4][0] for r in R if r['name'] in ov and inr(r)]; n = [v[0] for r in R if inr(r) for v in r['ok'][1:7]]
        print(f'  held-out {rec}: caught {rate(p, t):.0f}% of {len(p)}, wrong flags {rate(n, t):.1f}% of {len(n)}')
    if R[0].get('bad_gap'):
        w = [r['bad_gap'][4] for r in R if r['kind'] == 'word']; n = [x for r in R for x in r['ok_gap'][1:7]]; sm = [r['bad_gap'][4] for r in R if r['kind'] == 'same']
        print('  wrong-word check AUROC %.3f;' % auroc(w, n), '; '.join(f'at {q}% wrong flags catches {rate(w, np.quantile(n, 1 - q / 100)):.0f}% near-miss words (same-word splices {rate(sm, np.quantile(n, 1 - q / 100)):.0f}%)' for q in (2, 5)))
