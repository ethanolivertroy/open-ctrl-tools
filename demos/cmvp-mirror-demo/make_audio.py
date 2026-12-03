#!/usr/bin/env python3
"""Build the soundtrack for the demo from the film's own cue list.

    node render.mjs events     writes assets/events.json (every cue, in seconds)
    python3 make_audio.py      writes assets/soundtrack.wav

The film is cut in beats, and the length of a beat comes from the music:

    python3 make_audio.py --analyze assets/track.mp3
        prints the track's tempo and where its bars fall, so you can pick a starting bar
    python3 make_audio.py --fit assets/track.mp3 --start 1.9696
        writes track.json; index.html then runs on that track's beat. --start is the
        downbeat the film opens on.
    node render.mjs events && python3 make_audio.py --music assets/track.mp3
        lays the track under a few unpitched effects (keystrokes, page turns, thuds)

With no --music, the music is synthesized with NumPy as well (a soft pad, electric
piano and bass), so the result is original and can ship under the repository license.
"""

import argparse
import json
import re
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
CUES = json.loads((HERE / "assets/events.json").read_text())
OUT = HERE / "assets/soundtrack.wav"
TRACK = HERE / "track.json"

SR = 48000
DUR = float(CUES["duration"])
BEAT = float(CUES["beat"])
N = int(round(DUR * SR))
TARGET_LUFS = -16.0
rng = np.random.default_rng(1403)  # fixed seed: the same film always gets the same sound


def hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def ramp(n, attack, release):
    """Linear fade in and out, in seconds, over n samples."""
    env = np.ones(n)
    a, r = min(n, int(attack * SR)), min(n, int(release * SR))
    if a:
        env[:a] = np.linspace(0, 1, a)
    if r:
        env[-r:] *= np.linspace(1, 0, r)
    return env


def band(sig, lo, hi):
    """Zero-phase band limit with gentle Butterworth-like skirts."""
    spec = np.fft.rfft(sig)
    f = np.fft.rfftfreq(len(sig), 1 / SR)
    f[0] = 1e-9
    gain = 1 / np.sqrt(1 + (lo / f) ** 6) if lo else np.ones_like(f)
    if hi:
        gain = gain / np.sqrt(1 + (f / hi) ** 6)
    return np.fft.irfft(spec * gain, len(sig))


class Mix:
    def __init__(self):
        self.dry = np.zeros((N, 2))
        self.wet = np.zeros((N, 2))

    def add(self, sig, t, gain=1.0, pan=0.0, send=0.0):
        i = int(round(t * SR))
        if i >= N or i + len(sig) <= 0:
            return
        if i < 0:
            sig, i = sig[-i:], 0
        sig = sig[: N - i]
        if sig.ndim == 1:
            angle = (pan + 1) * np.pi / 4
            sig = np.stack([sig * np.cos(angle), sig * np.sin(angle)], axis=1) * np.sqrt(2)
        self.dry[i : i + len(sig)] += sig * gain
        if send:
            self.wet[i : i + len(sig)] += sig * gain * send


# ── Instruments ──────────────────────────────────────────────


def keys(midi, dur=2.0, bright=1.0):
    """Soft electric piano: a sine carrier with a decaying FM shimmer."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    index = 1.1 * bright * np.exp(-t / 0.22)
    body = np.sin(2 * np.pi * f * t + index * np.sin(2 * np.pi * f * t))
    tine = 0.12 * bright * np.sin(2 * np.pi * f * 4 * t) * np.exp(-t / 0.07)
    return (body * np.exp(-t / (0.9 * (220 / f) ** 0.3)) + tine) * ramp(n, 0.006, 0.08)


def bell(midi, dur=2.2):
    """Glassy chime for moments that mark a result."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    index = 2.4 * np.exp(-t / 0.35)
    sig = np.sin(2 * np.pi * f * t + index * np.sin(2 * np.pi * f * 3.5 * t))
    return sig * np.exp(-t / 0.55) * ramp(n, 0.003, 0.1)


def pad(midis, dur, attack=0.9, release=1.1):
    """Warm sustained chord: three detuned voices per note, spread across the stereo field."""
    n = int((dur + release) * SR)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    for m in midis:
        for cents, pan in ((-7, -0.7), (0, 0.0), (6, 0.7)):
            f = hz(m) * 2 ** (cents / 1200)
            voice = sum(np.sin(2 * np.pi * f * h * t + rng.uniform(0, 6.28)) / h ** 1.7 for h in range(1, 9))
            angle = (pan + 1) * np.pi / 4
            out[:, 0] += voice * np.cos(angle)
            out[:, 1] += voice * np.sin(angle)
    swell = 1 + 0.08 * np.sin(2 * np.pi * 0.17 * t + rng.uniform(0, 6.28))
    env = np.ones(n)
    a, r = int(attack * SR), int(release * SR)
    env[:a] = 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, a))
    env[-r:] = 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, r))
    # Leave the low end to the bass, and keep enough upper harmonics to read on a phone speaker.
    out = np.stack([band(out[:, ch], 150, 5000) for ch in range(2)], axis=1)
    return out * (env * swell)[:, None] / len(midis)


def bass(midi, dur=0.9):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = hz(midi)
    sig = np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.3) + 0.3 * np.sin(2 * np.pi * 3 * f * t) * np.exp(-t / 0.2)
    return sig * np.exp(-t / 0.42) * ramp(n, 0.008, 0.06)


def kick():
    n = int(0.28 * SR)
    t = np.arange(n) / SR
    phase = 2 * np.pi * np.cumsum(46 + 70 * np.exp(-t / 0.028)) / SR
    return np.sin(phase) * np.exp(-t / 0.11) * ramp(n, 0.002, 0.03)


def click():
    """One keystroke: a short bright tap over a soft low thock."""
    n = int(0.045 * SR)
    t = np.arange(n) / SR
    tap = band(rng.standard_normal(n), 1800, 6500) * np.exp(-t / 0.0035)
    thock = np.sin(2 * np.pi * rng.uniform(150, 230) * t) * np.exp(-t / 0.011)
    return (tap * 0.9 + thock * 0.55) * ramp(n, 0.0005, 0.005)


def tick(freq=2000, decay=0.012):
    n = int(0.06 * SR)
    t = np.arange(n) / SR
    return np.sin(2 * np.pi * freq * t) * np.exp(-t / decay) * ramp(n, 0.001, 0.01)


def step():
    """A small soft footfall."""
    n = int(0.07 * SR)
    t = np.arange(n) / SR
    pat = band(rng.standard_normal(n), 500, 2600) * np.exp(-t / 0.008)
    low = np.sin(2 * np.pi * 110 * t) * np.exp(-t / 0.018)
    return (pat + 0.7 * low) * ramp(n, 0.001, 0.01)


def thud():
    n = int(0.3 * SR)
    t = np.arange(n) / SR
    phase = 2 * np.pi * np.cumsum(58 + 60 * np.exp(-t / 0.02)) / SR
    return (np.sin(phase) * np.exp(-t / 0.07) + 0.4 * band(rng.standard_normal(n), 200, 900) * np.exp(-t / 0.02)) * ramp(n, 0.001, 0.03)


def glide(f0, f1, dur, curve=1.0):
    """A sine that slides between two pitches: the crawler's voice."""
    n = int(dur * SR)
    x = np.linspace(0, 1, n) ** curve
    phase = 2 * np.pi * np.cumsum(f0 * (f1 / f0) ** x) / SR
    sig = np.sin(phase) + 0.2 * np.sin(2 * phase)
    return sig * np.sin(np.pi * np.linspace(0, 1, n)) ** 0.6


def whoosh(dur=0.7):
    """Air moving past: low band first, high band after, so it seems to rise."""
    n = int(dur * SR)
    x = np.linspace(0, 1, n)
    noise = rng.standard_normal(n)
    low = band(noise, 250, 1100) * np.exp(-((x - 0.45) / 0.22) ** 2)
    high = band(noise, 1600, 7000) * np.exp(-((x - 0.62) / 0.16) ** 2)
    return low * 0.8 + high * 0.6


def reverb(wet):
    """A small warm room: decaying noise as the impulse response."""
    n = int(2.4 * SR)
    t = np.arange(n) / SR
    out = np.zeros((N, 2))
    size = 1 << int(np.ceil(np.log2(N + n)))
    for ch in range(2):
        ir = band(rng.standard_normal(n), 250, 5200) * np.exp(-t / 0.33)
        ir[: int(0.018 * SR)] = 0
        ir /= np.sqrt(np.sum(ir ** 2))
        out[:, ch] = np.fft.irfft(np.fft.rfft(wet[:, ch], size) * np.fft.rfft(ir, size), size)[:N]
    return out


# ── Score ────────────────────────────────────────────────────

# Chords in F major. Each is (bass note, pad voicing, arpeggio notes).
CHORDS = {
    "Dm9": (38, [53, 57, 60, 64], [62, 65, 69, 72]),
    "Bbmaj7": (34, [53, 58, 62, 69], [58, 62, 65, 69]),
    "C69": (36, [55, 60, 62, 64], [60, 64, 67, 69]),
    "F": (41, [53, 57, 60, 67], [60, 65, 69, 72]),
    "Gm7": (43, [55, 58, 62, 65], [58, 62, 65, 67]),
    "Am7": (45, [52, 55, 60, 64], [57, 60, 64, 67]),
    "Fadd9": (29, [53, 57, 60, 67], [65, 69, 72, 79]),
}
PENTATONIC = [60, 62, 65, 67, 69]  # C D F G A: sits over every chord used during the crawl


def scene(name):
    return CUES["T"][name]


def score(mix):
    hook, prompt, run, files, cta = (scene(k) for k in ("hook", "prompt", "run", "files", "cta"))
    slots = CUES["decide"]
    verdicts = [e for e in CUES["events"] if e["k"] == "verdict"]
    done = next(e["t"] for e in CUES["events"] if e["k"] == "pass")
    wake = next(e["t"] for e in CUES["events"] if e["k"] == "wake")
    crawl = next(e for e in CUES["events"] if e["k"] == "steps" and e.get("crawl"))
    bar = 4 * BEAT

    # (start, end, chord, energy). Energy: 0 pad only, 1 adds keys, 2 adds bass. The kick follows the crawl.
    plan = [
        (hook[0], hook[1], "Dm9", 0),
        (prompt[0], wake, "Bbmaj7", 1),
        (wake, run[0], "C69", 1),
    ]
    run_chords = ["Dm9", "Bbmaj7", "F", "C69"]
    t, i = run[0], 0
    while t < done - 1e-6:
        end = min(t + bar, done)
        plan.append((t, end, run_chords[i % 4], 2))
        t, i = end, i + 1
    plan.append((done, run[1], "F", 1))
    mid = files[0] + round((files[1] - files[0]) / 2 / BEAT) * BEAT
    plan += [(files[0], mid, "Bbmaj7", 1), (mid, files[1], "C69", 1)]
    ask = ["Dm9", "Gm7", "Bbmaj7"]
    for j, (slot, v) in enumerate(zip(slots, verdicts)):
        good = v["mood"] != "warn"
        answer = ("F" if j < len(slots) - 1 else "C69") if good else "Am7"
        plan += [(slot[0], v["t"], ask[j % 3], 2), (v["t"], slot[1], answer, 2)]
    plan.append((cta[0], DUR, "Fadd9", 1))

    for start, end, name, energy in plan:
        root, voicing, arp = CHORDS[name]
        last = end >= DUR - 1e-6
        mix.add(pad(voicing, end - start, release=0.6 if last else 1.1), start - 0.25, gain=0.1 if energy else 0.085, send=0.5)
        beats = int(round((end - start) / BEAT))
        for b in range(beats):
            at = start + b * BEAT
            if energy >= 1 and not last:
                # One note per beat walking up the chord, quieter on the off beats.
                mix.add(keys(arp[b % 4], 1.6, bright=0.7), at, gain=0.1 if b % 2 == 0 else 0.065, pan=(-0.25, 0.2, 0.3, -0.15)[b % 4], send=0.35)
            if energy >= 2 and b % 2 == 0:
                mix.add(bass(root if b % 4 == 0 else root + 7), at, gain=0.15)
            if crawl["t"] - 1e-6 <= at < crawl["t"] + crawl["dur"] - 1e-6:
                mix.add(kick(), at, gain=0.16 if b % 2 == 0 else 0.1)
        if last:
            # Closing chord, rolled upward.
            for k, m in enumerate([41, 53, 60, 65, 69, 72, 79]):
                mix.add(keys(m, 3.6, bright=0.8), start + k * 0.075, gain=0.085, pan=(k - 3) / 6, send=0.6)
            mix.add(bass(41, 2.4), start, gain=0.16)

    # Opening: one low note under the question.
    title = next(e["t"] for e in CUES["events"] if e["k"] == "title")
    mix.add(keys(50, 3.0, bright=0.6), title, gain=0.14, send=0.5)
    mix.add(keys(57, 3.0, bright=0.6), title + 0.28, gain=0.08, pan=0.2, send=0.6)


def effects(mix, music=False):
    """Place every cue. Over a real track only unpitched sounds are used, so nothing clashes with its key."""
    if music:
        for e in CUES["events"]:
            t, k = e["t"], e["k"]
            if k == "type":
                at = t
                while at < t + e["dur"]:
                    mix.add(click(), at, gain=rng.uniform(0.11, 0.17), pan=rng.uniform(-0.3, 0.3), send=0.05)
                    at += (1 / e["rate"]) * rng.uniform(0.6, 1.5)
            elif k in ("land", "send", "final"):
                mix.add(thud(), t, gain=0.2)
            elif k == "doc":
                # A page turning over on the beat: a bright tap for a file written, a duller one for a deferral.
                mix.add(click(), t, gain=0.2 if e["kept"] else 0.1, pan=lerp(-0.4, 0.4, e["i"] / 15), send=0.1)
            elif k == "lines":
                for j in range(e["n"]):
                    mix.add(click(), t + j * e["step"], gain=0.07, pan=rng.uniform(-0.2, 0.2))
            elif k == "table":
                mix.add(thud(), t, gain=0.1)
        return
    kept_total = sum(1 for e in CUES["events"] if e["k"] == "doc" and e["kept"])
    for e in CUES["events"]:
        t, k = e["t"], e["k"]
        if k == "scene":
            mix.add(whoosh(), t - 0.42, gain=0.05, send=0.4)
        elif k == "count":
            # The counter: ticks that rise in pitch and slow as the reels settle.
            x = 0.0
            while x < 1:
                mix.add(tick(1500 + 900 * x, 0.01), t + e["dur"] * x, gain=0.11 * (1 - 0.5 * x), pan=rng.uniform(-0.2, 0.2), send=0.15)
                x += 0.035 + 0.11 * x
        elif k == "land":
            mix.add(thud(), t, gain=0.16)
            mix.add(keys(50, 2.4, bright=0.6), t, gain=0.12, send=0.5)
            mix.add(keys(65, 2.4, bright=0.6), t, gain=0.07, pan=0.2, send=0.6)
        elif k == "type":
            at = t
            while at < t + e["dur"]:
                mix.add(click(), at, gain=rng.uniform(0.11, 0.17), pan=rng.uniform(-0.3, 0.3), send=0.08)
                at += (1 / e["rate"]) * rng.uniform(0.6, 1.5)
        elif k == "wake":
            mix.add(glide(520, 700, 0.11), t, gain=0.1, send=0.3)
            mix.add(glide(700, 1040, 0.16), t + 0.13, gain=0.1, send=0.3)
        elif k == "send":
            mix.add(thud(), t, gain=0.09)
            mix.add(tick(1200, 0.03), t, gain=0.05, send=0.3)
        elif k == "jump":
            mix.add(glide(320, 1100, 0.34, curve=0.7), t, gain=0.1, send=0.35)
        elif k == "thud":
            mix.add(thud(), t, gain=0.15)
            mix.add(glide(420, 300, 0.09), t + 0.02, gain=0.05, send=0.2)
        elif k == "steps":
            for j in range(int(round(e["dur"] / e["every"]))):
                # Alternate feet, and lean on the beat so the walk doubles as a shaker.
                mix.add(step(), t + j * e["every"], gain=0.06 if j % 2 == 0 else 0.04, pan=-0.15 if j % 2 == 0 else 0.15, send=0.1)
        elif k == "doc":
            if e["kept"]:
                # Each certificate written climbs one step of the scale.
                n = e["n"]
                m = PENTATONIC[n % 5] + 12 * (n // 5) + 12
                mix.add(bell(m, 1.8), t, gain=0.1, pan=lerp(-0.5, 0.5, n / max(1, kept_total - 1)), send=0.55)
                mix.add(keys(m - 12, 1.2, bright=1.0), t, gain=0.06, send=0.4)
            else:
                mix.add(tick(520, 0.02), t, gain=0.05, send=0.1)
        elif k == "pass":
            for j, m in enumerate((72, 77, 81)):
                mix.add(bell(m, 2.6), t + j * 0.09, gain=0.12, pan=(j - 1) * 0.3, send=0.6)
            mix.add(glide(700, 1100, 0.14), t + 0.05, gain=0.06, send=0.3)
        elif k == "lines":
            for j in range(e["n"]):
                mix.add(tick(2400 + 60 * j, 0.006), t + j * e["step"], gain=0.05, pan=rng.uniform(-0.2, 0.2), send=0.1)
        elif k == "mark":
            mix.add(bell(81, 1.6), t + 0.25, gain=0.08, pan=0.2, send=0.6)
        elif k == "table":
            mix.add(thud(), t, gain=0.07)
            for j in range(5):
                mix.add(tick(1700 + 110 * j, 0.008), t + j * 0.045, gain=0.045, send=0.15)
        elif k == "resolve":
            mix.add(tick(900, 0.05), t, gain=0.035, send=0.4)
        elif k == "verdict":
            if e["mood"] == "warn":
                # A falling third: the answer is clear, and it is not good news.
                mix.add(bell(76, 2.2), t, gain=0.12, pan=-0.15, send=0.6)
                mix.add(bell(72, 2.4), t + 0.2, gain=0.12, pan=0.15, send=0.6)
                mix.add(glide(520, 380, 0.2), t + 0.05, gain=0.05, send=0.3)
            else:
                mix.add(bell(77, 2.2), t, gain=0.12, pan=-0.15, send=0.6)
                mix.add(bell(84, 2.4), t + 0.12, gain=0.12, pan=0.15, send=0.6)
                mix.add(glide(620, 930, 0.13), t + 0.05, gain=0.05, send=0.3)


def lerp(a, b, x):
    return a + (b - a) * x


def loudness(path):
    """Integrated loudness in LUFS, measured by ffmpeg's EBU R128 meter."""
    log = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128", "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    ).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", log)[-1])


def write(path, audio):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())


def decode(path, sr, channels, start=0.0, dur=None):
    """Read any audio file ffmpeg understands as float samples."""
    cmd = ["ffmpeg", "-v", "error", "-ss", f"{start:.6f}"] + (["-t", f"{dur:.6f}"] if dur else []) + \
        ["-i", str(path), "-f", "f32le", "-ac", str(channels), "-ar", str(sr), "-"]
    raw = np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, "<f4").astype(np.float64)
    return raw.reshape(-1, channels) if channels > 1 else raw


def tempo(path):
    """Tempo, beat phase and a bar-by-bar energy outline of a track.

    Onsets come from spectral flux. A coarse tempo comes from the autocorrelation of
    the onset curve; it is then refined by sliding a comb of beat positions over the
    whole track, because a film this long needs the tempo to a hundredth of a BPM.
    """
    sr, hop, win = 22050, 256, 1024
    x = decode(path, sr, 1)
    frames = np.lib.stride_tricks.sliding_window_view(x, win)[::hop]
    mag = np.log1p(100 * np.abs(np.fft.rfft(frames * np.hanning(win), axis=1)))
    flux = np.maximum(0, np.diff(mag, axis=0))
    freqs = np.fft.rfftfreq(win, 1 / sr)
    env = flux.sum(axis=1)
    low = flux[:, freqs < 180].sum(axis=1)
    k = int(0.5 * sr / hop)
    env = np.maximum(0, env - np.convolve(env, np.ones(k) / k, "same"))
    fps = sr / hop
    idx = np.arange(len(env))

    size = 1 << int(np.ceil(np.log2(2 * len(env))))
    ac = np.fft.irfft(np.abs(np.fft.rfft(env, size)) ** 2)[: len(env)]
    grid = np.arange(70, 190, 0.1)
    lags = 60 / grid * fps
    strength = sum(np.interp(lags * m, idx, ac) for m in (1, 2, 4)) * np.exp(-0.5 * (np.log2(grid / 120) / 0.8) ** 2)
    coarse = grid[np.argmax(strength)]

    def comb(bpm):
        period = 60 / bpm * fps
        best = (0.0, 0.0)
        for phase in np.linspace(0, period, 48, endpoint=False):
            total = np.interp(np.arange(phase, len(env) - 1, period), idx, env).sum()
            if total > best[0]:
                best = (total, phase)
        return best

    fine = np.arange(coarse - 1.2, coarse + 1.2, 0.01)
    scores = [comb(b) for b in fine]
    bpm = fine[int(np.argmax([sc[0] for sc in scores]))]
    if abs(bpm - round(bpm)) < 0.06:
        bpm = float(round(bpm))  # generated tracks are almost always on a whole number
    period = 60 / bpm * fps
    phase = comb(bpm)[1]
    beats = np.arange(phase, len(env) - 1, period)

    # Which beat of four carries the bar: the one where the low end hits hardest.
    lows = np.interp(beats, idx, np.convolve(low, np.ones(5) / 5, "same"))
    down = int(np.argmax([lows[j::4].sum() for j in range(4)]))
    bars = beats[down::4] / fps
    hop_s = hop / sr
    rms = np.sqrt(np.convolve(x ** 2, np.ones(hop) / hop, "same")[::hop][: len(env)])
    outline = []
    for a, b in zip(bars[:-1], bars[1:]):
        i, j = int(a / hop_s), int(b / hop_s)
        outline.append((a, 20 * np.log10(rms[i:j].mean() + 1e-9), lows[down::4][len(outline)]))
    return {"bpm": float(bpm), "beat": 60 / float(bpm), "first_beat": float(phase / fps), "bars": outline, "duration": len(x) / sr}


def analyze(path):
    info = tempo(path)
    print(f"{path}: {info['duration']:.1f}s, {info['bpm']:.2f} BPM (beat {info['beat']:.4f}s), first beat at {info['first_beat']:.3f}s")
    print("bar  starts   level   low-end hit")
    top = max(b[2] for b in info["bars"]) or 1
    for n, (at, level, hit) in enumerate(info["bars"], 1):
        print(f"{n:3d} {at:7.2f}s {level:6.1f} dB  {'#' * int(24 * hit / top)}")
    return info


def fit(path, start):
    """Put the film on this track's beat: write track.json for index.html to pick up."""
    info = tempo(path)
    beat = info["beat"]
    # The film was cut for a beat near 0.4s; use the track's beat, its half or its double, whichever is nearest.
    beat = min((beat / 2, beat, beat * 2), key=lambda b: abs(np.log(b / 0.4)))
    out = {"beat": round(beat, 5), "bpm": round(info["bpm"], 2), "start": start}
    TRACK.write_text(json.dumps(out, indent=1) + "\n")
    print(f"{info['bpm']:.2f} BPM: the film will run on a {beat:.5f}s beat, music from {start:.3f}s")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--analyze", metavar="TRACK", help="print a track's tempo and bar outline, then stop")
    ap.add_argument("--fit", metavar="TRACK", help="write track.json so the film runs on this track's beat")
    ap.add_argument("--music", metavar="TRACK", help="use this track as the music, under a few unpitched effects")
    ap.add_argument("--start", type=float, default=None, help="where in the track the film begins, in seconds")
    ap.add_argument("--fx-db", type=float, default=0.0, help="effects level over a track, in dB")
    args = ap.parse_args()
    if args.analyze:
        analyze(args.analyze)
        return
    if args.fit:
        fit(args.fit, args.start or 0.0)
        return

    mix = Mix()
    effects(mix, music=bool(args.music))
    fx = mix.dry + 0.8 * reverb(mix.wet)
    target = TARGET_LUFS
    if args.music:
        saved = json.loads(TRACK.read_text()) if TRACK.exists() else {}
        start = args.start if args.start is not None else saved.get("start", 0.0)
        music = decode(args.music, SR, 2, start, DUR)
        music = np.pad(music, ((0, max(0, N - len(music))), (0, 0)))[:N]
        # The track carries the film; the effects sit just under it.
        music *= 0.16 / np.sqrt(np.mean(music ** 2))
        audio = music + fx * 1.5 * 10 ** (args.fx_db / 20)
        target = -14.0   # a finished rock master sits louder than the synthesized score
    else:
        score(mix)
        audio = mix.dry + 0.8 * reverb(mix.wet)
    audio = np.stack([band(audio[:, ch], 28, 0) for ch in range(2)], axis=1)

    # Over a track, the band plays on through the last hit and the whole mix fades out under the
    # closing shot: one long, even fade. The synthesized score ends on its own chord, so it only
    # needs trimming with the picture.
    final = next((e["t"] for e in CUES["events"] if e["k"] == "final"), None)
    if args.music and final is not None:
        tail = int((final + BEAT / 2) * SR)
        audio[tail:] *= (1 - np.linspace(0, 1, N - tail)[:, None]) ** 2.2
    else:
        tail = int(next(e["t"] for e in CUES["events"] if e["k"] == "end") * SR)
        audio[tail:] *= np.linspace(1, 0, N - tail)[:, None] ** 1.5
    audio[: int(0.02 * SR)] *= np.linspace(0, 1, int(0.02 * SR))[:, None]

    # Level: measure, move to the streaming target, then catch any peaks with a soft limiter.
    audio /= np.max(np.abs(audio)) * 1.2
    write(OUT, audio)
    for _ in range(3):
        gain = 10 ** ((target - loudness(OUT)) / 20)
        over = np.mean(np.abs(audio * gain) > 0.7)
        audio = np.tanh(audio * gain * 1.1) / 1.1
        audio *= min(1.0, 0.89 / np.max(np.abs(audio)))
        write(OUT, audio)
    print(f"samples the limiter shaped on the last pass: {over:.4%}")
    peak = 20 * np.log10(np.max(np.abs(audio)))
    print(f"Wrote {OUT}: {DUR:.1f}s, {loudness(OUT):.1f} LUFS, peak {peak:.1f} dBFS, {len(CUES['events'])} cues")


if __name__ == "__main__":
    sys.exit(main())
