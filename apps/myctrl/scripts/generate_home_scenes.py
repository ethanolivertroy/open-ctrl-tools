"""Render the homepage motion sheets. Run with Python, NumPy and Pillow."""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

OUTPUT = Path(__file__).resolve().parents[1] / "public/img/motion"
COLUMNS, ROWS = 8, 9
TAU = 2 * np.pi


def noise(x, y, seed):
    """Smooth value noise with a repeatable lattice."""
    ix, iy = np.floor(x), np.floor(y)
    fx, fy = x - ix, y - iy
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)

    def lattice(dx, dy):
        value = np.sin((ix + dx) * 127.1 + (iy + dy) * 311.7 + seed * 17.13) * 43758.5453
        return value - np.floor(value)

    top = (1 - fx) * lattice(0, 0) + fx * lattice(1, 0)
    bottom = (1 - fx) * lattice(0, 1) + fx * lattice(1, 1)
    return top * (1 - fy) + bottom * fy


def clouds(x, y, seed):
    return (.56 * noise(x, y, seed) + .29 * noise(2 * x + 4, 2 * y - 5, seed + 1)
            + .15 * noise(4.1 * x, 4.1 * y, seed + 2))


def rotate(x, y, angle):
    c, s = np.cos(angle), np.sin(angle)
    return c * x + s * y, -s * x + c * y


def coords(x, y, center, size):
    height, width = x.shape
    return (x - width * center[0]) / size, (y - height * center[1]) / size


def nebula(x, y, portrait):
    height, width = x.shape
    center = (.58, .83) if portrait else (.78, .565)
    u, v = rotate(*coords(x, y, center, width * .81 if portrait else height * .85), -.66)
    coarse = clouds(2.75 * u - 2, 2.75 * v + 9, 14)
    envelope = np.exp(-((u + .015) / .77) ** 4)
    spine = .23 * np.sin(4.6 * u + .7) + .093 * np.sin(9.5 * u - .5) + .09 * u

    def frame(t):
        # Ridges travel along the sheet. Adjacent filaments lag each other and curl apart.
        eddy = clouds(4.3 * u + 4 * coarse + .76 * np.cos(t),
                      4.3 * v + 1.8 * coarse + .56 * np.sin(t), 37)
        grain = clouds(11 * u + 2.8 * eddy, 11 * v + 2 * coarse + .48 * np.sin(t), 32)
        wave = .090 * np.sin(8 * u - t + 3 * coarse) + .038 * np.sin(17 * u - 2 * t)
        distance = v - spine - wave + .25 * (coarse - .5) + .13 * (eddy - .5)
        width = .087 + .062 * np.sin(4 * u + 1.7 - t) + .045 * eddy
        vapor = np.exp(-(distance / (1.5 * width)) ** 2) * (.09 + .34 * eddy)
        for i, offset in enumerate([-.99, -.66, -.39, .47, .73, 1.0]):
            fold = width * (offset + .24 * np.sin(10 * u - t + i * 1.14))
            filament = np.exp(-abs(distance - fold + .025 * (grain - .5)) / (.010 + .020 * eddy))
            knot = .61 + .39 * np.cos(15 * u - 2 * t + 3.1 * eddy + .72 * i)
            vapor += (.42 if i in (0, 5) else .22) * filament * knot
        return envelope * vapor
    return frame


def moon(x, y, portrait):
    height = x.shape[0]
    x, y = coords(x, y, (1.03, 1.445) if portrait else (.994, 1.07),
                  height * (.75 if portrait else .91))
    radius = np.hypot(x, y)
    z = np.sqrt(np.maximum(0, 1 - radius ** 2))
    lon = np.arctan2(x, np.maximum(.001, z))
    lat = np.arcsin(np.clip(y, -.9999, .9999))
    # Bake crater topography once. Libration changes which longitude is visible,
    # while grazing light moves across the relief independently of the limb.
    size = 800
    row, col = np.mgrid[:size, :size]
    u, v = col * 4 / size - 2, row * 2 / size - 1.65
    ground = .012 * clouds(15 * u, 15 * v, 4) + .006 * noise(55 * u, 55 * v, 7)
    albedo = .47 + .29 * clouds(3 * u, 3 * v, 27)
    craters = [(-.53, -.74, .17), (-.15, -.48, .255), (.45, -.74, .13)]
    rng = np.random.default_rng(231)
    for r, count in [(.095, 44), (.046, 160), (.018, 340)]:
        craters.extend(zip(rng.uniform(-2, 2, count), rng.uniform(-1.65, .35, count), r * rng.uniform(.5, 1.2, count)))
    for a, b, r in craters:
        horizontal = max(.25, np.cos(b))
        left, right = np.clip(((np.array([a - 1.6*r/horizontal, a + 1.6*r/horizontal]) + 2) * size / 4).astype(int), 0, size)
        top, bottom = np.clip(((np.array([b - 1.6*r, b + 1.6*r]) + 1.65) * size / 2).astype(int), 0, size)
        patch = np.s_[top:bottom, left:right]
        xx, yy = (u[patch] - a) * horizontal / r, (v[patch] - b) / r
        angle = np.arctan2(yy, xx)
        d = np.hypot(xx, yy) * (1 + .027 * np.sin(7 * angle + a * 11))
        ground[patch] += r * (.20 * np.exp(-((d - 1) / .15) ** 2) - .27 * np.exp(-(d / .80) ** 4))
    dy, dx = np.gradient(ground, 2 / size, 4 / size)
    rows = np.clip(((lat + 1.65) * size / 2).astype(int), 0, size - 1)

    def frame(t):
        columns = np.clip(((lon + .205 * np.sin(t) + 2) * size / 4).astype(int), 0, size - 1)
        sun = -.95 + .62 * np.sin(t - .45)
        light = np.maximum(0, x * np.sin(sun) - .58 * y + z * (.20 + .45 * np.cos(t)))
        relief = -.29 * dx[rows, columns] * np.sin(sun) + (.18 + .14 * np.cos(t)) * dy[rows, columns]
        return (radius <= 1) * ((albedo[rows, columns] + relief) * (.08 + .93 * light))
    return frame


def galaxy(x, y, portrait):
    height, width = x.shape
    center = (.61, .785) if portrait else (.775, .546)
    u, v = rotate(*coords(x, y, center, width * .49 if portrait else height * .485), -.51)
    v /= .70
    radius, angle = np.hypot(u, v), np.arctan2(v, u)
    twist = 4.05 * np.log1p(3.15 * radius)
    core = .82 * np.exp(-(radius / .16) ** 1.28)
    disk = .16 * np.exp(-(radius / .84) ** 2)
    envelope = np.minimum(1, radius * 4) * np.exp(-((radius - .51) / .56) ** 2)

    def frame(t):
        du, dv = rotate(u, v, t)
        gas = clouds(5 * du, 5 * dv, 4)
        lane = 2 * (angle - twist) - t + 1.65 * (gas - .5)
        arms = (.5 + .5 * np.cos(lane)) ** 4.2
        knots = .40 + .40 * gas + .21 * noise(26 * du, 26 * dv, 11)
        return core + disk + envelope * (arms * knots + .10 * (.5 + .5 * np.cos(2 * lane - .6)) ** 7)
    return frame


def rings(x, y, portrait):
    height, width = x.shape
    center = (.65, .815) if portrait else (.782, .537)
    x, y = coords(x, y, center, width * .208 if portrait else height * .203)
    u, v = rotate(x, y, -.31)
    radius = np.hypot(x, y)
    planet = radius <= 1
    z = np.sqrt(np.maximum(0, 1 - radius ** 2))
    longitude = np.arctan2(u, np.maximum(.001, z))
    ring = np.hypot(u, v / .286)
    visible = (ring > 1.18) & (ring < 2.24) & (~planet | (v > 0))
    density = np.interp(ring, [1.18, 1.37, 1.55, 1.85, 1.89, 1.94, 2.1, 2.24],
                        [.05, .20, .64, .85, .06, .1, .67, .05])
    density += .07 * np.cos(157 * ring) + .035 * np.sin(245 * ring)
    diffuse = np.clip(-.70 * x - .55 * y + .43 * z, 0, 1)
    ring_shadow = (np.hypot(u - .09, (v - .108) / .30) > 1.18) & (ring < 2.09) & (v > .04)

    def frame(t):
        wind = .13 * np.sin(2 * longitude - t + 4 * v) + .045 * np.sin(5 * longitude + 2 * t)
        latitude = -.13 * u + .86 * v + .19 * z + wind
        belts = .12 * np.sin(29 * latitude) + .05 * np.sin(66 * latitude)
        globe = (.16 + .57 * diffuse ** .7 + belts * (.4 + .8 * diffuse)) * np.where(ring_shadow, .56, 1)
        # A moon transits in front and is occulted by the globe on the far side.
        orbit = t + .76
        mx, my = 1.86 * np.cos(orbit), .43 * np.sin(orbit)
        if np.sin(orbit) > 0:
            globe *= 1 - .86 * np.exp(-((u - mx - .09) ** 2 + (v - my - .06) ** 2) / .014)
        result = np.where(visible, density, np.where(planet, globe, 0))
        sx, sy = (u - mx) / .117, (v - my) / .117
        moon_disk = (sx * sx + sy * sy < 1) & (~planet | (np.sin(orbit) > 0))
        return np.where(moon_disk, .38 + .49 * np.clip(-.6 * sx - .4 * sy + .48, 0, 1), result)
    return frame


def horizon(x, y, portrait):
    height, width = x.shape
    u, v = x / width, y / height
    bend = u - .56
    altitude = .746 + (.34 * bend ** 2 + .11 * bend) * width / height - v
    rim = np.exp(-abs(altitude) * 205)
    cloud = clouds(9 * u, 16 * v, 18)

    def frame(t):
        sunrise = (.67 if portrait else .72) + .22 * np.sin(t)
        glow = np.exp(-((u - sunrise) * (3.2 if portrait else 5.6)) ** 2)
        air = np.exp(-abs(altitude) * 11) * (.14 + .64 * glow)
        height = .067 + .039 * np.sin(10 * u - t) + .022 * np.cos(19 * u - 2 * t + cloud)
        curtain = np.exp(-((altitude - height) / .041) ** 2)
        rays = (.5 + .5 * np.cos(44 * u - 2 * t + 8 * cloud)) ** 3
        aurora = curtain * (.14 + .39 * rays) * np.exp(-((u - .65) / .43) ** 2)
        return np.where(altitude > 0, air + aurora + .02 * cloud, .35 * np.exp(-abs(altitude) * 75)) + rim * (.26 + .35 * glow)
    return frame


SCENES = {"nebula-veil": nebula, "lunar-relief": moon, "whirlpool": galaxy,
          "ring-shadow": rings, "orbital-horizon": horizon}


def render(task):
    scene, portrait = task
    width, height = (160, 346) if portrait else (400, 250)
    y, x = np.mgrid[:height, :width]
    draw = SCENES[scene](x, y, portrait)
    rng = np.random.default_rng(911)
    stars = np.where(rng.random(x.shape) > .9991, rng.uniform(.18, .64, x.shape), 0)
    bayer = np.array([[0]])
    for _ in range(3):
        bayer = np.block([[4*bayer, 4*bayer+2], [4*bayer+3, 4*bayer+1]])
    threshold = (bayer[y % 8, x % 8] + .5) / 64
    if scene == "nebula-veil":
        threshold = .60 * rng.random(x.shape) + .40 * threshold
    if scene == "lunar-relief":
        yy, xx = np.mgrid[:6, :6]
        dot = np.cos((xx + .2) * TAU / 6) + np.cos((yy + .3) * TAU / 6)
        screen = np.argsort(np.argsort(dot.ravel())).reshape(6, 6)
        threshold = (screen[(y + x // 6) % 6, x % 6] + .5) / 36
    sheet = Image.new("L", (width * COLUMNS, height * ROWS))
    for index in range(COLUMNS * ROWS):
        tone = np.clip(np.maximum(draw(TAU * index / (COLUMNS * ROWS)), stars), 0, 1) * 3
        ink = ((np.floor(tone) + ((tone % 1) > threshold)) * 85).astype("uint8")
        sheet.paste(Image.fromarray(ink), ((index % COLUMNS) * width, (index // COLUMNS) * height))
    image = Image.new("RGBA", sheet.size, "white")
    image.putalpha(sheet)
    name = scene + ("-portrait" if portrait else "") + ".webp"
    image.save(OUTPUT / name, lossless=True, method=4)
    print(name, (OUTPUT / name).stat().st_size, flush=True)


if __name__ == "__main__":
    OUTPUT.mkdir(exist_ok=True, parents=True)
    with ProcessPoolExecutor(max_workers=4) as pool:
        list(pool.map(render, [(name, portrait) for name in SCENES for portrait in (True, False)]))
