"""Flags a word only when align-v2 AND Hisnlabs both object. Usage: python pair.py"""
import contextlib, io
with contextlib.redirect_stdout(io.StringIO()): from report import *
S = {e: {r['name']: r for r in json.load(open(C + f'scores-{e}.json', encoding='utf8'))['rows']} for e in ('align', 'v6', 'hisn')}
shared = set.intersection(*(set(v) for v in S.values())); S = {e: {n: v[n] for n in sorted(shared)} for e, v in S.items()}
def run(a, b, q, recs, tune=None):
    ok = lambda e, rs: [v[0] for n, r in S[e].items() if cases[n]['reciter'] in rs for v in r['ok'][1:7]]
    ta, tb = (float(np.quantile(ok(e, tune or recs), 1 - q / 100)) for e in (a, b))
    both = lambda pre: [S[a][n]['bad'][4][0] > ta and S[b][n]['bad'][4][0] > tb for n in S[a] if cases[n]['reciter'] in recs and (n in ov if pre == 'v' else n[0] == pre)]
    neg = [x > ta and y > tb for x, y in zip(ok(a, recs), ok(b, recs))]; f = lambda x: 'n/a' if not x else f'{100*np.mean(x):.1f}% ({sum(x)}/{len(x)})'
    print(f"{a}+{b} each at {q}%, {'/'.join(recs)}{' (thresholds from the other two)' if tune else ''}: caught {f(both('v'))}, wrong flags {f(neg)}, same-word splices {f(both('s'))}")
R = ('alafasy', 'husary', 'sudais')
for a, b in (('align', 'hisn'), ('v6', 'hisn')):
    for q in (1, 2, 5, 10): run(a, b, q, R)
for r in R: run('align', 'hisn', 5, (r,), [x for x in R if x != r])
