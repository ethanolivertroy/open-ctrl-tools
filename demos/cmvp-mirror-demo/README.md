# NIST CMVP Mirror Social Demo

A 53-second, 1920×1080 @ 60fps video (H.264 with an AAC stereo soundtrack) showing how to build a local NIST CMVP mirror with [`tools/nist-cmvp-api`](../../tools/nist-cmvp-api) and Firecrawl Local, then answer certificate questions from the JSON it writes. It is cut to a rock track, and the flame crawler plays guitar through it.

## Deliverable

- [`cmvp-mirror-demo.mp4`](./cmvp-mirror-demo.mp4)

## Scenes

The film is written in beats, not seconds. One beat is 0.39965 seconds (150.13 BPM), read from [`track.json`](./track.json).

1. **Hook (beats 0–20, `0.0s – 8.0s`)** — "Is that crypto module actually FIPS-validated?" over the track's build-up. The number of certificates NIST lists lands on the opening crash (beat 8), with a ledger of real rows from the mirror.
2. **The prompt (beats 20–36, `8.0s – 14.4s`)** — the one request to give a coding agent, typed through the drum fill. Enter is pressed on the drop (beat 28) and the crawler wakes up playing.
3. **The run (beats 36–60, `14.4s – 24.0s`)** — `firecrawl-local serve`, the health check, `scraper.py`, and `validate_api.py`. The track along the bottom is a guitar neck: the crawler walks one fret per beat and turns one NIST page into JSON on every beat, strumming as it goes.
4. **The result (beats 60–68, `24.0s – 27.2s`)** — the `api/` directory and one certificate record.
5. **Three decisions (beats 68–104, `27.2s – 41.6s`)** — a product's certificates, a single certificate lookup, and modules with ML-KEM, each as one `jq` command, twelve beats apiece with the verdict on beat 6.
6. **Call to action (beats 104–132, `41.6s – 52.8s`)** — repository URL. The crawler's last pose lands on the downbeat at beat 124, and the music fades out evenly over the two bars that follow.

## Where the on-screen data comes from

Nothing in the terminal, file listing, certificate record, or result tables is typed by hand. `build_data.py` reads a real run directory and writes `data.json`, which `index.html` renders. It also runs the validator and the three `jq` commands, and records how long each took.

The committed `data.json` is from a first run with an empty cache on December 3, 2026. NIST listed 5,594 certificates (771 active, 4,823 historical) and the run wrote 2,340 certificate files in 13 minutes. The scraper deferred the other 3,254 because it found no algorithm table in their Security Policy, so they are absent from that mirror. The guitar neck in scene 3 shows kept and deferred pages in that proportion, and it follows the data if a later run keeps more.

The flame character is original artwork drawn in `index.html`. It is not a Firecrawl logo or mascot.

## Look

Warm black background, off-white text, and one accent color (`#ff5a2b`) kept for the focal element of each scene: the italic word in a title, the count of files written, an active status, the crawler, the strings it has already played. Titles are Instrument Serif, labels and values are Geist, and Geist Mono is used only for commands, paths, and data. There are no gradients, glows, or shadows. Motion uses a strong ease-out for entrances and no bounce. The crawler nods and strums on every beat, the neck's strings shake on each strum and settle, and the whole frame takes a small knock on the hits that matter (the crash, the drop, validation passing, the last downbeat).

## Sound

The music is "Neon Roll Up (Stingwave Cut)" by hackIDLE, the repository author's own track. It is not committed (`assets/` and `*.mp3` are ignored), so put a copy at `assets/track.mp3` to rebuild the soundtrack.

`make_audio.py` does three things with it:

- `--analyze` prints the tempo and a bar-by-bar outline, to find the bar to start on.
- `--fit` writes `track.json`: the beat length and the downbeat the film opens on (1.9696s into the track).
- `--music` builds `assets/soundtrack.wav`: the track from that downbeat, faded out over the last two bars, and a few unpitched effects underneath (keystrokes, a tap for each page turned, a thud on the big hits), leveled to about -14 LUFS.

The effect cues are not typed in by hand. `index.html` builds a list of every sound from the same beat constants that drive the animation, and `node render.mjs events` writes it to `assets/events.json`.

Alignment was checked by measurement on the encoded file: from the crash to the last downbeat the audio's hits sit a median 1 ms from the film's beat grid, four in five of them within 5 ms, and each picture cue appears on the first frame after its beat.

To use a different track, run `--analyze` and `--fit` on it and re-render; every scene length follows the new beat. Without `--music`, `make_audio.py` synthesizes a score with NumPy instead.

## Re-rendering

Requirements: Node.js `>=22`, Playwright with Chromium, Python 3 with Pillow and NumPy, `jq`, and `ffmpeg`.

```bash
cd demos/cmvp-mirror-demo
mkdir -p assets

# 1. Stage fonts: Geist and Geist Mono from apps/myctrl, Instrument Serif (OFL) from Google Fonts
cp ../../apps/myctrl/public/fonts/Geist{,Mono}Variable.woff2 assets/
cp /path/to/InstrumentSerif-{Regular,Italic}.ttf assets/

# 2. Run the scraper in a copy of tools/nist-cmvp-api, following its guide, and capture three files there:
#      serve.log    output of `FIRECRAWL_CLOUD=off firecrawl-local serve`
#      health.json  curl -fsS http://127.0.0.1:3002/health
#      scrape.tsv   scraper output as "<elapsed seconds>\t<line>"
python3 build_data.py /path/to/run

# 3. Put the film on the track's beat (writes track.json)
python3 make_audio.py --fit assets/track.mp3 --start 1.9696

# 4. Check keyframes, then render all frames
node render.mjs qa
node render.mjs full

# 5. Build the soundtrack from the film's cue list
node render.mjs events
python3 make_audio.py --music assets/track.mp3

# 6. Encode
ffmpeg -y -framerate 60 -i frames_out/%05d.jpg -i assets/soundtrack.wav \
  -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -r 60 \
  -c:a aac -b:a 192k -shortest -movflags +faststart \
  cmvp-mirror-demo.mp4
```

Set `PLAYWRIGHT_PATH` or `CHROME_PATH` if Playwright or Chrome are installed outside the default resolution paths.

## License

MIT License. See [`LICENSE`](./LICENSE).
