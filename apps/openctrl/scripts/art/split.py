"""Shared by masks.py and loop.py: split a black-ink + one-green drawing on white into three layers.

  fill  the green areas                 -> painted with the page's accent colour
  ink   the black lines                 -> painted with the page's ink colour
  on    black lines that sit on green   -> painted with the on-accent colour

The page stacks them in that order, so one drawing serves the light and the dark theme.
"""
import numpy as np
from PIL import Image, ImageFilter

THEMES = {
    # page background, ink, accent, on-accent (see :root in src/styles/global.css)
    'light': ('#f3f0e8', '#16170f', '#0f6a3d', '#f6f4ec'),
    'dark': ('#0d0f0b', '#edece1', '#5fe08a', '#08170d'),
}


def load(path):
    return np.asarray(Image.open(path).convert('RGB')).astype(np.float32)


def to_image(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8), 'L')


def _to_array(i):
    return np.asarray(i).astype(np.float32) / 255.0


def _levels(a, lo, hi):
    return np.clip((a - lo) / (hi - lo), 0, 1)


def _chroma(p):
    # How green a pixel is: green stands out from red and blue; white, grey and black do not.
    return p[..., 1] - np.maximum(p[..., 0], p[..., 2])


def reference_green(p):
    return np.median(p[_chroma(p) > 25], axis=0)


def green_and_black(p, ref=None):
    """The share of green and of black in every pixel of an RGB array, each 0..1."""
    ref = reference_green(p) if ref is None else ref
    g = np.clip(_chroma(p) / (ref[1] - max(ref[0], ref[2])), 0, 1)
    # What is left after removing the green share is a white/black mix.
    white = np.clip((p - g[..., None] * ref).mean(axis=2) / 255.0, 0, 1 - g)
    k = 1 - g - white
    return _levels(g, 0.06, 0.88), _levels(k, 0.10, 0.80)


def split(p, ref=None):
    """Returns the fill, ink and on layers of an RGB array as alpha arrays, each 0..1."""
    g, k = green_and_black(p, ref)

    # Lines that sit on green: close gaps up to ~18px in the green area, then pull the edge in so
    # outlines that border white stay ordinary ink.
    solid = to_image((g > 0.5).astype(np.float32))
    closed = solid.filter(ImageFilter.MaxFilter(19)).filter(ImageFilter.MinFilter(19))
    inside = _to_array(closed.filter(ImageFilter.MinFilter(7)).filter(ImageFilter.GaussianBlur(1.2)))
    on = k * inside
    ink = k * (1 - inside)

    # The fill sits under both line layers, so let it run under them: no page colour shows through
    # the soft edge where a line meets green.
    fill = np.clip(g / np.maximum(1 - k, 1e-3), 0, 1)
    spread = _to_array(to_image(g).filter(ImageFilter.MaxFilter(5)))
    fill = np.where(k > 0.3, np.maximum(fill, spread), fill)
    fill = np.maximum(fill, inside)
    return fill, ink, on


def content_box(p, pad=14):
    """The box around everything drawn, with a small margin: (x0, y0, x1, y1)."""
    fill, ink, on = split(p)
    ys, xs = np.where(np.maximum(fill, ink + on) > 0.08)
    return (max(xs.min() - pad, 0), max(ys.min() - pad, 0), min(xs.max() + pad, p.shape[1]), min(ys.max() + pad, p.shape[0]))


def green_box(p):
    g, _ = green_and_black(p)
    ys, xs = np.where(g > 0.5)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
