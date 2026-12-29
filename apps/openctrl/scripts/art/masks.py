#!/usr/bin/env python3
"""Turn a drawing (black ink and one green on white) into the three masks the page paints.

Needs Python with Pillow and NumPy.

Usage: python3 scripts/art/masks.py <source.png> src/art <name> <target-width> [preview-dir]
Prints the cropped size: use it for the drawing's aspect-ratio in src/styles/global.css.
With a preview-dir it also writes <name>-preview.png, the drawing in both themes.
"""
import sys

from PIL import Image

from split import THEMES, content_box, load, split, to_image

src, out_dir, name, target_w = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
preview_dir = sys.argv[5] if len(sys.argv) > 5 else None

p = load(src)
x0, y0, x1, y1 = content_box(p)
w, h = x1 - x0, y1 - y0
tw = min(target_w, w)
th = round(h * tw / w)

layers = {}
for key, a in zip(('fill', 'ink', 'on'), split(p)):
    # 16 alpha steps are plenty for line edges and make the files much smaller.
    m = to_image(a[y0:y1, x0:x1]).resize((tw, th), Image.LANCZOS).point(lambda v: round(v / 17) * 17)
    layers[key] = m
    rgba = Image.new('RGBA', (tw, th), (0, 0, 0, 0))
    rgba.putalpha(m)
    rgba.save(f'{out_dir}/{name}-{key}.webp', 'WEBP', lossless=True, method=6)

print(f'{name}: {tw}x{th} ratio {tw / th:.4f}')

if preview_dir:
    tiles = []
    for bg, ink_c, accent, on_c in THEMES.values():
        tile = Image.new('RGB', (tw + 80, th + 80), bg)
        for key, colour in (('fill', accent), ('ink', ink_c), ('on', on_c)):
            tile.paste(Image.new('RGB', (tw, th), colour), (40, 40), layers[key])
        tiles.append(tile)
    sheet = Image.new('RGB', (tiles[0].width * 2, tiles[0].height))
    sheet.paste(tiles[0], (0, 0))
    sheet.paste(tiles[1], (tiles[0].width, 0))
    sheet.save(f'{preview_dir}/{name}-preview.png')
