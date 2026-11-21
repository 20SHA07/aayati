"""Per-word display latency on the studio Ikhlas fixtures, for both engines.

Truth: word end times from packages/quran-data/assets/recitation-segments/{alafasy,husary}.json
(quran.com word segments for the same EveryAyah recordings). "-complete" fixtures are the
four per-verse clips concatenated (fixtures/prepare.py), so offsets are the per-verse
durations. Nopause and real-mic fixtures have no word timing and are skipped.

Shown time: first result event (virtual availability time) whose cumulative transcript,
LCS-aligned to the expected words, credits that word. Latency = shown - spoken end.

usage: python latency.py --repo DIR --manifest FILE --current REPORT.json --nemotron OUT.json [--nemotron OUT2.json ...]
"""
import argparse, json, re, unicodedata, statistics as st

ap = argparse.ArgumentParser()
ap.add_argument("--repo", required=True); ap.add_argument("--manifest", required=True)
ap.add_argument("--current", action="append", default=[]); ap.add_argument("--nemotron", action="append", default=[])
args = ap.parse_args()

def norm(w):
    w = unicodedata.normalize("NFKC", w)
    w = re.sub("[ؐ-ًؚ-ٰٟۖ-ۭ]", "", w)
    w = re.sub("[أإآٱ]", "ا", w); w = re.sub("[ىی]", "ي", w); w = w.replace("ک", "ك")
    return re.sub("[^ء-غف-يٮ-ٯٱ-ۓۺ-ۼ]", "", w)

def lcs_prefixes(ref, text):
    """LCS(ref[:i], words) for every i (0..len(ref))."""
    act = [a for a in (norm(w) for w in text.split()) if a]
    prev = [0] * (len(act) + 1); out = [0]
    for r in ref:
        cur = [0] * (len(act) + 1)
        for j in range(1, len(act) + 1):
            cur[j] = prev[j - 1] + 1 if act[j - 1] in r else max(prev[j], cur[j - 1])
        out.append(cur[-1]); prev = cur
    return out

text_of = {}
for p in range(1, 605):
    for w in json.load(open(f"{args.repo}/packages/quran-data/assets/quran-pages-v1/{p}.json", encoding="utf-8"))["words"]:
        if w["charType"] == "word": text_of[f"{w['chapterId']}:{w['verseId']}:{w['position']}"] = w["text"]
seg = {r: json.load(open(f"{args.repo}/packages/quran-data/assets/recitation-segments/{r}.json", encoding="utf-8"))["ayahs"] for r in ("alafasy", "husary")}
fixtures = {f["id"]: f for f in json.load(open(args.manifest, encoding="utf-8"))["fixtures"]}

def truth(fid):
    m = re.match(r"(Alafasy|Husary)_128kbps-112(\d{3}|-complete)$", fid)
    if not m: return None
    rec, part = m.group(1), m.group(2)
    verses = [1, 2, 3, 4] if part == "-complete" else [int(part)]
    ends, offset = [], 0.0
    for v in verses:
        for pos, _s, e in seg[rec.lower()][f"112:{v}"]["segments"]: ends.append((f"112:{v}:{pos}", offset + e / 1000))
        offset += fixtures[f"{rec}_128kbps-112{v:03d}"]["durationSeconds"]
    return ends

def latencies(fid, events):
    """Word i counts as shown at the first event whose transcript covers, in order, every
    word up to i that the final transcript ever recognises (prefix-complete). This stops a
    repeated word (e.g. the second Allah in Ikhlas) being credited from its first copy."""
    t = truth(fid)
    if not t or not events: return None
    ref = [{norm(text_of[k]), norm(text_of[k].replace("ٰ", "ا"))} for k, _ in t]
    final = lcs_prefixes(ref, events[-1][1])
    shown = {}
    for when, text in events:
        cur = lcs_prefixes(ref, text)
        for i in range(len(ref)):
            if final[i + 1] > final[i] and cur[i + 1] >= final[i + 1]: shown.setdefault(i, when)
    return [round(shown[i] - end, 2) if i in shown else None for i, (_, end) in enumerate(t)]

def current_events(scn, audio_time):
    committed, out = "", []
    for r in scn["results"]:
        text = (committed + " " + r["text"]).strip()
        out.append((r["audioSeconds"] if audio_time else r["simulatedAvailableMs"] / 1000, text))
        if r.get("isFinal"): committed = text
    return out

def summarise(label, per):
    vals = [x for v in per.values() for x in v if x is not None]
    missing = sum(1 for v in per.values() for x in v if x is None)
    print(f"\n{label}: {len(vals)} words timed, {missing} never shown")
    if vals:
        q = sorted(vals)
        print(f"  median {st.median(q):.2f}s  p90 {q[int(.9 * (len(q) - 1))]:.2f}s  max {q[-1]:.2f}s  mean {st.mean(q):.2f}s")
    for fid, v in per.items(): print(f"  {fid:30s} {v}")
    return {"words": len(vals), "neverShown": missing, "median": st.median(vals) if vals else None,
            "p90": sorted(vals)[int(.9 * (len(vals) - 1))] if vals else None, "max": max(vals) if vals else None, "perFixture": per}

report = {}
for mode, audio_time in (("with compute on this host", False), ("audio time only (no compute)", True)):
    for path in args.current:
        d = json.load(open(path, encoding="utf-8")); per = {}
        for s in d["scenarios"]:
            l = latencies(s["name"], current_events(s, audio_time))
            if l is not None: per[s["name"]] = l
        name = path.replace("\\", "/").split("/")[-1]
        report[f"current:{name}:{mode}"] = summarise(f"current engine ({name}) - {mode}", per)
    for path in args.nemotron:
        d = json.load(open(path, encoding="utf-8")); per = {}
        for r in d["results"]:
            if audio_time and "a" not in (r["events"] or [{}])[0]: continue
            l = latencies(r["id"], [(e["a"] if audio_time else e["t"], e["text"]) for e in r["events"]])
            if l is not None: per[r["id"]] = l
        name = path.replace("\\", "/").split("/")[-1]
        if per: report[f"nemotron:{name}:{mode}"] = summarise(f"nemotron ({name}) - {mode}", per)
json.dump(report, open(f"{args.repo}/research/voice-improvement/streaming-nemotron/latency.json", "w", encoding="utf-8"), indent=1)
