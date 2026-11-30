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
        # Bright knots drift through the arms. The inner lanes wind up ahead of the
        # outer dust, while a darker leading edge keeps each filament legible.
        shear = np.exp(-(radius / .63) ** 2)
        lane = 2 * (angle - twist) - .55 * np.sin(t - 3 * radius) - .60 * shear * np.sin(2*t - radius)
        du, dv = rotate(u, v, t)
        gas = clouds(6 * du + .45 * np.cos(t), 6 * dv, 4)
        lane += .85 * (gas - .5)
        ridge = (.5 + .5 * np.cos(lane)) ** 4
        dust = (.5 + .5 * np.cos(lane + .58)) ** 13
        beads = (.5 + .5 * np.cos(8 * angle - 16 * radius - 2*t + 3*gas)) ** 5
        inward = (.5 + .5 * np.cos(22 * radius + t + .7*np.sin(angle))) ** 3
        knots = ridge * (.36 + .36 * gas + .32 * beads + .22 * inward * shear)
        return core + disk * (1 - .54*dust) + envelope * (knots + .065 * np.cos(lane - .2) ** 8)
    return frame


def horizon(x, y, portrait):
    height, width = x.shape
    u, v = x / width, y / height
    bend = u - .56
    altitude = .746 + (.34 * bend ** 2 + .11 * bend) * width / height - v
    rim = np.exp(-abs(altitude) * 205)
    cloud = clouds(9 * u, 16 * v, 18)

    def frame(t):
        # A small sun rises behind the fixed limb and lights the air above it.
        # The limb clips the disk itself while the moving high-altitude curtain
        # stays visible when the lower atmosphere falls into shadow.
        sun_x = (.68 if portrait else .74) + .105 * np.sin(t)
        sun_alt = .010 + .038 * np.cos(t)
        sun_bend = sun_x - .56
        sun_y = .746 + (.34 * sun_bend ** 2 + .11 * sun_bend) * width / height - sun_alt
        distance = np.hypot((u - sun_x) * width / height, v - sun_y)
        daylight = np.clip((sun_alt + .026) / .067, 0, 1)
        disk = .86 * np.clip((.022 - distance) * height / 1.25, 0, 1)
        bloom = .34 * np.exp(-distance * 16) * (.2 + .8 * daylight)
        glow = np.exp(-((u - sun_x) * (3.1 if portrait else 5.3)) ** 2)
        air = np.exp(-abs(altitude) * 13) * (.09 + (.19 + .42*daylight) * glow)
        fold = .075 + .032 * np.sin(9 * u - t) + .024 * np.cos(18 * u - 2*t + cloud)
        curtain = np.exp(-((altitude - fold) / .035) ** 2)
        rays = (.5 + .5 * np.cos(52 * u - 2*t + 8*cloud)) ** 4
        aurora = curtain * (.13 + .52*rays) * np.exp(-((u - .64) / .44) ** 2)
        sky = air + bloom + disk + aurora * (1 - .45*daylight) + .018*cloud
        return np.where(altitude > 0, sky, .20 * np.exp(-abs(altitude) * 74)) + rim * (.23 + .38*glow)
    return frame


SCENES = {"nebula-veil": nebula, "whirlpool": galaxy, "orbital-horizon": horizon}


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
    sheet = Image.new("L", (width * COLUMNS, height * ROWS))
    for index in range(COLUMNS * ROWS):
        tone = np.clip(np.maximum(draw(TAU * index / (COLUMNS * ROWS)), stars), 0, 1) * 3
        ink = ((np.floor(tone) + ((tone % 1) > threshold)) * 85).astype("uint8")
        sheet.paste(Image.fromarray(ink), ((index % COLUMNS) * width, (index // COLUMNS) * height))
    image = Image.new("RGBA", sheet.size, "white")
    image.putalpha(sheet)
    name = scene + ("-portrait" if portrait else "") + ".webp"
    image.save(OUTPUT / name, lossless=True, method=4)
    if scene in ("whirlpool", "orbital-horizon"):
        poster = image.crop((0, 0, width, height))
        poster.resize((3 * width, 3 * height), Image.Resampling.NEAREST).save(OUTPUT.parent / name, lossless=True)
    print(name, (OUTPUT / name).stat().st_size, flush=True)


if __name__ == "__main__":
    OUTPUT.mkdir(exist_ok=True, parents=True)
    with ProcessPoolExecutor(max_workers=4) as pool:
        list(pool.map(render, [(name, portrait) for name in SCENES for portrait in (True, False)]))
