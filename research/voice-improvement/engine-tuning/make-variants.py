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
import argparse, hashlib, pathlib, re, sys

ap = argparse.ArgumentParser(); ap.add_argument("--source", required=True); ap.add_argument("--out", required=True); ap.add_argument("--conf", default="")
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

# --- Insertion experiments -------------------------------------------------
# probe   : finals carry per-word confidence (mean/min token log-prob) for analysis
# dedupe  : after a forced commit, drop leading words of the next utterance that
#           exactly repeat the committed final's last 1-2 words (the re-decoded
#           1 s overlap), compared without diacritics
# conf<T> : drop words whose mean token log-prob is below T (partials and finals)
DECODE_OLD = "    return ((recognizer.getResult(stream).text) || '').trim();"
DECODE_NEW = "    const result = recognizer.getResult(stream); lastWords = wordConfidences(result); return ((result.text) || '').trim();"
SEND_OLD = "    send({ type: 'result', sessionId, utteranceId, text, isFinal, ...(hardCut ? { hardCut: true } : {}) });"
COMMIT_OLD = "    if (committed) { emitResult(committed, true, uncommittedSeconds >= TUNING.forcedCommitHardSeconds); utteranceId += 1; }"
EMIT_HEAD = "function emitResult(text, isFinal, hardCut = false) {\n  if (!sessionId) return;"
for s in (DECODE_OLD, SEND_OLD, COMMIT_OLD): assert src.count(s) == 1, s[:60]
NL = "\r\n" if "\r\n" in src else "\n"
EMIT_HEAD = EMIT_HEAD.replace("\n", NL); assert src.count(EMIT_HEAD) == 1
HELPERS = r"""
// EXPERIMENT helpers (insertions).
let lastWords = [];
let dedupeTail = null;
const plainWord = w => String(w).normalize('NFKC').replace(/[ؐ-ًؚ-ٰٟۖ-ۭ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي');
function wordConfidences(result) {
  const tokens = result.tokens || [], lps = result.ys_log_probs || result.ysLogProbs || [];
  const words = [];
  tokens.forEach((t, i) => {
    const lp = typeof lps[i] === 'number' ? lps[i] : 0;
    if (!words.length || /^[\s▁]/.test(t)) words.push({ w: '', lps: [] });
    const cur = words[words.length - 1]; cur.w += t.replace(/[\s▁]/g, ''); cur.lps.push(lp);
  });
  return words.filter(x => x.w).map(x => ({ w: x.w, mean: x.lps.reduce((a, b) => a + b, 0) / x.lps.length, min: Math.min(...x.lps) }));
}
const wordsMatch = text => lastWords.map(x => x.w).join(' ') === text.split(/\s+/).filter(Boolean).join(' ');
"""

def probe(s):
    s = s.replace(ANCHOR, HELPERS + ANCHOR, 1).replace(DECODE_OLD, DECODE_NEW)
    return s.replace(SEND_OLD, "    send({ type: 'result', sessionId, utteranceId, text, isFinal, ...(hardCut ? { hardCut: true } : {}), ...(wordsMatch(text) ? { wordConfidence: lastWords.map(x => [x.w, Math.round(x.mean * 1000) / 1000, Math.round(x.min * 1000) / 1000]) } : {}) });")

def dedupe(s):
    s = s.replace(COMMIT_OLD, "    if (committed) { emitResult(committed, true, uncommittedSeconds >= TUNING.forcedCommitHardSeconds); utteranceId += 1; dedupeTail = committed.split(/\\s+/).slice(-2).map(plainWord); }")
    return s.replace(EMIT_HEAD, EMIT_HEAD + NL + "  if (dedupeTail && text) { const ws = text.split(/\\s+/); for (let k = Math.min(2, ws.length, dedupeTail.length); k >= 1; k--) { if (ws.slice(0, k).map(plainWord).join(' ') === dedupeTail.slice(-k).join(' ')) { text = ws.slice(k).join(' '); break; } } if (isFinal) dedupeTail = null; }")

def conf(s, threshold):
    return s.replace(EMIT_HEAD, EMIT_HEAD + NL + f"  if (text && wordsMatch(text)) text = lastWords.filter(x => x.mean >= {threshold}).map(x => x.w).join(' ');")

variants = {
    "shipped": src,
    "imlai": imlai(src),
    "w35": tuning(forcedCommitSeconds=3.5, forcedCommitHardSeconds=5),
    "probe": probe(src),
    "dedupe": dedupe(probe(src)),
}
variants["imlai-w35"] = imlai(variants["w35"])
for t in filter(None, a.conf.split(",")):
    variants[f"conf{t}"] = conf(probe(src), float(t))
    variants[f"dedupe-conf{t}"] = conf(dedupe(probe(src)), float(t))
for name, text in variants.items():
    p = out / f"worker-{name}.js"; p.write_bytes(text.encode("utf-8"))
    print(name, hashlib.sha256(text.encode()).hexdigest()[:12], p)
