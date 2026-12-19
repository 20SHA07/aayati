"""Scores eval-browser-check.mjs output with the app's two margins. Usage: python score-browser.py <out.json>..."""
import contextlib, io, json, sys
files = sys.argv[1:]; sys.argv = sys.argv[:1]
with contextlib.redirect_stdout(io.StringIO()): from report import *
for path in files:
    rows = json.load(open(path, encoding='utf8')); print('\n' + path.split('/')[-1], len(rows), 'cases')
    for tl, ts in ((-2.5, -12), (-2.5, -10), (-2.5, -8), (0, -10), (0, -5)):
        flag = lambda v: v[0] > tl and v[1] > ts
        caught = [len(r['bad']) > 4 and flag(r['bad'][4]) for r in rows if r['name'] in ov]
        same = [len(r['bad']) > 4 and flag(r['bad'][4]) for r in rows if r['kind'] == 'same']
        mid = [flag(v) for r in rows for v in r['ok'][1:-1]]; edge = [flag(v) for r in rows if r['ok'] for v in (r['ok'][0], r['ok'][-1])]
        f = lambda x: f'{100*np.mean(x):.1f}% ({sum(x)}/{len(x)})' if x else 'n/a'
        who = ' '.join(f"{n} {f([flag(v) for r in rows if r['reciter'] == n for v in r['ok']])}" for n in sorted({r['reciter'] for r in rows}))
        print(f"letters>{tl} sounds>{ts}: caught {f(caught)} | wrong flags mid {f(mid)} edge {f(edge)} | same-word splices {f(same)} | all ok words: {who}")
    print('not placed at all: ok', sum(not r['ok'] for r in rows), 'bad', sum(not r['bad'] for r in rows))
