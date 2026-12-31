#!/usr/bin/env bash
# Renders the promo with today's package counts.
#
#   ./render.sh              both cuts: out/openctrl-promo.mp4 and out/openctrl-promo-vertical.mp4
#   ./render.sh wide|tall    one of them
#
# The counts come from the catalog on origin/main and are written to counts.json. To set them
# by hand, edit counts.json and run COUNTS=keep ./render.sh. Nothing else has to change when the
# catalog grows: the total and its layout follow the five numbers.
#
#   BLOODSHOT=/path   the Bloodshot checkout to build in (default /opt/bloodshot)
#   SITE=/path        an apps/openctrl checkout; set it to redraw fonts and sprites from the site
#   PYTHON=/path      a Python with numpy, to rebuild the vertical cut's plates in media/tall when
#                     they are missing (they are not committed), and with fonttools, brotli and
#                     pillow when SITE is set
#
# The pre-render check is skipped on purpose. It cannot see the footage or the sprites behind the
# type, so it reads the titles' offset shadows and the white lines on the earth as low contrast.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bloodshot="${BLOODSHOT:-/opt/bloodshot}"
which="${1:-both}"

if [ "${COUNTS:-}" != keep ]; then
  repo="$(git -C "$here" rev-parse --show-toplevel)"
  git -C "$repo" fetch -q origin main || echo "render.sh: could not fetch; counting the origin/main already here" >&2
  (cd "$repo" && python3 "$here/counts.py" --git origin/main) > "$here/counts.json.new"
  mv "$here/counts.json.new" "$here/counts.json"
fi
echo "counts: $(cat "$here/counts.json")"

if [ -n "${SITE:-}" ]; then
  "${PYTHON:-python3}" "$here/assets/build_assets.py" "$SITE" "$here/assets/out"
fi
[ -f "$here/media/music_a.wav" ] || ffmpeg -v error -y -i "$here/media/music_a.mp3" -ar 48000 -ac 2 -c:a pcm_s16le "$here/media/music_a.wav"

if [ "$which" != wide ]; then
  for plate in v3_assemble v4_world v5_toolbox v6_run; do
    [ -f "$here/media/tall/$plate.mp4" ] || { "${PYTHON:-python3}" "$here/tall_plates.py"; break; }
  done
fi

cp "$here/film/openctrl_promo.blood" "$bloodshot/src/examples/flagship/"
mkdir -p "$here/out"
cd "$bloodshot"
# Bloodshot's C sources need #embed, so a Clang older than 19 will not build them.
export BLOOD_CC="${BLOOD_CC:-clang-20}" CC="${CC:-clang-20}" OCT_DIR="$here"
render() {
  ./scripts/bloodshot render openctrl_promo "$1" --no-verify --shutter-samples 1 --preset master --fps 24 \
    --params-json "$here/counts.json" --set "VERTICAL=$2" --size "$3"
}
case "$which" in
  wide) render "$here/out/openctrl-promo.mp4" false 1920x1080 ;;
  tall) render "$here/out/openctrl-promo-vertical.mp4" true 1080x1920 ;;
  both) render "$here/out/openctrl-promo.mp4" false 1920x1080
        render "$here/out/openctrl-promo-vertical.mp4" true 1080x1920 ;;
  *) echo "usage: render.sh [wide|tall|both]" >&2; exit 2 ;;
esac
