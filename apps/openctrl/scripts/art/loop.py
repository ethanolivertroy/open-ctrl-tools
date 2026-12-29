#!/usr/bin/env python3
"""Recolour the frames of an animated drawing into the site's light and dark themes.

The clip is the hero drawing brought to life by a video model: black ink and green on white. Each
frame is split like the still (see split.py), painted on the page colour, and placed so the
drawing lands exactly where the still sits; the clip's canvas is a little larger than the still to
leave room for movement. The last frames ease into the first so the loop has no seam.

Video codecs do not keep a flat colour exact, so the clip's background is not the page colour but
a touch lighter (light theme) or darker (dark theme). The page blends the clip with darken or
lighten, which lets the page's own colour win everywhere outside the lines: no box shows.
The frames hold CSS colours, so the clips are tagged with the sRGB transfer curve; Safari shifts
the tones of video tagged as BT.709.

Needs Python with Pillow and NumPy, and ffmpeg around it:

  ffmpeg -i clip.mp4 -vsync 0 frames/%04d.png
  python3 scripts/art/loop.py <still-source.png> frames out
  for t in light dark; do
    ffmpeg -framerate 24 -i out/$t/%04d.png -an -g 240 \\
      -vf "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p" \\
      -colorspace bt709 -color_primaries bt709 -color_trc iec61966-2-1 -color_range tv \\
      -c:v libvpx-vp9 -crf 38 -b:v 0 src/art/hero-$t.webm      # and again with
  done                                                         # -c:v libx264 -crf 27 -movflags +faststart ... .mp4

Prints where the clip sits relative to the still, as the percentages `.hero-art video` uses.
"""
import os
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image

from split import THEMES, content_box, green_box, load, reference_green, split

still_path, src_dir, out_dir = sys.argv[1], sys.argv[2], sys.argv[3]

# The clip's canvas, and the box inside it that the still occupies (88% of the width, centred).
CANVAS = (1200, 900)
TAIL = 6
# How far the clip's background sits past the page colour. Decoders drift by a level or two; a
# browser that does not blend video shows a box this much off, so keep it small.
MARGIN = 3


def rgb(colour):
    return np.array([int(colour[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)


def clip_background(colour):
    page = rgb(colour)
    return np.clip(page + (MARGIN if page.mean() > 128 else -MARGIN), 0, 255)


def placement(names):
    """How a frame maps onto the canvas: (scale-x, scale-y, left, top), plus the still's box."""
    still = load(still_path)
    x0, y0, x1, y1 = content_box(still)
    crop = still[y0:y1, x0:x1]
    box_w = round(CANVAS[0] * 0.88)
    box_h = round(box_w * crop.shape[0] / crop.shape[1])
    box_x, box_y = (CANVAS[0] - box_w) // 2, (CANVAS[1] - box_h + 1) // 2
    # The green areas are the firmest landmarks the still and the first frame share.
    s, f = green_box(crop), green_box(load(f'{src_dir}/{names[0]}'))
    to_box_x, to_box_y = box_w / crop.shape[1], box_h / crop.shape[0]
    sx = (s[2] - s[0]) / (f[2] - f[0])
    sy = (s[3] - s[1]) / (f[3] - f[1])
    left = box_x + (s[0] - sx * f[0]) * to_box_x
    top = box_y + (s[1] - sy * f[1]) * to_box_y
    return (sx * to_box_x, sy * to_box_y, left, top), (box_x, box_y, box_w, box_h)


def process(job):
    name, ref, (sx, sy, left, top) = job
    fill, ink, on = split(load(f'{src_dir}/{name}'), ref)
    for theme, (bg, ink_c, accent, on_c) in THEMES.items():
        back = clip_background(bg)
        out = np.broadcast_to(back, fill.shape + (3,)).copy()
        for alpha, colour in ((fill, accent), (ink, ink_c), (on, on_c)):
            a = alpha[..., None]
            out = out * (1 - a) + rgb(colour) * a
        frame = Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8), 'RGB')
        frame = frame.resize((round(frame.width * sx), round(frame.height * sy)), Image.LANCZOS)
        canvas = Image.new('RGB', CANVAS, tuple(int(v) for v in back))
        canvas.paste(frame, (round(left), round(top)))
        canvas.save(f'{out_dir}/{theme}/{name}')


if __name__ == '__main__':
    names = sorted(n for n in os.listdir(src_dir) if n.endswith('.png'))
    for theme in THEMES:
        os.makedirs(f'{out_dir}/{theme}', exist_ok=True)
    place, (box_x, box_y, box_w, box_h) = placement(names)
    ref = reference_green(load(f'{src_dir}/{names[0]}'))
    with Pool() as pool:
        pool.map(process, [(n, ref, place) for n in names])

    for theme in THEMES:
        first = np.asarray(Image.open(f'{out_dir}/{theme}/{names[0]}')).astype(np.float32)
        for step, n in enumerate(names[-TAIL:], 1):
            t = step / (TAIL + 1)
            cur = np.asarray(Image.open(f'{out_dir}/{theme}/{n}')).astype(np.float32)
            Image.fromarray(np.clip(cur * (1 - t) + first * t + 0.5, 0, 255).astype(np.uint8), 'RGB').save(f'{out_dir}/{theme}/{n}')

    print(f'{len(names)} frames; frame scale {place[0]:.5f} x {place[1]:.5f} at {place[2]:.2f}, {place[3]:.2f}')
    print(f'left {-100 * box_x / box_w:.3f}%  top {-100 * box_y / box_h:.3f}%  '
          f'width {100 * CANVAS[0] / box_w:.3f}%  height {100 * CANVAS[1] / box_h:.3f}%')
