#!/usr/bin/env python3
"""Rewrite the mushaf page fonts from WOFF2 to plain TrueType, in place.

Flutter cannot read WOFF2, so the phone app draws garbled letters with the
fonts the web app uses. Run this on a throwaway checkout (the iOS workflow
does) before `flutter build`; the files keep their names so no code changes.
Needs: pip install fonttools brotli
"""
import pathlib

from fontTools.ttLib import TTFont

FONTS = pathlib.Path(__file__).resolve().parent.parent / "assets" / "quran-fonts"

count = 0
for path in sorted(FONTS.glob("v*/p*.woff2")):
    with open(path, "rb") as handle:
        if handle.read(4) != b"wOF2":
            continue
    font = TTFont(path, recalcTimestamp=False)
    font.flavor = None
    font.save(path)
    count += 1
print(f"Unpacked {count} page fonts.")
