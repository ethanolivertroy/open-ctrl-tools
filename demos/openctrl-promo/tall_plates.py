#!/usr/bin/env python3
"""Build the plates the vertical cut uses in place of four of the wide shots.

The wide shots (world assembling, idle, toolbox) cannot be cropped to a phone
frame, so each was outpainted from 16:9 to 3:4 with Higgsfield's reframe tool.
Those raw results live in media/reframed/. This script turns them into
media/tall/*.mp4:

  * each of those plates is scaled to 1440x1920, the film crops the width it needs;
  * the original picture is moved so its top edge sits at the same height in
    all three shots (BAND_TOP), so the cuts between them line up;
  * the assemble shot gets the toolbox shot's soil under its ground strip,
    tinted to follow the shot's own colour (its outpainted bottom was a lawn);
  * the idle shot has no ground edge of its own, so it takes the ground from
    the last frame of the assemble shot it cuts from. The edge then stays put
    across both cuts.

The running shot is the original 16:9 picture cropped around the robot at three
quarters of the frame's height with more sky above, straight to 1080x1920. At
full height the swinging red toolbox fails Bloodshot's flash check.

Only needed again if the footage is regenerated. Needs ffmpeg and numpy.

    python tall_plates.py            # rebuild all four
"""
import subprocess
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
RAW = HERE / "media" / "reframed"
WIDE = HERE / "media"
OUT = HERE / "media" / "tall"

W, H = 1440, 1920
BAND_H = 810          # a 16:9 picture at 1440 wide
BAND_TOP = 546        # px from the top where the original picture starts
FEATHER = 18
GROUND_ROW = 1240     # the idle shot takes its ground from here down

SHOTS = [
    # name, what goes under the picture
    ("v5_toolbox", "keep"),
    ("v3_assemble", "soil"),
    ("v4_world", "ground"),
]


def read(path, w, h, pix="rgb24"):
    ch = 3 if pix == "rgb24" else 1
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-vf",
         f"scale={w}:{h}:flags=lanczos", "-pix_fmt", pix, "-f", "rawvideo", "-"],
        capture_output=True, check=True).stdout
    shape = (-1, h, w, 3) if ch == 3 else (-1, h, w)
    return np.frombuffer(raw, np.uint8).reshape(shape)


def write(path, frames, w=W, h=H):
    path.parent.mkdir(parents=True, exist_ok=True)
    proc = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
         "-s", f"{w}x{h}", "-r", "24", "-i", "-", "-c:v", "libx264",
         "-preset", "slow", "-crf", "12", "-pix_fmt", "yuv420p",
         "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
         "-movflags", "+faststart", str(path)],
        stdin=subprocess.PIPE)
    for f in frames:
        proc.stdin.write(np.ascontiguousarray(f).tobytes())
    proc.stdin.close()
    if proc.wait() != 0:
        sys.exit(f"ffmpeg failed writing {path}")


def find_band(reframed, wide):
    """Row (in 1920-high space) where the original picture starts."""
    small_w, small_h = 360, 480
    r = read(reframed, small_w, small_h, "gray").astype(np.float32)
    o = read(wide, small_w, round(small_w * 9 / 16 / 2) * 2, "gray").astype(np.float32)
    bh = o.shape[1]
    picks = [k for k in (20, 50, 80, 110) if k < len(r) and k < len(o)]
    best = min(range(0, small_h - bh + 1),
               key=lambda y: sum(np.abs(r[k, y:y + bh] - o[k]).mean() for k in picks))
    return round(best * H / small_h)


def build(name, under, soil, ground):
    reframed = RAW / f"{name}.mp4"
    frames = read(reframed, W, H)
    top = find_band(reframed, WIDE / f"{name}.mp4")
    shift = BAND_TOP - top
    print(f"{name}: picture starts at row {top}, moving it {shift:+d} px")
    out = []
    seam = BAND_TOP + BAND_H - 6          # stay inside the ground strip
    soil_under = under == "soil"
    ramp = np.linspace(0.0, 1.0, FEATHER, dtype=np.float32)[:, None, None]
    if soil_under:
        strip = lambda f: f[seam - shift - 16:seam - shift - 2].reshape(-1, 3).astype(np.float32).mean(0)
        first, last = strip(frames[0]), strip(frames[-1])
        span = max(float(np.abs(last - first).sum()), 1.0)
        soil_mean = soil[seam:seam + 14].reshape(-1, 3).mean(0)
        detail = soil[seam - FEATHER:] / soil_mean - 1.0
    for f in frames:
        g = np.empty_like(f)
        if shift >= 0:
            g[shift:] = f[:H - shift]
            g[:shift] = sky_fill(f[:4])
        else:
            g[:H + shift] = f[-shift:]
            g[H + shift:] = f[-1:]
        if soil_under:
            colour = g[seam - 16:seam - 2].reshape(-1, 3).astype(np.float32).mean(0)
            amount = min(float(np.abs(colour - first).sum()) / span, 1.0)
            dirt = np.clip(colour * (1.0 + amount * detail), 0, 255)
            blend = g[seam - FEATHER:seam].astype(np.float32) * (1 - ramp) + dirt[:FEATHER] * ramp
            g[seam - FEATHER:seam] = blend.astype(np.uint8)
            g[seam:] = dirt[FEATHER:].astype(np.uint8)
        if under == "ground":
            top_rows = slice(GROUND_ROW - FEATHER, GROUND_ROW)
            blend = g[top_rows].astype(np.float32) * (1 - ramp) + ground[top_rows] * ramp
            g[top_rows] = blend.astype(np.uint8)
            g[GROUND_ROW:] = ground[GROUND_ROW:].astype(np.uint8)
        out.append(g)
    write(OUT / f"{name}.mp4", out)
    return out


def sky_fill(rows):
    """One row of sky to repeat upward, with any cloud on the edge taken out."""
    sky = rows.astype(np.float32).mean(0)
    plain = np.median(sky, axis=0)
    sky[np.abs(sky - plain).max(1) > 12] = plain
    pad = 200
    padded = np.pad(sky, ((pad, pad), (0, 0)), mode="edge")
    kernel = np.ones(2 * pad + 1, np.float32) / (2 * pad + 1)
    smooth = np.stack([np.convolve(padded[:, c], kernel, "valid") for c in range(3)], 1)
    return np.clip(smooth, 0, 255).astype(np.uint8)[None]


def build_run(name="v6_run", scale=0.75, focus=0.35):
    """Crop the running shot to 9:16 around `focus`, `scale` of full height, sky above."""
    out_w, out_h = 1080, 1920
    h = round(out_h * scale / 2) * 2
    w = round(h * 16 / 9 / 2) * 2
    x = min(max(round(focus * w - out_w / 2), 0), w - out_w)
    frames = read(WIDE / f"{name}.mp4", w, h)
    out = []
    for f in frames:
        g = np.empty((out_h, out_w, 3), np.uint8)
        g[out_h - h:] = f[:, x:x + out_w]
        g[:out_h - h] = sky_fill(g[out_h - h:out_h - h + 4])
        out.append(g)
    write(OUT / f"{name}.mp4", out, out_w, out_h)
    print(f"{name}: {scale:.0%} of full height, {out_h - h} px of sky added")


def main():
    build_run()
    soil = ground = None
    for name, under in SHOTS:
        built = build(name, under, soil, ground)
        if under == "keep":
            soil = built[0].astype(np.float32)
        if under == "soil":
            ground = built[-1].astype(np.float32)


if __name__ == "__main__":
    main()
