"""Build the promo film's fonts and sprites from the openctrl.tools site sources.

usage: build_assets.py <apps/openctrl dir> <out dir>
Needs fonttools, brotli, pillow.
"""
import sys
from pathlib import Path
from PIL import Image
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

site, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)

# Fonts: the site ships woff2; the film host wants plain TrueType.
for name in ('Jersey10-Regular', 'DepartureMono-Regular'):
    font = TTFont(site / 'public/fonts' / f'{name}.woff2')
    font.flavor = None
    font.save(out / f'{name}.ttf')
    print(name, font['name'].getDebugName(6))
for weight, label in ((500, 'Medium'), (700, 'Bold')):
    font = TTFont(site / 'public/fonts/PublicSansVariable.woff2')
    font.flavor = None
    font = instancer.instantiateVariableFont(font, {'wght': weight})
    for record in font['name'].names:
        if record.nameID == 6:
            record.string = f'PublicSans-{label}'
    font.save(out / f'PublicSans-{label}.ttf')
    print('PublicSans', label)

art = site / 'src/art'


def frames(name, count):
    sheet = Image.open(art / f'{name}.webp').convert('RGBA')
    w = sheet.width // count
    return [sheet.crop((i * w, 0, (i + 1) * w, sheet.height)) for i in range(count)]


def save(image, name, scale):
    image.resize((image.width * scale, image.height * scale), Image.NEAREST).save(out / f'{name}.png')
    print(name, image.size, 'x', scale)


# Sprites are saved at the exact size the film shows them (one stage point is two output
# pixels), so nothing is resampled and every art pixel stays square.
for i, frame in enumerate(frames('keycap', 3)):
    save(frame, f'keycap{i}-3', 3)
    save(frame, f'keycap{i}-4', 4)
for i, frame in enumerate(frames('robot', 4)):
    save(frame, f'robot{i}-4', 4)
for i, frame in enumerate(frames('toolbox', 2)):
    save(frame, f'toolbox{i}-4', 4)
# The vertical cut draws its flat scenes at 3 pt per art pixel.
for i, frame in enumerate(frames('keycap', 3)[:2]):
    save(frame, f'keycap{i}-6', 6)
for i, frame in enumerate(frames('robot', 4)[:3]):
    save(frame, f'robot{i}-6', 6)
save(frames('toolbox', 2)[0], 'toolbox0-6', 6)
for i, frame in enumerate(frames('items', 5)):
    save(frame, f'item{i}-2', 2)
    save(frame, f'item{i}-4', 4)
for name in ('sun', 'cloud-a-day', 'cloud-b-day'):
    save(Image.open(art / f'{name}.webp').convert('RGBA'), f'{name}-6', 6)

# The hero landscape at 4 output pixels per art pixel, standing on its earth. The art's
# crumbling bottom rows are see-through, so the earth starts under them.
hero = Image.open(art / 'hero-day.webp').convert('RGBA')
W, S = 480, 4
land = Image.new('RGBA', (W, hero.height + 40), (0, 0, 0, 0))
land.alpha_composite(Image.new('RGBA', (W, 46), '#8a5832'), (0, hero.height - 6))
land.alpha_composite(hero.crop((120, 0, 120 + W, hero.height)), (0, 0))
save(land, 'land', S)
save(land, 'land-6', 6)
