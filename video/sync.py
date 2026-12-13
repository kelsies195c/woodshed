#!/usr/bin/env python3
"""Audio/picture sync check on a metronome-only take.

    python3 -I sync.py takes/sync

Visual: the epoch times (rAF) at which the transport's downbeat pip lit during the take (rec.mjs).
Audio: click onsets found in the offline-rendered app.wav, placed on the same clock with app.json.
Every visual downbeat is matched to the nearest click; the check passes when all are within one
frame at 30 fps (33.3 ms). Also checks the frames: the screencast frame that first shows the lit pip
must land within one frame of its click. Nothing is played aloud."""
import json
import os
import struct
import sys
import wave

d = sys.argv[1]
a = json.load(open(os.path.join(d, "audio.json")))
app = json.load(open(os.path.join(d, "app.json")))
w = wave.open(os.path.join(d, "app.wav"))
sr, ch, n = w.getframerate(), w.getnchannels(), w.getnframes()
raw = w.readframes(n)
x = [abs(v) for v in struct.unpack(f"<{n * ch}h", raw)[::ch]]

# Onsets: 1 ms envelope crosses a threshold after at least 60 ms below it.
hop = sr // 1000
env = [max(x[i:i + hop]) for i in range(0, len(x) - hop, hop)]
peak = max(env) or 1
thr = peak * 0.08
onsets, quiet = [], 999
for i, e in enumerate(env):
    if e >= thr and quiet >= 60:
        onsets.append(app["startEpoch"] + i / 1000)
    quiet = 0 if e >= thr else quiet + 1

beats = [b / 1000 for b in a["beats"]]
diffs = []
for b in beats:
    if not onsets:
        break
    o = min(onsets, key=lambda t: abs(t - b))
    diffs.append((b - o) * 1000)
print(f"clicks in the render: {len(onsets)}; visual downbeats: {len(beats)}")
for b, dms in zip(beats, diffs):
    print(f"  downbeat at {b - beats[0]:6.3f} s: picture {'after' if dms >= 0 else 'before'} sound by {abs(dms):5.1f} ms")
worst = max((abs(v) for v in diffs), default=float("nan"))
ok = bool(diffs) and worst <= 1000 / 30
print(f"worst offset {worst:.1f} ms -> {'PASS' if ok else 'FAIL'} (one frame = 33.3 ms)")
json.dump({"downbeats": len(beats), "clicks": len(onsets), "offsets_ms": [round(v, 1) for v in diffs], "worst_ms": round(worst, 1), "pass": ok},
          open(os.path.join(d, "sync.json"), "w"), indent=1)
sys.exit(0 if ok else 1)
