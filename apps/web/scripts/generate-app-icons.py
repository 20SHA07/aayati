"""Draws the Aayati mark (public/aayati-logo.svg) as square icons for the web,
iOS and Android. Needs Pillow. Run from the repository root:
    python apps/web/scripts/generate-app-icons.py
"""
import json
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[3]
CREAM, GREEN, GOLD = '#F4E7D6', '#006038', '#C8A24A'
SIZE = 2048
S = SIZE / 150  # the logo is 150 units wide; 25 units of cream above and below


def box(x, y, w, h):
    return [x * S, (y + 25) * S, (x + w) * S, (y + h + 25) * S]


mark = Image.new('RGBA', (SIZE, SIZE), CREAM)
draw = ImageDraw.Draw(mark)
for x, y, h in [(31, 38, 26), (45, 22, 54), (59, 30, 40), (73, 14, 68), (87, 28, 44), (101, 38, 26)]:
    draw.rounded_rectangle(box(x, y, 10, h), radius=5 * S, fill=GREEN)
for x, y in [(48, 34), (52, 34), (76, 26), (80, 26), (104, 48), (108, 48)]:
    draw.ellipse(box(x - 1.6, y - 1.6, 3.2, 3.2), fill=CREAM)
for x in (17, 133):
    draw.ellipse(box(x - 4, 47, 8, 8), fill=GOLD)

rounded = mark.copy()
mask = Image.new('L', (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], radius=SIZE * 0.22, fill=255)
rounded.putalpha(mask)


def save(image, path, size, **options):
    image.resize((size, size), Image.LANCZOS).save(ROOT / path, **options)


rounded.save(ROOT / 'apps/web/public/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])
save(rounded, 'apps/web/public/icon-192.png', 192)
save(rounded, 'apps/web/public/icon-512.png', 512)
# iOS rounds the corners itself and rejects transparency.
square = mark.convert('RGB')
save(square, 'apps/web/public/apple-icon.png', 180)

appiconset = 'apps/mobile/ios/Runner/Assets.xcassets/AppIcon.appiconset'
for entry in json.loads((ROOT / appiconset / 'Contents.json').read_text())['images']:
    if 'filename' in entry:
        pixels = round(float(entry['size'].split('x')[0]) * int(entry['scale'][0]))
        save(square, f"{appiconset}/{entry['filename']}", pixels)

for density, pixels in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
    save(rounded, f'apps/mobile/android/app/src/main/res/mipmap-{density}/ic_launcher.png', pixels)
print('icons written')
