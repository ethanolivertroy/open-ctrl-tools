import json
import os
import subprocess
import sys
import tempfile
import wave
import numpy as np

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
TRACK_PATH = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ASSETS_DIR, "track.m4a")
OUT_PATH = os.path.join(ASSETS_DIR, "audio_env.json")

FPS = 60
SR = 22050
START_SEC = 9.77
READ_SEC = 46.5

BEAT = 0.3947392
BAR = 4.0 * BEAT
DROP = 3.0
DURATION = DROP + 27.0 * BAR


def main():
    with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-ss",
                str(START_SEC),
                "-t",
                str(READ_SEC),
                "-i",
                TRACK_PATH,
                "-ac",
                "1",
                "-ar",
                str(SR),
                tmp.name,
            ],
            check=True,
        )
        with wave.open(tmp.name, "rb") as w:
            assert w.getframerate() == SR
            raw = w.readframes(w.getnframes())
    samples = np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0

    total_frames = round(DURATION * FPS)
    win_size = 1024
    hann = np.hanning(win_size)
    freqs = np.fft.rfftfreq(win_size, 1.0 / SR)
    bass_mask = (freqs >= 30.0) & (freqs <= 160.0)

    raw_bass = np.zeros(total_frames, dtype=np.float64)
    raw_energy = np.zeros(total_frames, dtype=np.float64)
    hop = SR / FPS

    for i in range(total_frames):
        center = int(round(i * hop))
        start = center - win_size // 2
        end = start + win_size
        if start < 0:
            chunk = np.pad(samples[0:end], (-start, 0))
        elif end > len(samples):
            chunk = np.pad(samples[start : len(samples)], (0, end - len(samples)))
        else:
            chunk = samples[start:end]
        if len(chunk) < win_size:
            chunk = np.pad(chunk, (0, win_size - len(chunk)))

        rms_hop = int(round(hop))
        s0 = max(0, center - rms_hop // 2)
        s1 = min(len(samples), s0 + rms_hop)
        seg = samples[s0:s1]
        raw_energy[i] = float(np.sqrt(np.mean(seg * seg))) if len(seg) else 0.0

        spec = np.abs(np.fft.rfft(chunk * hann))
        raw_bass[i] = float(np.sqrt(np.mean(spec[bass_mask] ** 2)))

    def normalize_and_smooth(arr, attack, release, floor_pct=10, ceil_pct=99.2):
        lo = float(np.percentile(arr, floor_pct))
        hi = float(np.percentile(arr, ceil_pct))
        span = max(1e-9, hi - lo)
        norm = np.clip((arr - lo) / span, 0.0, 1.0)
        out = np.zeros_like(norm)
        prev = 0.0
        for idx, val in enumerate(norm):
            alpha = attack if val > prev else release
            prev = prev + alpha * (val - prev)
            out[idx] = prev
        return [round(float(v), 2) for v in out]

    bass = normalize_and_smooth(raw_bass, attack=0.65, release=0.22, floor_pct=12, ceil_pct=98.8)
    energy = normalize_and_smooth(raw_energy, attack=0.45, release=0.18, floor_pct=8, ceil_pct=99.0)

    payload = {
        "fps": FPS,
        "bpm": 152.0,
        "beat": BEAT,
        "bar": BAR,
        "drop": DROP,
        "duration": DURATION,
        "frames": total_frames,
        "bass": bass,
        "energy": energy,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))

    pre_drop_bass = float(np.mean(bass[60:170]))
    post_drop_bass = float(np.mean(bass[180:300]))
    print(f"Wrote {OUT_PATH}: {total_frames} frames, duration={DURATION:.4f}s")
    print(f"Pre-drop bass avg={pre_drop_bass:.2f}, Post-drop bass avg={post_drop_bass:.2f}")
    print(f"Drop window bass[176..186]={bass[176:186]}")


if __name__ == "__main__":
    main()
