"""Generate experimental copies of the shipped recognizer worker for benchmarking.

Reads the worker from --source (the main checkout's apps/web/public/offline-recitation/
recognizer-worker.js) and writes variants into --out (a gitignored scratch dir). Each
variant changes exactly one thing so benchmark-recitation-worker.cjs --worker <file>
can compare them. The shipped worker is never edited.

Variants:
  shipped      byte-identical copy (control)
  imlai        bias words converted from Uthmani to the model's imla'i script
               (ٱ→ا, ۡ→ْ, dagger alef dropped AND as full alef, small Quranic marks dropped)
  imlai-w35    imlai + forced commit at 3.5 s soft / 5 s hard (shipped 5 / 7)
  w35          window cap only, shipped bias handling
"""
import argparse, hashlib, pathlib, re

ap = argparse.ArgumentParser(); ap.add_argument("--source", required=True); ap.add_argument("--out", required=True)
a = ap.parse_args()
src = pathlib.Path(a.source).read_bytes().decode("utf-8"); out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)

BIAS_LINE = "biasText = (data.words || []).join('/');"
assert src.count(BIAS_LINE) == 1, "bias assignment not found exactly once"
CONVERT = r"""
// EXPERIMENT: the reader sends Uthmani words, but the model's vocabulary has no
// ٱ, ۡ, ٰ or small Quranic marks, so sherpa cannot encode those hotwords. Map each
// word to the model's imla'i script; a dagger alef yields two spellings (dropped,
// e.g. ذَلِكَ / الرَّحْمَنِ, and as a full alef, e.g. الْعَالَمِينَ).
function toModelScript(words) {
  const out = new Set();
  for (const word of words) {
    const base = String(word).normalize('NFC').replace(/ٱ/g, 'ا').replace(/ۡ/g, 'ْ')
      .replace(/[ۖ-۠ۢ-ۭـ]/g, '').replace(/ٓ/g, '');
    const variants = base.includes('ٰ') ? [base.replace(/ٰ/g, ''), base.replace(/َ?ٰ/g, 'َا')] : [base];
    for (const v of variants) if (v) out.add(v);
  }
  return [...out];
}
"""
TUNING = re.search(r"const TUNING = Object\.freeze\(\{.*?\}\);", src).group(0)

def tuning(**kw):
    t = TUNING
    for k, v in kw.items():
        t, n = re.subn(rf"\b{k}: [0-9.]+", f"{k}: {v}", t); assert n == 1, k
    return src.replace(TUNING, t)

ANCHOR = "const SAMPLE_RATE = 16000;"
assert src.count(ANCHOR) == 1

def imlai(s): return s.replace(BIAS_LINE, "biasText = toModelScript(data.words || []).join('/');").replace(ANCHOR, CONVERT + ANCHOR, 1)

variants = {
    "shipped": src,
    "imlai": imlai(src),
    "w35": tuning(forcedCommitSeconds=3.5, forcedCommitHardSeconds=5),
}
variants["imlai-w35"] = imlai(variants["w35"])
for name, text in variants.items():
    p = out / f"worker-{name}.js"; p.write_bytes(text.encode("utf-8"))
    print(name, hashlib.sha256(text.encode()).hexdigest()[:12], p)
