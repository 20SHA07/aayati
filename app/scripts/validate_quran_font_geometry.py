"""Measure every 1405H QCF V1 line using the matching official TTF metrics."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from fontTools.ttLib import TTFont
from io import BytesIO
import json
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
PAGES = ROOT / "public" / "quran-pages-v1"
FONT_URL = "https://verses.quran.foundation/fonts/quran/hafs/v1/ttf/p{}.ttf"
FONT_SIZE = 22.35
AVAILABLE_WIDTH = 398.0
INLINE_PADDING_EM = 0.05


def measure_page(page_number: int):
    request = Request(FONT_URL.format(page_number), headers={"User-Agent": "Hifz Quran prototype geometry validator"})
    with urlopen(request, timeout=30) as response:
        font = TTFont(BytesIO(response.read()), lazy=True)
    page = json.loads((PAGES / f"{page_number}.json").read_text(encoding="utf-8"))
    cmap = font.getBestCmap()
    advances = font["hmtx"].metrics
    units_per_em = font["head"].unitsPerEm
    widest = None

    for line_number in range(1, 16):
        words = [word for word in page["words"] if word["lineNumber"] == line_number]
        if not words:
            continue
        advance_units = 0
        missing = []
        for word in words:
            for character in word["code"]:
                glyph = cmap.get(ord(character))
                if glyph is None:
                    missing.append(f"U+{ord(character):04X}")
                    continue
                advance_units += advances[glyph][0]
        if missing:
            raise RuntimeError(f"Page {page_number}, line {line_number}: missing glyphs {missing}")
        width_em = advance_units / units_per_em + len(words) * INLINE_PADDING_EM
        width_px = width_em * FONT_SIZE
        candidate = (width_px, width_em, page_number, line_number, len(words))
        if widest is None or candidate > widest:
            widest = candidate
    font.close()
    return widest


results = []
with ThreadPoolExecutor(max_workers=12) as executor:
    futures = {executor.submit(measure_page, page): page for page in range(1, 605)}
    for completed, future in enumerate(as_completed(futures), start=1):
        results.append(future.result())
        if completed % 100 == 0:
            print(f"Measured {completed}/604 pages")

widest_lines = sorted(results, reverse=True)[:10]
overflowing = [line for line in results if line[0] > AVAILABLE_WIDTH + 0.5]
print("Widest lines (px, em, page, line, tokens):")
for line in widest_lines:
    print("  {:.3f}px  {:.5f}em  page {} line {}  {} tokens".format(*line))
if overflowing:
    raise RuntimeError(f"{len(overflowing)} pages contain a line wider than {AVAILABLE_WIDTH}px")
print(f"Validated QCF glyph geometry for all 604 pages at {FONT_SIZE}px within {AVAILABLE_WIDTH}px.")
