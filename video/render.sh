#!/usr/bin/env bash
# Woodshed film: prep (per-beat clips from the takes), render (Remotion, silent), mix (app audio + voice), review frames.
# Run the whole thing under the shared lock: flock <job tmp>/heavy.lock ./render.sh (wait while the 1-min load is > 20)
#   ./render.sh                 # prep render mix frames
#   STEPS="mix frames" ./render.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here"
STEPS="${STEPS:-prep render mix frames}"
# machine rules: one heavy job at a time (flock heavy.lock around the whole script), 300% CPU, 3 GB, lowest priority
LIMIT=(systemd-run --user --scope -q -p CPUQuota=300% -p MemoryMax="${RENDER_MEM:-3G}" nice -n 19 ionice -c3)
# FILM picks the cut: v2 (timeline.json, composition "story") or v3/v4 (timeline-vN.json, "story-vN", clips/vN/)
FILM=${FILM:-v2}
if [[ $FILM == v2 ]]; then TL=film/src/timeline.json; COMP=story; CLIPS=""; else TL=film/src/timeline-$FILM.json; COMP=story-$FILM; CLIPS=$FILM; fi
export FILM_TL=$TL CLIPS
SILENT=work/story-$FILM-silent.mp4
OUT=${OUT:-out/woodshed-demo-$FILM.mp4}
step() { [[ " $STEPS " == *" $1 "* ]]; }
mkdir -p out work
if step prep; then
  python3 -I prep.py
fi
if step render; then
  # Rendered in chunks (one Remotion process each) and joined: one long process outgrows the 3 GB limit.
  total=$(python3 -c "import json;t=json.load(open('$TL'));print(round(t['duration']*t['fps']))")
  chunk=${CHUNK:-400}
  # FROM/TO (frames, chunk-aligned) re-render only those chunks and keep the others
  from=${FROM:-0}; to=${TO:-$total}
  [[ -z ${FROM:-} ]] && rm -f work/part-$FILM-*.mp4
  for ((s0 = from; s0 < to; s0 += chunk)); do
    e0=$(( s0 + chunk - 1 < total - 1 ? s0 + chunk - 1 : total - 1 ))
    part=$(printf "work/part-$FILM-%04d.mp4" "$s0")
    (cd film && "${LIMIT[@]}" node_modules/.bin/remotion render src/index.ts "$COMP" "../$part" \
      --codec h264 --crf 17 --x264-preset medium --pixel-format yuv420p --muted \
      --concurrency 1 --offthreadvideo-cache-size-in-bytes 100000000 \
      --offthreadvideo-video-threads 1 --timeout 120000 --frames "$s0-$e0" --log error)
    echo "rendered frames $s0-$e0"
  done
  ls work/part-$FILM-*.mp4 | sort | sed "s|^work/\(.*\)|file '\1'|" > work/parts-$FILM.txt
  "${LIMIT[@]}" ffmpeg -nostdin -v error -y -f concat -safe 0 -i work/parts-$FILM.txt -c copy "$SILENT"
fi
if step mix; then
  "${LIMIT[@]}" python3 -I mix.py "$SILENT" "$OUT" work/mix-$FILM
fi
if step frames; then
  rm -rf work/frames-$FILM && mkdir -p work/frames-$FILM
  "${LIMIT[@]}" ffmpeg -nostdin -v error -i "$OUT" -vf "fps=1/2,scale=960:-2" -q:v 3 -start_number 0 work/frames-$FILM/t%02d.jpg
  ls work/frames-$FILM | wc -l | xargs echo "review frames:"
fi
ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT" 2>/dev/null | xargs echo "$OUT"
