#!/usr/bin/env python3
"""Draw every picture on the site, pixel by pixel.

The keycap mascot, the robot, the toolbox, one item per catalog category, the sky, and the land under
the hero, the page heads and the footer. Nothing is generated or traced: this file is the art. One
drawn pixel is one image pixel, the page scales it up with `image-rendering: pixelated`, and the files
stay tiny.

Characters and items keep their colours in both themes. The land and the clouds come in a day and a
night palette, so those are written twice.

Needs Python with Pillow and NumPy.

Usage: python3 scripts/art/pixel.py src/art [preview-dir]
"""
import math
import random
import sys

import numpy as np
from PIL import Image

# --- Palette ----------------------------------------------------------------------------------------

BASE = {
    '#': '#1b1d3a',  # outline
    'w': '#ffffff', 'l': '#e3e8f6', 'm': '#b9c1dc', 'd': '#7f88b0',
    'k': '#262a52', 'c': '#8fe9f5',
    'g': '#35b265', 'G': '#1f8a4c', 'h': '#86e3a4',
    'y': '#ffd24a', 'Y': '#e39a22',
    'r': '#f05a50', 'R': '#b93443', 'q': '#ff9187',
    'b': '#4a90e2', 'B': '#2f5fb3',
    'n': '#a9713f', 'N': '#734729',
    'p': '#ff9db0',
}
# The land: 1 far range, 2 its shade, 3 hills, 4 their shade, 5 grass, 6 grass shade, 7 earth, 8 earth shade,
# 9 stones, t leaves, T leaf shade, u trunk, s cloud, S cloud shade, o sun or moon, O its shade, x stars.
DAY = {'1': '#74bce6', '2': '#5fa9d6', '3': '#79cf74', '4': '#55b565', '5': '#4fb35a', '6': '#37944e', '7': '#a9713f', '8': '#8a5832',
       '9': '#c99463', 't': '#2f9a55', 'T': '#1f7a45', 'u': '#734729', 's': '#ffffff', 'S': '#d8eefb', 'o': '#ffd24a', 'O': '#f5b52e', 'x': '#ffffff', 'z': '#ffffff', 'e': '#7a4c2a'}
NIGHT = {'1': '#2b3174', '2': '#242a66', '3': '#24565f', '4': '#1c4552', '5': '#2a6b57', '6': '#1f5549', '7': '#4a3a4f', '8': '#3a2e42',
         '9': '#6a5768', 't': '#1d5a4d', 'T': '#164740', 'u': '#3a2e42', 's': '#39407f', 'S': '#2f3570', 'o': '#ffe7a3', 'O': '#e8c877', 'x': '#ffffff', 'z': '#7d84d6', 'e': '#31263a'}


def new(w, h):
    return np.full((h, w), '.', dtype='<U1')


def rows(*lines):
    width = max(map(len, lines))
    return np.array([list(line.ljust(width, '.')) for line in lines], dtype='<U1')


def paste(canvas, art, x, y):
    h, w = art.shape
    for j in range(h):
        for i in range(w):
            if art[j, i] != '.' and 0 <= y + j < canvas.shape[0] and 0 <= x + i < canvas.shape[1]:
                canvas[y + j, x + i] = art[j, i]


def rect(canvas, x, y, w, h, c):
    canvas[max(y, 0):y + h, max(x, 0):x + w] = c


def block(w, h, corner, fill):
    """A box with stepped corners. `corner` lists how far each row from the edge is cut in: (3, 1, 1)."""
    art = new(w, h)
    for y in range(h):
        cut = 0
        for edge in (y, h - 1 - y):
            if edge < len(corner):
                cut = max(cut, corner[edge])
        art[y, cut:w - cut] = fill
    return art


def outlined(art, c='#'):
    """The same shape with a one-pixel outline around it, on a canvas one pixel larger each way."""
    solid = np.pad(art != '.', 1)
    grown = solid.copy()
    grown[1:] |= solid[:-1]
    grown[:-1] |= solid[1:]
    grown[:, 1:] |= solid[:, :-1]
    grown[:, :-1] |= solid[:, 1:]
    out = np.pad(art, 1, constant_values='.')
    out[grown & ~solid] = c
    return out


# --- Items, one per category, 16 x 16 ------------------------------------------------------------------

ITEMS = {
    # A magnifying glass.
    'auditors': rows(
        '....#####.......',
        '..##wwwcc##.....',
        '.#wwccccccc#....',
        '.#wccccccccc#...',
        '#wwccccccccc#...',
        '#wcccccccccc#...',
        '#wcccccccccc#...',
        '#ccccccccccc#...',
        '#cccccccccwc#...',
        '.#cccccccwc#....',
        '.#ccccccwcc##...',
        '..##ccccc##Yy#..',
        '....#####.#YYy#.',
        '...........#YYy#',
        '............#YY#',
        '.............##.',
    ),
    # A wrench.
    'tools': rows(
        '...........##...',
        '.........##l#...',
        '........#wl#....',
        '........#wl#..#.',
        '........#wll##l#',
        '........#wlllll#',
        '.......#wllllm#.',
        '......#wllmmm#..',
        '.....#wllm###...',
        '....#wllm#......',
        '...#wllm#.......',
        '..#wllm#........',
        '.#wl#m#.........',
        '.#l##m#.........',
        '.#llm#..........',
        '..###...........',
    ),
    # A spell book: a skill is something an agent learns by reading.
    'skills': rows(
        '..############..',
        '.#bbbbbbbbbbbB#.',
        '#Bbbbbbbbbbbbb#.',
        '#Bbbbbbyybbbbb#.',
        '#Bbbbbbyybbbbb#.',
        '#Bbbyyyyyyyybb#.',
        '#Bbbbyyyyyybbb#.',
        '#Bbbbbyyyybbbb#.',
        '#Bbbbyyyyyybbb#.',
        '#Bbbbyybbyybbb#.',
        '#Bbbbbbbbbbbbb#.',
        '#Bbbbbbbbbbbbb#.',
        '#B#############.',
        '#Bwwwwwwwwwww#..',
        '.#Bllllllllll#..',
        '..############..',
    ),
    # A little computer.
    'apps': rows(
        '.##############.',
        '#wwwwwwwwwwwwwl#',
        '#w############l#',
        '#w#kkkkkkkkkk#l#',
        '#w#kcckkkkkkk#l#',
        '#w#kkcckkkkkk#l#',
        '#w#kcckkkkkkk#l#',
        '#w#kkkkcccckk#l#',
        '#w#kkkkkkkkkk#l#',
        '#w############l#',
        '#wlllllllllgrlm#',
        '.##############.',
        '....#mmmmmm#....',
        '..############..',
        '.#llllllllllmm#.',
        '.##############.',
    ),
    # A flask, mid-experiment.
    'demos': rows(
        '.....######.....',
        '.....#wwll#.....',
        '......#wl#......',
        '......#wl#......',
        '......#wl#......',
        '......#wl#......',
        '.....#wwll#.....',
        '....#wwlwll#....',
        '....#wwllll#....',
        '...#rrrrqqrr#...',
        '..#rrqrrrrrrr#..',
        '..#rrrrrrqrrR#..',
        '.#rrrrqrrrrrRR#.',
        '.#rrrrrrrrrRRR#.',
        '.#RRRRRRRRRRRR#.',
        '..############..',
    ),
}


# --- The keycap ----------------------------------------------------------------------------------------

def keycap(blink=False, talk=False, arm='point'):
    """60 x 62: the ctrl key on legs. It does the talking."""
    c = new(60, 62)
    body = block(46, 40, (5, 3, 2, 1, 1), 'w')
    # A keycap flares: each side widens on the way down.
    flared = new(50, 42)
    for y in range(42):
        grow = min(4, y // 9)
        cut = {0: 5, 1: 3, 2: 2, 3: 1, 4: 1}.get(y, 0)
        low = {41: 4, 40: 2, 39: 1}.get(y, 0)
        flared[y, 4 - grow + cut + low:46 + grow - cut - low] = 'w'
    del body
    # Light from the left: the right side and the bottom fall into shade.
    for y in range(42):
        xs = np.flatnonzero(flared[y] != '.')
        flared[y, xs[-5:]] = 'm'
        flared[y, xs[-9:-5]] = 'l'
        if y >= 36:
            flared[y, xs] = np.where(np.isin(flared[y, xs], ['w', 'l']), 'l' if y < 39 else 'm', 'm')
    paste(c, outlined(flared), 4, 2)
    # The dish on top, with its legend.
    dish = block(34, 20, (3, 1, 1), 'g')
    dish[1, 3:31] = 'h'
    dish[2, 1:4] = 'h'
    dish[3:9, 1] = 'h'
    dish[17:19, 2:32] = np.where(dish[17:19, 2:32] != '.', 'G', '.')
    dish[3:18, 32] = 'G'
    paste(c, outlined(dish), 12, 5)
    for i in range(7):
        rect(c, 29 - i, 11 + i - (i == 6), 3, 3, 'w')
        rect(c, 29 + i, 11 + i - (i == 6), 3, 3, 'w')
    # Face.
    for x in (20, 38):
        if blink:
            rect(c, x, 33, 3, 1, '#')
        else:
            rect(c, x, 31, 3, 4, '#')
            c[31, x] = 'w'
    rect(c, 16, 35, 3, 2, 'p')
    rect(c, 42, 35, 3, 2, 'p')
    if talk:
        rect(c, 28, 35, 5, 4, '#')
        rect(c, 29, 37, 3, 1, 'r')
    else:
        c[35, 27] = c[35, 33] = '#'
        rect(c, 28, 36, 5, 1, '#')
    # Legs and red sneakers.
    for x in (18, 37):
        leg = new(5, 9)
        leg[:, :] = 'w'
        leg[:, 3:] = 'l'
        paste(c, outlined(leg), x, 45)
    paste(c, rows('...######.', '..#rrrrqr#', '.#rrrrrrr#', '#wwwwwwww#', '##########'), 13, 54)
    paste(c, rows('.######...', '#rqrrrr#..', '#rrrrrrr#.', '#wwwwwwww#', '##########'), 38, 54)
    # Arms: the left one on its hip, the right one out toward what it is saying.
    paste(c, rows('..##', '.#w#', '#ww#', '#w#.', '#ww#', '.#ww', '..##'), 1, 31)
    if arm == 'point':
        paste(c, rows('.......####', '..####.#ww#', '##www###ww#', 'wwwwwwwwww#', '##wwwwwww#.', '..#######..'), 49, 28)
    else:
        paste(c, rows('......###', '.....#ww#', '....#www#', '...#www#.', '###www#..', 'wwwww#...', '##w##....', '..#......'), 50, 24)
    return c


# --- The robot -------------------------------------------------------------------------------------------

def robot(blink=False, happy=False, lost=False):
    """44 x 54: the visitor's agent."""
    c = new(44, 54)
    # Antenna.
    paste(c, rows('.###.', '#qrr#', '#rrR#', '.###.') if not happy else rows('.###.', '#hgg#', '#ggG#', '.###.'), 20, 0)
    rect(c, 22, 4, 1, 3, 'd')
    # Head.
    head = block(30, 20, (3, 1, 1), 'b')
    head[0:2] = np.where(head[0:2] != '.', 'c', '.')
    head[17:] = np.where(head[17:] != '.', 'B', '.')
    head[3:17, 28:] = 'B'
    paste(c, outlined(head), 6, 7)
    for x in (3, 37):
        paste(c, outlined(rows('yy', 'yy', 'yY', 'YY', 'YY')), x, 14)
    screen = block(24, 12, (1,), 'k')
    paste(c, outlined(screen), 9, 11)
    if lost:
        paste(c, rows('.cccc.', 'cc..cc', '....cc', '...cc.', '..cc..', '......', '..cc..'), 19, 13)
    else:
        for x in (15, 26):
            if happy:
                paste(c, rows('.cc.', 'c..c'), x - 1, 15)
            elif blink:
                rect(c, x - 1, 17, 4, 1, 'c')
            else:
                rect(c, x, 15, 2, 4, 'c')
        paste(c, rows('cccccc', '.cccc.') if happy else rows('c....c', '.cccc.'), 19, 19)
    # Neck and torso.
    rect(c, 18, 28, 8, 2, '#')
    torso = block(20, 13, (1,), 'b')
    torso[:, 17:] = np.where(torso[:, 17:] != '.', 'B', '.')
    torso[11:] = np.where(torso[11:] != '.', 'B', '.')
    paste(c, outlined(torso), 11, 29)
    paste(c, outlined(rows('llllllll', 'lgglyylr', 'llllllll')), 16, 32)
    # Arms.
    if happy:
        paste(c, rows('.###...', '#yyy#..', '#yyy#..', '.#bb#..', '..#bb#.', '...#bb#', '....###'), 4, 24)
        paste(c, rows('...###.', '..#yyy#', '..#yyy#', '..#bb#.', '.#Bb#..', '#Bb#...', '###....'), 32, 24)
    else:
        paste(c, rows('..###', '.#bb#', '#bb#.', '#bb#.', '#bb#.', '#yyy#', '#yYy#', '.###.'), 7, 31)
        paste(c, rows('###..', '#Bb#.', '.#Bb#', '.#Bb#', '.#Bb#', '#yyy#', '#yYy#', '.###.'), 32, 31)
    # Legs.
    for x in (14, 23):
        rect(c, x + 1, 44, 5, 3, 'd')
        rect(c, x, 44, 1, 3, '#')
        rect(c, x + 6, 44, 1, 3, '#')
    paste(c, rows('.#######.', '#yyyyyyy#', '#yyyyyyy#', '#YYYYYYY#', '#########'), 11, 47)
    paste(c, rows('.#######.', '#yyyyyyy#', '#yyyyyyy#', '#YYYYYYY#', '#########'), 23, 47)
    return c


# --- The toolbox -------------------------------------------------------------------------------------------

def toolbox(full=True):
    """46 x 40, lid up. `full` has the tools in it; without them they have just been handed over."""
    c = new(46, 40)
    lid = block(42, 12, (2, 1), 'R')
    lid[0] = np.where(lid[0] != '.', 'r', '.')
    paste(c, outlined(lid), 1, 6)
    rect(c, 5, 10, 36, 9, 'k')
    if full:
        paste(c, ITEMS['auditors'], 4, 4)
        paste(c, ITEMS['tools'], 26, 2)
        paste(c, rows('########', '#wwwwww#', '#wdddww#', '#wwwwww#', '#wddddw#', '#wwwwww#', '#wdddww#', '#wwwwww#', '#wwwwww#', '#wwwwww#'), 18, 9)
    box = block(44, 19, (1,), 'r')
    box[0] = np.where(box[0] != '.', 'q', '.')
    box[1:18, 0] = 'q'
    box[16:] = np.where(box[16:] != '.', 'R', '.')
    box[1:18, 41:] = 'R'
    paste(c, outlined(box), 0, 19)
    rect(c, 1, 25, 44, 1, 'R')
    paste(c, outlined(rows('yyyyyy', 'yy##yy', 'yy##yy', 'YYYYYY')), 19, 23)
    return c


# --- Sky and land -----------------------------------------------------------------------------------------

def cloud(puffs, w, h):
    c = new(w, h)
    for y in range(h):
        for x in range(w):
            for px, py, r in puffs:
                if (x - px) ** 2 + ((y - py) * 1.1) ** 2 <= r * r and y < h - 1:
                    c[y, x] = 's'
    for x in range(w):
        ys = np.flatnonzero(c[:, x] == 's')
        if len(ys):
            c[ys[-2:], x] = 'S'
            if len(ys) > 8:
                c[ys[-3], x] = 'S' if x % 2 else 's'
    return c


def disc(r, moon=False):
    c = new(2 * r + 1, 2 * r + 1)
    for y in range(2 * r + 1):
        for x in range(2 * r + 1):
            d = math.hypot(x - r, y - r)
            if d <= r + 0.3:
                c[y, x] = 'O' if math.hypot(x - r + 3, y - r + 3) > r + 0.3 else 'o'
    if moon:
        for x, y, s in ((5, 5, 3), (11, 9, 2), (7, 12, 2)):
            rect(c, x, y, s, s, 'O')
    return c


W = 720


def stars():
    """A 180 x 90 tile of night sky."""
    rng = random.Random(3)
    c = new(180, 90)
    for _ in range(26):
        c[rng.randrange(90), rng.randrange(180)] = 'x' if rng.random() < 0.5 else 'z'
    for x, y in ((22, 14), (96, 40), (150, 70), (60, 76)):
        paste(c, rows('.z.', 'zxz', '.z.'), x, y)
    return c


def stones():
    """A 96 x 64 tile of what is in the earth: a shade darker than it, so words stay readable on top."""
    rng = random.Random(11)
    c = new(96, 64)
    for _ in range(17):
        x, y, w = rng.randrange(90), rng.randrange(60), rng.choice((2, 3, 4))
        rect(c, x, y, w, 1, 'e')
        if w == 4:
            rect(c, x + 1, y + 1, w - 1, 1, 'e')
    return c


def edge():
    """Where the earth stops and the page goes on: a ragged strip 720 wide."""
    c = new(W, 6)
    for x in range(W):
        c[:3 + (x // 3 * 5 % 7 > 3) * 2 + (x // 5 * 3 % 5 > 2), x] = '8'
    return c


def ranges(c, rng, top, floor):
    """Mountains, drawn back to front: a lit side, a shaded side, and snow on the peaks."""
    peaks, x = [], -10
    while x < W + 20:
        peaks.append((x, top + rng.randint(0, 13), rng.uniform(1.15, 1.6)))
        x += rng.randint(24, 46)
    rng.shuffle(peaks)
    for px, py, run in sorted(peaks, key=lambda p: p[1]):
        for y in range(py, floor):
            down = y - py
            half = int(down * run + (down // 3 % 2)) + 1
            split = px + down // 4 + (down // 3 % 2) * 2
            snow = 5 + py % 3
            for i in range(px - half, px + half + 1):
                if 0 <= i < W:
                    white = down < snow + (i // 2 * 3 % 4)
                    c[y, i] = ('s' if white else '1') if i <= split else ('S' if white else '2')


def land(seed, range_top, hill_top, ground, earth, trees):
    """A strip of country W pixels wide: the ground line is at row `ground`, with `earth` rows below it."""
    rng = random.Random(seed)
    h = ground + earth
    c = new(W, h)

    def wave(parts, base):
        return np.array([round(base + sum(a * math.sin(2 * math.pi * k * x / W + p) for a, k, p in parts)) for x in range(W)])

    if range_top is not None:
        ranges(c, rng, range_top, ground)
    hills = wave(((4, 3, 0.4), (3, 7, 1.9), (2, 13, 0.7)), hill_top)
    for x in range(W):
        c[hills[x]:, x] = '4'
        c[hills[x]:hills[x] + 3, x] = '3'
        if x % 2 == 0:
            c[hills[x] + 3, x] = '3'
    line = wave(((0.8, 4, 0.2), (0.6, 9, 2.0)), ground)

    def tree(x, size):
        base = line[x] + 1
        if rng.random() < 0.6:
            for row in range(size):
                tier = max(3, size // 3)
                half = 1 + (row % tier) * (size // 3 + 1) // tier + row // 5
                for dx in range(-half, half + 1):
                    if 0 <= x + dx < W and base - size - 3 + row >= 0:
                        c[base - size - 3 + row, x + dx] = 'T' if dx > half // 3 else 't'
            rect(c, x - 1, base - 3, 2, 3, 'u')
        else:
            r = size // 3 + 1
            for y in range(-r, r + 1):
                for dx in range(-r, r + 1):
                    if dx * dx + y * y <= r * r + 1 and 0 <= x + dx < W:
                        c[base - 4 - r + y, x + dx] = 'T' if dx + y > r // 2 else 't'
            rect(c, x - 1, base - 4, 2, 4, 'u')

    for x, size in trees(rng):
        tree(x, size)
    for x in range(W):
        y = line[x]
        c[y:y + 5, x] = '5'
        c[y + 3 + (x * 7 % 5 > 2):y + 6, x] = '6'
        bottom = h - (x // 3 * 5 % 7 > 3) * 2 - (x // 5 * 3 % 5 > 2)
        c[y + 6:bottom, x] = '7'
        c[max(y + 6, bottom - 3 - (x // 4 * 3 % 4)):bottom, x] = '8'
        c[bottom:, x] = '.'
    # Blades above the line, stones in the earth, daisies in the grass.
    for _ in range(170):
        x = rng.randint(1, W - 4)
        c[line[x] - 1, x] = c[line[x] - 1, x + 2] = '5'
        if rng.random() < 0.4:
            c[line[x] - 2, x] = '5'
    for _ in range(60):
        x, y = rng.randint(2, W - 6), ground + rng.randint(8, max(9, earth - 6))
        if c[y, x] == '7' and c[min(y + 1, h - 1), x + 2] == '7':
            rect(c, x, y, rng.choice((2, 3)), 1, '9')
    for _ in range(46):
        x = rng.randint(3, W - 6)
        y = line[x] - 2
        if c[y, x] in '34.12':
            c[y + 1, x] = '6'
            paste(c, rows('.w.', 'wyw', '.w.'), x - 1, y - 2)
    return c, line


# --- Seen from far away: the footer ------------------------------------------------------------------------

# The mascot in 16 x 16. It is also the logo and the favicon.
KEY = rows(
    '..############..',
    '.#wwwwwwwwwwww#.',
    '#wwhhhhhhhhhhww#',
    '#whggggggggggGl#',
    '#whggggwwggggGl#',
    '#whgggwwwwgggGl#',
    '#whggwwggwwggGl#',
    '#whgwwggggwwgGl#',
    '#whggggggggggGl#',
    '#wGGGGGGGGGGGGl#',
    '#wwwwwwwwwwwwll#',
    '#www#wwwwww#wll#',
    '#wwwww####wwwll#',
    '#llllllllllllmm#',
    '.#mmmmmmmmmmmm#.',
    '..############..',
)
SMALL_KEYCAP = np.vstack([KEY, rows('...#w#....#w#...', '...#w#....#w#...', '..#rr#....#rr#..', '..####....####..')])
SMALL_ROBOT = rows(
    '......rr......',
    '......dd......',
    '.############.',
    '#cccccccccccc#',
    '#b##########B#',
    '#b#kckkkkck#B#',
    '#b#kckkkkck#B#',
    '#b#kkkcckkk#B#',
    '#b##########B#',
    '.############.',
    '...#bbbbBB#...',
    '.###bgyrBB###.',
    '#bb#bbbbBB#BB#',
    '#yy#bbbbBB#yy#',
    '.###########..',
    '...#dd##dd#...',
    '..#yyy##yyy#..',
    '..####..####..',
)


def cabin():
    c = new(21, 21)
    roof = rows(
        '..............####...', '..............#nn#...', '.........#....#nn#...', '........#r#...#nn#...', '.......#rrr#..#nn#...', '......#rqrrr#.#nn#...',
        '.....#rqrrrrr##nn#...', '....#rqrrrrrrr#n#....', '...#rqrrrrrrrrr#.....', '..#rrrrrrrrrrrrr#....', '.#RRRRRRRRRRRRRRR#...', '.#################...')
    paste(c, roof, 1, 0)
    wall = block(15, 9, (), 'l')
    wall[:, 12:] = 'm'
    paste(c, outlined(wall), 2, 10)
    paste(c, rows('####', '#nN#', '#nN#', '#ny#', '#nN#', '#nN#'), 4, 14)
    paste(c, rows('######', '#yy#y#', '######', '#yy#y#', '######'), 11, 13)
    return c


def signpost():
    return rows('#############', '#nnnnnnnnnnn#', '#nwwnwnwwnwn#', '#nnnnnnnnnnn#', '#nwnwwnwnwwn#', '#NNNNNNNNNNN#', '#############', '.....#N#.....', '.....#N#.....',
                '.....#N#.....', '.....#N#.....', '.....#N#.....')


# --- Output ---------------------------------------------------------------------------------------------------

def image(art, palette):
    table = {k: (0, 0, 0, 0) for k in '.'}
    table.update({k: tuple(int(v[i:i + 2], 16) for i in (1, 3, 5)) + (255,) for k, v in {**BASE, **palette}.items()})
    data = np.zeros((*art.shape, 4), np.uint8)
    for key in np.unique(art):
        data[art == key] = table[str(key)]
    return Image.fromarray(data, 'RGBA')


def sheet(frames):
    """Frames side by side, for a CSS `steps()` animation or a class that picks one."""
    h, w = max(f.shape[0] for f in frames), max(f.shape[1] for f in frames)
    out = new(w * len(frames), h)
    for i, frame in enumerate(frames):
        paste(out, frame, i * w, h - frame.shape[0])
    return out


def main():
    out, preview = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None
    near, _ = land(4, None, 22, 30, 16, lambda rng: [(x, rng.randint(9, 15)) for x in (18, 31, 72, 96, 150, 163, 548, 561, 590, 634, 652, 700)])
    hero, _ = land(21, 6, 42, 52, 16, lambda rng: [(x, rng.randint(9, 17)) for x in (12, 26, 70, 118, 131, 178, 545, 566, 600, 648, 662, 704)])
    far, line = land(9, 6, 40, 52, 16, lambda rng: [(x, rng.randint(9, 17)) for x in (14, 30, 41, 78, 101, 128, 176, 212, 262, 272, 470, 484, 511, 560, 603, 640, 652, 690)])
    for art, x in ((cabin(), 232), (SMALL_KEYCAP, 330), (SMALL_ROBOT, 352), (signpost(), 398)):
        paste(far, art, x, line[x + art.shape[1] // 2] + 2 - art.shape[0])

    # Name -> art, and whether it is drawn once, in both palettes, or in the night one only.
    pictures = {
        'keycap': (sheet([keycap(), keycap(blink=True), keycap(talk=True)]), 'once'),
        'robot': (sheet([robot(), robot(blink=True), robot(happy=True), robot(lost=True)]), 'once'),
        'toolbox': (sheet([toolbox(), toolbox(full=False)]), 'once'),
        'items': (sheet([ITEMS[k] for k in ('auditors', 'tools', 'skills', 'apps', 'demos')]), 'once'),
        'sun': (disc(9), 'once'),
        'moon': (disc(9, moon=True), 'night'),
        'stars': (stars(), 'night'),
        'cloud-a': (cloud(((9, 11, 7), (19, 8, 8), (30, 9, 8), (40, 12, 6)), 48, 17), 'both'),
        'cloud-b': (cloud(((7, 8, 5), (15, 6, 6), (23, 9, 5)), 30, 13), 'both'),
        'land': (near, 'both'),
        'hero': (hero, 'both'),
        'footer': (far, 'both'),
        'stones': (stones(), 'both'),
        'edge': (edge(), 'both'),
    }
    for name, (art, themes) in pictures.items():
        # The footer stands on the page, not on the sky, and white snow would vanish there.
        day = {**DAY, 's': '#cbe7f9', 'S': '#a9d5f1'} if name == 'footer' else DAY
        for suffix, palette in {'once': [('', DAY)], 'night': [('', NIGHT)], 'both': [('-day', day), ('-night', NIGHT)]}[themes]:
            picture = image(art, palette)
            picture.save(f'{out}/{name}{suffix}.webp', 'WEBP', lossless=True, method=6)
            if preview:
                back = Image.new('RGBA', picture.size, '#1c2052' if palette is NIGHT else '#8fd0f5')
                back.alpha_composite(picture)
                back.resize((picture.width * 4, picture.height * 4), Image.NEAREST).convert('RGB').save(f'{preview}/{name}{suffix}.png')
        print(f'{name}: {art.shape[1]}x{art.shape[0]}')

    # The logo as SVG: one path per colour, a square per pixel run.
    paths = {}
    for y, row in enumerate(KEY):
        x = 0
        while x < len(row):
            run = 1
            while x + run < len(row) and row[x + run] == row[x]:
                run += 1
            if row[x] != '.':
                paths.setdefault(str(row[x]), []).append(f'M{x} {y}h{run}v1h-{run}z')
            x += run
    body = ''.join(f'<path fill="{BASE[key]}" d="{"".join(parts)}"/>' for key, parts in paths.items())
    with open(f'{out}/logo.svg', 'w') as handle:
        handle.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">{body}</svg>\n')


if __name__ == '__main__':
    main()
