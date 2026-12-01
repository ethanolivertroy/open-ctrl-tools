# myctrl.tools New UI Social Launch Demo

Rendered **1920×1080 @ 60fps** (`45.63s`, H.264 + 48 kHz AAC) product launch video and deterministic HTML/CDP rendering pipeline for [`apps/myctrl`](../../apps/myctrl) ([myctrl.tools](https://myctrl.tools)).

## Deliverable

- [`myctrl-new-ui-demo.mp4`](./myctrl-new-ui-demo.mp4) — final encoded 1080p60 MP4 synced to a 152 BPM soundtrack (drop at `3.00s`, bar duration `1.579s`).

## Scenes Covered

1. **Brand Hook (`0.00s – 3.00s`)** — Animated `myctrl` toggle switch flip, masked Geist typography over the site's pixel-dithered `nebula-veil` sky sprite sheet, and an iris expansion on the drop.
2. **Homepage & Animated Sky (`3.00s – 7.74s`)** — Live 2× Retina (`2560×1440`) capture showing the cosmic sky switcher and scroll transition.
3. **Instant Command Search (`7.74s – 14.05s`)** — Interactive `/` keycap prop followed by zoomed command-palette search (`AC-2`) with a synced keystroke HUD.
4. **Control Detail (`14.05s – 18.79s`)** — Framework pills leading into NIST SP 800-53 `AC-2 — Account Management`.
5. **GRC Explorer Comparison (`18.79s – 25.11s`)** — Split-screen divider + double-door `clip-path` reveal into side-by-side NIST 800-53 vs. FedRAMP Rev 5 comparison and `Family breakdown`.
6. **Live Grok Voice (`25.11s – 36.16s`)** — Audio-reactive `Voice` prop + 2.5× Retina (`3200×1800`) capture of the live `VoiceSessionView` pane executing `get_control_context` (driven in Playwright via a local `wss://api.x.ai/v1/realtime` replay) paired with synced editorial callouts.
7. **Four Themes & Finale (`36.16s – 45.63s`)** — Directional `clip-path` curtain wipes across Catppuccin Mocha, Clean Light, Dark Monochrome, and Black & White, pulling back into a 2×2 quad-grid mosaic before the closing `myctrl.tools` toggle lockup.

## Re-rendering Locally

Requirements: Node.js `>=22`, Playwright, Chrome/Chromium, Python 3 (`numpy`, `pillow`), and `ffmpeg`.

```bash
cd demos/myctrl-new-ui-demo
mkdir -p assets/motion

# 1. Stage Geist fonts and dithered sky sprite sheets from apps/myctrl
cp ../../apps/myctrl/public/fonts/GeistVariable.woff2 assets/
cp ../../apps/myctrl/public/fonts/GeistMonoVariable.woff2 assets/
cp ../../apps/myctrl/public/img/motion/{nebula-veil,whirlpool,orbital-horizon}.webp assets/motion/

# 2. Extract 60 Hz bass & energy reactivity from your soundtrack (dropped at 3.00s from -ss 9.77)
python3 prep_audio.py /path/to/track.m4a

# 3. Capture fresh high-DPI clips and theme stills from https://myctrl.tools
node capture.mjs all

# 4. Run visual QA sheets, then render all 2,738 frames @ 60fps
node render.mjs qa
node render.mjs full

# 5. Encode and mux 1080p60 MP4
ffmpeg -y -framerate 60 -i frames_out/%05d.jpg \
  -ss 9.77 -t 45.6318 -i /path/to/track.m4a \
  -map 0:v -map 1:a -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p -r 60 \
  -af "afade=t=in:st=0:d=0.25,afade=t=out:st=43.932:d=1.7" \
  -c:a aac -b:a 256k -shortest -movflags +faststart \
  myctrl-new-ui-demo.mp4
```

Set `PLAYWRIGHT_PATH` and/or `CHROME_PATH` if Playwright or Chrome are installed outside default resolution paths.

## License

MIT License. See [`LICENSE`](./LICENSE).
