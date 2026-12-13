#!/usr/bin/env bash
# Woodshed film: prep (per-beat clips from the takes), render (Remotion, silent), mix (app audio + voice), review frames.
# Run the whole thing under the shared lock: flock <video-kit>/render.lock ./render.sh
#   ./render.sh                 # prep render mix frames
#   STEPS="mix frames" ./render.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here"
STEPS="${STEPS:-prep render mix frames}"
LIMIT=(systemd-run --user --scope -q -p CPUQuota=200% -p MemoryMax=3G nice -n 19)
SILENT=work/story-silent.mp4
OUT=out/woodshed-demo.mp4
step() { [[ " $STEPS " == *" $1 "* ]]; }
mkdir -p out work
if step prep; then
  python3 -I prep.py
fi
if step render; then
  (cd film && "${LIMIT[@]}" node_modules/.bin/remotion render src/index.ts story "../$SILENT" \
    --codec h264 --crf 17 --x264-preset medium --pixel-format yuv420p --muted \
    --concurrency "${CONCURRENCY:-1}" --offthreadvideo-cache-size-in-bytes 200000000 \
    --offthreadvideo-video-threads 1 --timeout 120000 ${FRAMES:+--frames "$FRAMES"} --log error)
fi
if step mix; then
  "${LIMIT[@]}" python3 -I mix.py "$SILENT" "$OUT" work/mix
fi
if step frames; then
  rm -rf work/frames && mkdir -p work/frames
  "${LIMIT[@]}" ffmpeg -nostdin -v error -i "$OUT" -vf "fps=1/2,scale=960:-2" -q:v 3 -start_number 0 work/frames/t%02d.jpg
  ls work/frames | wc -l | xargs echo "review frames:"
fi
ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT" 2>/dev/null | xargs echo "$OUT"
