#!/usr/bin/env python3
"""Draw the footer's pixel-art landscape and write it as one sheet of masks.

Everything here is drawn by this script, pixel by pixel, from a fixed seed: mountains, hills, a
meadow with trees and a cabin, and the keycap mascot with its robot sitting on the middle hill.
The sheet stacks four layers, each an alpha mask the page paints in a theme colour:

  ink    lines and shading             -> the ink colour (alpha sets how faint a line is)
  fill   the green areas               -> the accent colour
  day    sun, clouds and birds         -> ink, light theme only
  night  moon and stars                -> ink, dark theme only
  twinkle_a, twinkle_b  the bright stars, in two groups the page fades in turn

One drawn pixel is SCALE image pixels, so the art stays crisp in a browser that smooths masks.

Needs Python with Pillow and NumPy.

Usage: python3 scripts/art/footer.py src/art [preview-dir]
Prints the numbers `.footer-scene` in src/styles/global.css uses.
"""
import math
import random
import sys

import numpy as np
from PIL import Image

from split import THEMES

W, H = 720, 104
SCALE = 3
CX = W // 2
LAYERS = ('ink', 'fill', 'day', 'night', 'twinkle_a', 'twinkle_b')

rng = random.Random(11)
ink = np.zeros((H, W), np.float32)
fill = np.zeros((H, W), np.float32)
day = np.zeros((H, W), np.float32)
night = np.zeros((H, W), np.float32)
twinkle_a = np.zeros((H, W), np.float32)
twinkle_b = np.zeros((H, W), np.float32)

BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], np.float32) / 16 + 1 / 32


def dithered(x, y, density):
    return density > BAYER[y % 4, x % 4]


def put(layer, x, y, alpha=1.0):
    if 0 <= x < W and 0 <= y < H:
        layer[y, x] = alpha


def line(layer, x0, y0, x1, y1, alpha=1.0):
    steps = max(abs(x1 - x0), abs(y1 - y0), 1)
    for i in range(steps + 1):
        put(layer, round(x0 + (x1 - x0) * i / steps), round(y0 + (y1 - y0) * i / steps), alpha)


def stamp(shape, x0, y0, green=None, outline=1.0):
    """Place a solid shape: it hides what is behind it, gets an ink outline, and green where asked.

    `shape` and `green` are boolean arrays; `green` marks the part of the inside painted green.
    """
    h, w = shape.shape
    padded = np.pad(shape, 1)
    inside = padded[:-2, 1:-1] & padded[2:, 1:-1] & padded[1:-1, :-2] & padded[1:-1, 2:]
    for y in range(h):
        for x in range(w):
            if not shape[y, x]:
                continue
            px, py = x0 + x, y0 + y
            if not (0 <= px < W and 0 <= py < H):
                continue
            edge = not inside[y, x]
            ink[py, px] = outline if edge else 0
            fill[py, px] = 1 if (green is not None and green[y, x] and not edge) else 0


def sprite(rows, x0, y0):
    """Place a hand-drawn sprite: # ink, g green, o paper (hides what is behind), . nothing."""
    for y, row in enumerate(rows):
        for x, c in enumerate(row):
            px, py = x0 + x, y0 + y
            if c == '.' or not (0 <= px < W and 0 <= py < H):
                continue
            ink[py, px] = 1 if c == '#' else 0
            fill[py, px] = 1 if c == 'g' else 0


def polyline(points):
    """Heights for every column along straight runs between points: clean pixel slopes."""
    xs, ys = zip(*points)
    return np.rint(np.interp(np.arange(W), xs, ys)).astype(int)


def peaks(lo, hi, valley_lo, valley_hi, step_lo, step_hi):
    points, x, up = [], -rng.randint(10, 40), True
    while x < W + 60:
        points.append((x, rng.randint(lo, hi) if up else rng.randint(valley_lo, valley_hi)))
        x += rng.randint(step_lo, step_hi)
        up = not up
    return points


def mountains(points, alpha, shade, snow):
    ridge = polyline(points)
    for x in range(W):
        top = ridge[x]
        ink[top:, x] = 0
        fill[top:, x] = 0
        # Join steep steps so the outline has no gaps.
        nxt = ridge[min(x + 1, W - 1)]
        for y in range(min(top, nxt), max(top, nxt) + 1):
            put(ink, x, y if nxt > top else y, alpha)
        put(ink, x, top, alpha)
        falling = ridge[min(x + 3, W - 1)] > ridge[max(x - 3, 0)]
        for depth in range(1, 22):
            y = top + depth
            if snow and depth < 6 + (x // 2) % 3:
                continue
            density = shade * (1 - depth / 22) * (1.0 if falling else 0.25)
            if dithered(x, y, density):
                put(ink, x, y, alpha * 0.8)
    if snow:
        for x, y in points:
            if y < 34:
                for dx in range(-9, 10):
                    cx = x + dx
                    if 0 <= cx < W:
                        put(ink, cx, ridge[cx] + 5 + (abs(dx) % 4 in (1, 2)) + (abs(dx) % 4 == 2), alpha * 0.7)
    return ridge


def hills():
    ridge = np.array([round(63 + 5 * math.sin(x / 41 + 1.3) + 3 * math.sin(x / 17 + 0.4) + 2 * math.sin(x / 83)) for x in range(W)])
    for x in range(W):
        top = ridge[x]
        ink[top:, x] = 0
        fill[top:, x] = 0
        put(ink, x, top, 0.75)
        for depth in range(1, 16):
            if dithered(x, top + depth, 0.72 * (1 - depth / 16)):
                put(fill, x, top + depth, 0.6)
    # A line of small firs along the ridge.
    x = rng.randint(0, 6)
    while x < W:
        size = rng.choice((3, 3, 4, 5))
        base = ridge[min(x, W - 1)]
        for row in range(size + 1):
            half = (row + 1) // 2
            for dx in range(-half, half + 1):
                put(fill, x + dx, base - size + row - 1, 0.8)
                put(ink, x + dx, base - size + row - 1, 0)
        x += rng.choice((4, 5, 6, 7, 9, 13, 22))
    return ridge


def ground_line():
    return np.array([round(88 - 13 * math.exp(-(((x - CX) / 96) ** 2)) + 1.6 * math.sin(x / 47 + 2)) for x in range(W)])


def pine(cx, base, height):
    trunk = max(2, height // 7)
    span = height - trunk
    tiers = 3 if height >= 20 else 2
    half_max = max(3, round(height * 0.3))
    shape = np.zeros((height, half_max * 2 + 2), bool)
    for y in range(span):
        t = (y + 1) / span
        in_tier = (t * tiers) % 1.0 or 1.0
        half = max(0, round(half_max * t * (0.35 + 0.65 * in_tier)))
        shape[y, half_max - half:half_max + 2 + half] = True
    shape[span:, half_max:half_max + 2] = True
    green = np.zeros_like(shape)
    green[:span] = shape[:span]
    x0, y0 = cx - half_max, base - height + 1
    stamp(shape, x0, y0, green)
    # Shadow on the right half of the canopy.
    for y in range(span):
        for x in range(half_max + 1, shape.shape[1]):
            if green[y, x] and fill[min(y0 + y, H - 1), min(x0 + x, W - 1)] and dithered(x0 + x, y0 + y, 0.3):
                put(fill, x0 + x, y0 + y, 0)
                put(ink, x0 + x, y0 + y, 1)


def round_tree(cx, base, radius):
    trunk = radius // 2 + 2
    size = radius * 2 + 1
    shape = np.zeros((size + trunk, size), bool)
    for y in range(size):
        for x in range(size):
            shape[y, x] = (x - radius) ** 2 + ((y - radius) * 1.15) ** 2 <= radius ** 2 + radius * 0.6
    shape[size - 2:, radius:radius + 2] = True
    green = np.zeros_like(shape)
    green[:size - 1] = shape[:size - 1]
    x0, y0 = cx - radius, base - size - trunk + 1
    stamp(shape, x0, y0, green)
    for y in range(size):
        for x in range(size):
            if fill[min(y0 + y, H - 1), min(x0 + x, W - 1)] and x + y > size and dithered(x0 + x, y0 + y, 0.34):
                put(fill, x0 + x, y0 + y, 0)
                put(ink, x0 + x, y0 + y, 1)


CABIN = [
    '..............##.........',
    '..............##.........',
    '...........#..##.........',
    '..........#g#.##.........',
    '.........#ggg###.........',
    '........#ggggg#g#........',
    '.......#ggggggggg#.......',
    '......#ggggggggggg#......',
    '.....#ggggggggggggg#.....',
    '....#ggggggggggggggg#....',
    '...#ggggggggggggggggg#...',
    '..#####################..',
    '...#ooooooooooooooooo#...',
    '...#oo####oooo#####oo#...',
    '...#oo#oo#oooo#o#o#oo#...',
    '...#oo#oo#oooo#####oo#...',
    '...#oo#o##oooo#o#o#oo#...',
    '...#oo#oo#oooo#####oo#...',
    '...#oo#oo#ooooooooooo#...',
]

KEYCAP = [
    '.....##################.....',
    '....#gggggggggggggggggg#....',
    '...#gggggggggggggggggggg#...',
    '..##gggggggggooggggggggg##..',
    '.#o#ggggggggoooogggggggg#o#.',
    '#oo#gggggggooggooggggggg#oo#',
    '#oo#ggggggooggggoogggggg#oo#',
    '#oo#gggggooggggggooggggg#oo#',
    '#oo#gggggggggggggggggggg#oo#',
    '#oo#gggggggggggggggggggg#oo#',
    '#ooo#gggggggggggggggggg#ooo#',
    '#oooo##################oooo#',
    '#oooooooooooooooooooooooooo#',
    '#ooooooo##oooooooo##ooooooo#',
    '#ooooooo##oooooooo##ooooooo#',
    '#oooooooooooooooooooooooooo#',
    '#ooooooooo#oooooo#ooooooooo#',
    '#oooooooooo######oooooooooo#',
    '.#oooooooooooooooooooooooo#.',
    '..########################..',
    '....#ooo#..........#ooo#....',
    '...#oooo#..........#oooo#...',
    '...######..........######...',
]

ROBOT = [
    '.......gg.......',
    '.......gg.......',
    '.......#........',
    '.......#........',
    '..############..',
    '.#oooooooooooo#.',
    '##o##########o##',
    '#oo#oooooooo#oo#',
    '#oo#o##oo##o#oo#',
    '#oo#o##oo##o#oo#',
    '##o#oooooooo#o##',
    '.#o#oo#oo#oo#o#.',
    '.#o#ooo##ooo#o#.',
    '.#o##########o#.',
    '..############..',
    '....#oooooo#....',
    '..###oggggo###..',
    '.#o##oggggo##o#.',
    '.#o.#oooooo#.o#.',
    '.##.#oooooo#.##.',
    '....########....',
    '....#oo##oo#....',
    '...#ooo##ooo#...',
    '...####..####...',
]

TOOLBOX = [
    '....######....',
    '...#......#...',
    '...#......#...',
    '##############',
    '#gggggggggggg#',
    '#gggggoogggggg',
    '#gggggoogggggg',
    '#gggggggggggg#',
    '#gggggggggggg#',
    '##############',
]

SIGN = [
    '###########',
    '#ooooooooo#',
    '#oo##o##oo#',
    '#ooooooooo#',
    '###########',
    '....##.....',
    '....##.....',
    '....##.....',
    '....##.....',
]


def meadow(ground):
    for x in range(W):
        ink[ground[x]:, x] = 0
        fill[ground[x]:, x] = 0
        put(ink, x, ground[x], 1)
    # Grass tufts, small stones and flowers.
    taken = np.zeros((H, W), bool)
    for _ in range(420):
        x, depth = rng.randint(1, W - 5), rng.randint(3, 15)
        y = ground[x] + depth
        if y >= H - 1 or taken[y - 3:y + 3, x - 2:x + 5].any():
            continue
        taken[y - 2:y + 2, x:x + 3] = True
        kind = rng.random()
        if kind < 0.5:
            for dx, dy in ((0, 0), (1, -1), (2, 0)):
                put(ink, x + dx, y + dy, 0.6)
        elif kind < 0.78:
            for dx, dy in ((0, -1), (1, 0), (2, -1)):
                put(ink, x + dx, y + dy, 0.6)
        elif kind < 0.92:
            for dx, dy in ((1, -2), (0, -1), (1, -1), (2, -1), (1, 0)):
                put(fill, x + dx, y + dy, 1)
            put(ink, x + 1, y + 1, 0.7)
        else:
            for dx in range(3):
                put(ink, x + dx, y, 0.5)
            put(ink, x + 1, y - 1, 0.5)


def scenery(ground):
    def base(x):
        return ground[max(0, min(W - 1, x))]

    spots = []
    for side in (-1, 1):
        x = CX + side * 60
        while 12 < x < W - 12:
            spots.append(x)
            x += side * rng.choice((17, 23, 31, 44, 58, 71))
    # Far ones first so nearer trees overlap them.
    for x in sorted(spots, key=lambda x: -abs(x - CX) % 7):
        if abs(x - (CX - 140)) < 24:
            continue
        if rng.random() < 0.68:
            pine(x, base(x) + 1, rng.randint(15, 31))
        else:
            round_tree(x, base(x) + 1, rng.randint(5, 8))

    # The cabin, with a wisp of smoke.
    cabin_x = CX - 152
    sprite(CABIN, cabin_x, base(cabin_x + 12) - len(CABIN) + 2)
    top = base(cabin_x + 12) - len(CABIN) + 2
    puffs = ((15, -2, ((0, 0),)), (16, -5, ((0, 0), (1, 0))), (17, -9, ((0, 0), (1, 0), (0, 1), (1, 1))), (20, -14, ((1, 0), (0, 1), (2, 1), (1, 2))))
    smoke = [(cabin_x + dx + ox, top + dy + oy) for dx, dy, puff in puffs for ox, oy in puff]
    for x, y in smoke:
        for hx in (-1, 0, 1):
            for hy in (-1, 0, 1):
                put(ink, x + hx, y + hy, 0)
                put(fill, x + hx, y + hy, 0)
    for x, y in smoke:
        put(ink, x, y, 0.6)

    # The mascot, its robot, and their toolbox on the middle hill.
    sprite(TOOLBOX, CX - 44, base(CX - 37) - len(TOOLBOX) + 2)
    key_x, key_y = CX - 24, base(CX - 10) - len(KEYCAP) + 2
    sprite(KEYCAP, key_x, key_y)
    # Its arms: one resting, one waving.
    line(ink, key_x - 1, key_y + 13, key_x - 3, key_y + 16)
    put(ink, key_x - 4, key_y + 16)
    line(ink, key_x + 28, key_y + 12, key_x + 31, key_y + 8)
    put(ink, key_x + 32, key_y + 8)
    put(ink, key_x + 31, key_y + 7)
    sprite(ROBOT, CX + 12, base(CX + 20) - len(ROBOT) + 2)
    sprite(SIGN, CX + 40, base(CX + 45) - len(SIGN) + 2)
    return key_x, key_y


def sky(ridge):
    open_sky = np.zeros((H, W), bool)
    for x in range(W):
        open_sky[: max(ridge[x] - 1, 0), x] = True

    def put_sky(layer, x, y, alpha):
        if 0 <= x < W and 0 <= y < H and open_sky[y, x]:
            layer[y, x] = max(layer[y, x], alpha)

    # Day: a sun going down behind the range, clouds, birds.
    sun_x, sun_y, r = CX + 118, 27, 10
    for y in range(sun_y - r - 6, sun_y + r + 7):
        for x in range(sun_x - r - 6, sun_x + r + 7):
            d = math.hypot(x - sun_x, y - sun_y)
            if abs(d - r) < 0.6:
                put_sky(day, x, y, 0.7)
            elif d < r and dithered(x, y, 0.3):
                put_sky(day, x, y, 0.4)
    for k in range(12):
        a = k * math.pi / 6
        for d in (r + 3, r + 4, r + 5)[: 3 if k % 2 == 0 else 2]:
            put_sky(day, round(sun_x + d * math.cos(a)), round(sun_y + d * math.sin(a)), 0.5)

    for cloud_x, cloud_y, puffs in ((CX - 190, 12, ((0, 0, 5), (7, -2, 6), (15, 0, 5), (22, 1, 4))), (CX - 60, 7, ((0, 0, 4), (6, -1, 5), (13, 1, 4))), (CX + 205, 10, ((0, 0, 4), (6, -2, 6), (14, -1, 5), (21, 1, 4)))):
        size_y, size_x = 20, 40
        shape = np.zeros((size_y, size_x), bool)
        for px, py, pr in puffs:
            for y in range(size_y):
                for x in range(size_x):
                    if (x - 8 - px) ** 2 + (y - 9 - py) ** 2 <= pr ** 2 and y <= 11:
                        shape[y, x] = True
        padded = np.pad(shape, 1)
        inside = padded[:-2, 1:-1] & padded[2:, 1:-1] & padded[1:-1, :-2] & padded[1:-1, 2:]
        for y in range(size_y):
            for x in range(size_x):
                if shape[y, x] and not inside[y, x]:
                    put_sky(day, cloud_x + x, cloud_y + y - 9, 0.5)

    for bird_x, bird_y, big in ((CX + 60, 16, True), (CX + 74, 11, False), (CX + 88, 19, False), (CX - 150, 22, False), (CX - 138, 17, True)):
        wing = ((0, 0), (1, 1), (2, 2), (3, 1), (4, 0)) if big else ((0, 0), (1, 1), (2, 0))
        for dx, dy in wing:
            put_sky(day, bird_x + dx, bird_y + dy, 0.75)

    # Night: a crescent moon and stars.
    moon_x, moon_y, r = CX - 112, 15, 8
    for y in range(moon_y - r, moon_y + r + 1):
        for x in range(moon_x - r, moon_x + r + 1):
            if math.hypot(x - moon_x, y - moon_y) <= r and math.hypot(x - moon_x - 4, y - moon_y + 2) > r - 0.5:
                put_sky(night, x, y, 0.9)
    for _ in range(210):
        x, y = rng.randint(0, W - 1), rng.randint(0, 58)
        if abs(x - moon_x) < 13 and abs(y - moon_y) < 13:
            continue
        put_sky(night, x, y, rng.choice((0.3, 0.3, 0.45, 0.45, 0.7)))
    for i in range(22):
        x, y = rng.randint(4, W - 5), rng.randint(3, 40)
        if abs(x - moon_x) < 15 and abs(y - moon_y) < 15:
            continue
        bright = twinkle_a if i % 2 else twinkle_b
        put_sky(bright, x, y, 1)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            put_sky(bright, x + dx, y + dy, 0.55)


far = mountains(peaks(14, 30, 36, 46, 34, 66), alpha=0.3, shade=0.22, snow=False)
near = mountains(peaks(24, 40, 48, 57, 30, 58), alpha=0.5, shade=0.55, snow=True)
rolling = hills()
ground = ground_line()
meadow(ground)
key_x, key_y = scenery(ground)
sky(np.minimum(np.minimum(far, near), rolling))

out_dir = sys.argv[1]
preview_dir = sys.argv[2] if len(sys.argv) > 2 else None
layers = {'ink': ink, 'fill': fill, 'day': day, 'night': night, 'twinkle_a': twinkle_a, 'twinkle_b': twinkle_b}

sheet = np.concatenate([layers[name] for name in LAYERS])
alpha = Image.fromarray(np.rint(sheet * 255).astype(np.uint8), 'L').resize((W * SCALE, H * len(LAYERS) * SCALE), Image.NEAREST)
rgba = Image.new('RGBA', alpha.size, (0, 0, 0, 0))
rgba.putalpha(alpha)
rgba.save(f'{out_dir}/footer.webp', 'WEBP', lossless=True, method=6)
print(f'footer: {W}x{H} drawn pixels, {len(LAYERS)} layers, sheet {alpha.width}x{alpha.height}')
print(f'eyes: top row at x {key_x + 8 - CX:+d} from the middle, y {key_y + 13}, 12 wide')

if preview_dir:
    def colour(value):
        return np.array([int(value[i:i + 2], 16) for i in (1, 3, 5)], np.float32)

    for theme, (bg, ink_c, accent, _) in THEMES.items():
        image = np.broadcast_to(colour(bg), (H, W, 3)).copy()
        for layer, c in ((fill, accent), (ink, ink_c), (day if theme == 'light' else np.maximum(night, np.maximum(twinkle_a, twinkle_b)), ink_c)):
            a = layer[..., None]
            image = image * (1 - a) + colour(c) * a
        Image.fromarray(np.rint(image).astype(np.uint8), 'RGB').resize((W * 2, H * 2), Image.NEAREST).save(f'{preview_dir}/footer-{theme}.png')
