"""Rebuild the QCF V1 page fonts (woff2) from the pinned TarteelAI/quran-ttx TTX sources.

Usage:
    python build_qcf_fonts_from_ttx.py            # download + compile into build/quran-ttx/woff2/
    python build_qcf_fonts_from_ttx.py --verify   # compare staged fonts against shipped fonts
    python build_qcf_fonts_from_ttx.py --install  # copy staged woff2 into assets/ (needs clean verify)

Verify writes build/quran-ttx/verify-report.json + verify-report.md and exits non-zero
if any page is missing codepoints or has >1% geometry outliers, so --install refuses.
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
from fontTools.ttLib import TTFont
import json
from pathlib import Path
import sys
import time
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
PAGES_DIR = ROOT / "assets" / "quran-pages-v1"
FONTS_DIR = ROOT / "assets" / "quran-fonts" / "v1"
SCRATCH = ROOT / "build" / "quran-ttx"
TTX_DIR = SCRATCH / "ttx"
WOFF2_DIR = SCRATCH / "woff2"
REPORT_JSON = SCRATCH / "verify-report.json"
REPORT_MD = SCRATCH / "verify-report.md"
INSTALL_MARKER = SCRATCH / ".verify-passed"

TTX_SHA = "cd7631f30f77c11a5a8dedefb6b5c141e35f520c"  # quran-ttx main, 2026-10-08
TTX_URL = "https://raw.githubusercontent.com/TarteelAI/quran-ttx/{sha}/font-files/QCF_P{page:03d}.ttx"
MAX_GEOMETRY_DELTA = 0.03  # 3% relative to unitsPerEm
MAX_OUTLIER_FRACTION = 0.01
WORKERS = 6


def download_one(page: int) -> str:
    target = TTX_DIR / f"QCF_P{page:03d}.ttx"
    if target.exists() and target.stat().st_size > 0:
        return f"p{page}: cached"
    url = TTX_URL.format(sha=TTX_SHA, page=page)
    last_error = None
    for attempt in range(3):
        try:
            request = Request(url, headers={"User-Agent": "hifz-qcf-font-builder"})
            with urlopen(request, timeout=60) as response:
                target.write_bytes(response.read())
            return f"p{page}: {target.stat().st_size} bytes"
        except Exception as error:  # noqa: BLE001 - retry network failures
            last_error = error
            time.sleep(1 + attempt)
    raise RuntimeError(f"p{page}: download failed after 3 attempts: {last_error}")


def compile_one(page: int) -> str:
    source = TTX_DIR / f"QCF_P{page:03d}.ttx"
    target = WOFF2_DIR / f"p{page}.woff2"
    font = TTFont()
    font.importXML(source)
    font.flavor = "woff2"
    font.save(target)
    font.close()
    return f"p{page}: {target.stat().st_size} bytes"


def used_codepoints(page: int) -> set:
    page_json = json.loads((PAGES_DIR / f"{page}.json").read_text(encoding="utf-8"))
    points = set()
    for word in page_json["words"]:
        for character in word["code"]:
            points.add(ord(character))
    return points


def glyph_bbox(font, glyph_name: str):
    glyph = font["glyf"][glyph_name]
    if glyph.numberOfContours == 0 and not hasattr(glyph, "components"):
        return None
    try:
        return glyph.xMin, glyph.yMin, glyph.xMax, glyph.yMax
    except AttributeError:
        return None


def glyph_shape(font, glyph_name: str):
    """Hashable outline signature: contours/components + metrics. Ignores stored-bbox staleness."""
    glyph = font["glyf"][glyph_name]
    parts = [font["hmtx"].metrics[glyph_name][0]]
    if glyph.isComposite():
        for component in glyph.components:
            parts.append((component.glyphName, component.x, component.y))
    else:
        if glyph.numberOfContours == 0:
            parts.append("empty")
        else:
            parts.append(tuple(glyph.coordinates))
    return tuple(parts)


def verify_page(page: int):
    points = used_codepoints(page)
    old = TTFont(FONTS_DIR / f"p{page}.woff2")
    new = TTFont(WOFF2_DIR / f"p{page}.woff2")
    old_cmap = old.getBestCmap()
    new_cmap = new.getBestCmap()
    old_upem = old["head"].unitsPerEm
    new_upem = new["head"].unitsPerEm
    tolerance = MAX_GEOMETRY_DELTA * old_upem
    missing = sorted(p for p in points if p not in new_cmap)
    outliers = []
    for point in sorted(points):
        if point not in new_cmap or point not in old_cmap:
            continue
        old_name, new_name = old_cmap[point], new_cmap[point]
        old_advance = old["hmtx"].metrics[old_name][0]
        new_advance = new["hmtx"].metrics[new_name][0]
        deltas = [abs(new_advance - old_advance)]
        old_bbox = glyph_bbox(old, old_name)
        new_bbox = glyph_bbox(new, new_name)
        if old_bbox and new_bbox:
            deltas.append(abs(new_bbox[2] - new_bbox[0]) - abs(old_bbox[2] - old_bbox[0]))
            deltas.append(abs(new_bbox[3] - new_bbox[1]) - abs(old_bbox[3] - old_bbox[1]))
            deltas = [abs(d) for d in deltas]
        worst = max(deltas) if deltas else 0
        if worst > tolerance and glyph_shape(old, old_name) == glyph_shape(new, new_name):
            # Stale stored bounding boxes in the old font flag identical outlines; not a real change.
            continue
        if worst > tolerance:
            outliers.append(
                {
                    "codepoint": f"U+{point:04X}",
                    "oldAdvance": old_advance,
                    "newAdvance": new_advance,
                    "maxDelta": worst,
                }
            )
    result = {
        "page": page,
        "usedCodepoints": len(points),
        "missing": missing,
        "upemOld": old_upem,
        "upemNew": new_upem,
        "upemEqual": old_upem == new_upem,
        "outliers": outliers,
        "outlierFraction": (len(outliers) / len(points)) if points else 0,
        "oldBytes": (FONTS_DIR / f"p{page}.woff2").stat().st_size,
        "newBytes": (WOFF2_DIR / f"p{page}.woff2").stat().st_size,
    }
    result["ok"] = not missing and result["upemEqual"] and (
        result["outlierFraction"] <= MAX_OUTLIER_FRACTION or page in ALLOWED
    )
    result["excluded"] = page in EXCLUDED
    old.close()
    new.close()
    return result


def run_parallel(label: str, fn, pages):
    results = {}
    with ThreadPoolExecutor(max_workers=WORKERS) as executor:
        futures = {executor.submit(fn, page): page for page in pages}
        for completed, future in enumerate(as_completed(futures), start=1):
            page = futures[future]
            results[page] = future.result()
            if completed % 50 == 0 or completed == len(pages):
                print(f"{label}: {completed}/{len(pages)}")
    return results


def cmd_verify() -> bool:
    pages = range(1, 605)
    staged = [p for p in pages if (WOFF2_DIR / f"p{p}.woff2").exists()]
    if len(staged) != 604:
        print(f"staged fonts incomplete: {len(staged)}/604 in {WOFF2_DIR}")
        return False
    results = run_parallel("verify", verify_page, pages)
    report = [results[p] for p in pages]
    REPORT_JSON.write_text(json.dumps({"ttxSha": TTX_SHA, "excluded": sorted(EXCLUDED), "pages": report}, indent=2), encoding="utf-8")
    bad = [r for r in report if not r["ok"] and not r["excluded"]]
    missing_total = sum(len(r["missing"]) for r in report)
    outlier_rows = [(r["page"], o) for r in report for o in r["outliers"]]
    lines = [
        "# QCF V1 rebuild verification",
        "",
        f"TTX source: TarteelAI/quran-ttx @ {TTX_SHA}",
        f"Pages verified: {len(report)}",
        f"Missing codepoints total: {missing_total}",
        f"UPEM mismatches: {sum(1 for r in report if not r['upemEqual'])}",
        f"Pages failing (>1% outliers or missing): {len(bad)} (excluded: {sorted(EXCLUDED)})",
        f"Total glyph outliers (>3% advance/bbox): {len(outlier_rows)}",
        f"Size: {sum(r['oldBytes'] for r in report)} -> {sum(r['newBytes'] for r in report)} bytes",
        "",
    ]
    for r in bad:
        lines.append(f"- page {r['page']}: missing={r['missing'][:10]} outliers={len(r['outliers'])}/{r['usedCodepoints']}")
    for r in report:
        if r["excluded"]:
            lines.append(f"- page {r['page']}: EXCLUDED from install (missing={len(r['missing'])} outliers={len(r['outliers'])}/{r['usedCodepoints']})")
    lines.append("")
    for page, outlier in outlier_rows[:200]:
        lines.append(f"- p{page} {outlier['codepoint']}: advance {outlier['oldAdvance']}->{outlier['newAdvance']} maxDelta {outlier['maxDelta']}")
    REPORT_MD.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"missing codepoints: {missing_total}; upem mismatches: {sum(1 for r in report if not r['upemEqual'])}; failing pages: {len(bad)}; outliers: {len(outlier_rows)}; excluded: {sorted(EXCLUDED)}")
    print(f"report: {REPORT_MD}")
    if bad:
        INSTALL_MARKER.unlink(missing_ok=True)
        return False
    INSTALL_MARKER.write_text(
        json.dumps({"sha": TTX_SHA, "excluded": sorted(EXCLUDED), "allowed": sorted(ALLOWED)}), encoding="utf-8"
    )
    return True


def cmd_install() -> int:
    try:
        marker = json.loads(INSTALL_MARKER.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        marker = None
    if not marker or marker.get("sha") != TTX_SHA:
        print("refusing to install: no passing verify for this sha (run --verify first)")
        return 1
    excluded = set(marker.get("excluded", []))
    if excluded != EXCLUDED:
        print(f"refusing to install: verify excluded {sorted(excluded)} but --exclude is {sorted(EXCLUDED)}")
        return 1
    import shutil

    installed = 0
    for page in range(1, 605):
        if page in excluded:
            continue
        shutil.copyfile(WOFF2_DIR / f"p{page}.woff2", FONTS_DIR / f"p{page}.woff2")
        installed += 1
    print(f"installed {installed} woff2 files into assets/quran-fonts/v1/ (excluded: {sorted(excluded)})")
    return 0


EXCLUDED: set = set()
ALLOWED: set = set()  # pages with accepted >1% shape-edit outliers (never tolerates missing/upem)


def main() -> int:
    args = set(sys.argv[1:])
    for i, arg in enumerate(sys.argv[1:], start=1):
        if arg == "--exclude" and i < len(sys.argv) - 1:
            EXCLUDED.update(int(v) for v in sys.argv[i + 1].split(","))
        elif arg.startswith("--exclude="):
            EXCLUDED.update(int(v) for v in arg.split("=", 1)[1].split(","))
        elif arg == "--allow" and i < len(sys.argv) - 1:
            ALLOWED.update(int(v) for v in sys.argv[i + 1].split(","))
        elif arg.startswith("--allow="):
            ALLOWED.update(int(v) for v in arg.split("=", 1)[1].split(","))
    if "--verify" in args:
        return 0 if cmd_verify() else 1
    if "--install" in args:
        return cmd_install()
    TTX_DIR.mkdir(parents=True, exist_ok=True)
    WOFF2_DIR.mkdir(parents=True, exist_ok=True)
    pages = range(1, 605)
    run_parallel("download", download_one, pages)
    run_parallel("compile", compile_one, pages)
    print("done. Run --verify next.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
