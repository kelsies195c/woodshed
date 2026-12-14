#!/usr/bin/env python3
"""Soundtrack of the Woodshed film: the app's own audio under the picture, the voice on top.

    python3 -I mix.py PICTURE.mp4 OUT.mp4 WORKDIR

- App bus: for every beat, the same segments of the take's offline render (takes/<take>/app.wav, placed on the
  take clock with app.json) are cut and laid at the beat's film time, with 15 ms fades at every cut. The demo
  player's strums and notes are in the engine log too (demoPlay), so what the listener heard is what the film plays.
  No music bed: the playing is the soundtrack.
- Voice: every vo/<line>.wav, leading silence cut, levelled to -20 LUFS, at its cue.
- The app bus is levelled to -21 LUFS and ducked about 8 dB under the voice (sidechaincompress).
- The sum is normalised to -16 LUFS integrated, true peak -1.5 dB, AAC 192k, metadata stripped.
Prints loudness numbers only. Nothing is played on the speakers."""
import json
import os
import re
import subprocess
import sys

picture, out, work = sys.argv[1:4]
here = os.path.dirname(os.path.abspath(__file__))
TL = json.load(open(os.path.join(here, os.environ.get("FILM_TL", "film/src/timeline.json"))))
os.makedirs(work, exist_ok=True)
DUR = TL["duration"]
LUFS = TL.get("lufs", -16)
TP = TL.get("tp", -1.5)  # the AAC encode adds a few tenths over the limiter
LRA = TL.get("lra", 11)  # loudnorm stays linear only when the input range fits under it
SR = 48000
NICE = ["systemd-run", "--user", "--scope", "-q", "-p", "CPUQuota=200%", "-p", "MemoryMax=3G", "nice", "-n", "19"]


def ff(*args):
    subprocess.run(NICE + ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def lufs(path, extra=None):
    err = subprocess.run(["ffmpeg", "-nostdin", "-nostats", *(extra or []), "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    summary = err[err.rfind("Summary:"):]
    i = float(re.search(r"I:\s+(-?[0-9.inf]+) LUFS", summary).group(1))
    peak = re.search(r"Peak:\s+(-?[0-9.inf]+) dBFS", summary)
    return i, (peak.group(1) if peak else "?")


def take_t0(take):
    """Epoch of the take master's first frame (encode.py rebased events.json to it)."""
    rebased = json.load(open(os.path.join(here, "takes", take, "events.json")))
    raw = [json.loads(l) for l in open(os.path.join(here, "takes", take, "events.jsonl"))]
    return raw[0]["t"] - rebased[0]["t"]


# 1. App bus.
pieces = []
for name, b in TL["beats"].items():
    if b.get("silent"):  # nothing plays in this beat (v4 share: after the stop), and the take has no engine log
        continue
    take = b["take"]
    app = json.load(open(os.path.join(here, "takes", take, "app.json")))
    off = app["startEpoch"] - take_t0(take)  # app.wav second 0 on the take clock
    at = b["at"]
    for a, e, _ in b["segs"]:
        pieces.append((os.path.join(here, "takes", take, "app.wav"), a - off, e - a, at))
        at += e - a

# Summed in numpy: ffmpeg's amix can end early on many delayed, padded pieces (it cut a 62.9 s bus to 54.2 s).
import wave
import numpy as np


def read_wav(path, _c={}):
    if path not in _c:
        with wave.open(path) as w:
            assert w.getsampwidth() == 2 and w.getframerate() == SR, path
            a = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768
            _c[path] = a.reshape(-1, w.getnchannels()) if w.getnchannels() == 2 else np.repeat(a[:, None], 2, axis=1)
    return _c[path]


bus = np.zeros((int(round(DUR * SR)), 2), dtype=np.float32)
fade = int(0.015 * SR)
used = 0
for src, start, dur, at in pieces:
    if start < 0:  # before the first engine event: silence
        at, dur, start = at - start, dur + start, 0.0
    a = read_wav(src)
    s0, n = int(round(start * SR)), int(round(dur * SR))
    if n <= fade * 2:  # nothing of this piece reaches the engine's first sound
        continue
    seg = a[s0:s0 + n].copy()
    if len(seg) <= fade * 2:
        continue
    ramp = np.linspace(0, 1, fade, dtype=np.float32)[:, None]
    seg[:fade] *= ramp
    seg[-fade:] *= ramp[::-1]
    o = int(round(at * SR))
    seg = seg[:max(0, len(bus) - o)]
    bus[o:o + len(seg)] += seg
    used += 1
app_bus0 = os.path.join(work, "app-bus0.wav")
with wave.open(app_bus0, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((np.clip(bus, -1, 1) * 32767).astype("<i2").tobytes())
chains = [None] * used
i, _ = lufs(app_bus0)
app_bus = os.path.join(work, "app-bus.wav")
ff("-i", app_bus0, "-af", f"volume={-21 - i:.2f}dB", app_bus)
print(f"app bus: {len(chains)} pieces, {i:.1f} -> {lufs(app_bus)[0]:.1f} LUFS")

# 2. Voice.
lines = []
for key, at in TL["vo"].items():
    src = os.path.join(here, TL.get("voDir", "vo"), f"{key}.wav")
    tmp = os.path.join(work, f"vo-{key}-a.wav")
    ff("-i", src, "-af", "silenceremove=start_periods=1:start_threshold=-45dB:stop_periods=-1:stop_duration=0.4"
       ":stop_threshold=-40dB:stop_silence=0.35,atempo=1.04", "-ar", str(SR), "-ac", "1", tmp)
    li, _ = lufs(tmp)
    lev = os.path.join(work, f"vo-{key}.wav")
    ff("-i", tmp, "-af", f"volume={-20 - li:.2f}dB", "-ar", str(SR), "-ac", "1", lev)
    d = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", lev], capture_output=True, text=True).stdout)
    lines.append((key, at, lev, d))
    print(f"vo {key}: {at:.2f}-{at + d:.2f} s")
for (k1, a1, _, d1), (k2, a2, _, _) in zip(lines, lines[1:]):
    if a1 + d1 > a2 - 0.15:
        print(f"  WARNING: {k1} runs into {k2}")
vin, vch = [], []
for n, (key, at, lev, d) in enumerate(lines):
    vin += ["-i", lev]
    ms = int(round(at * 1000))
    vch.append(f"[{n}:a]adelay={ms}|{ms},apad=whole_dur={DUR}[v{n}]")
vo_bus = os.path.join(work, "vo-bus.wav")
if not lines:  # a film without a voice (v4): a silent voice bus keeps the chain below unchanged
    ff("-f", "lavfi", "-i", f"anullsrc=r={SR}:cl=stereo", "-t", f"{DUR}", vo_bus)
else:
  ff(*vin, "-filter_complex", ";".join(vch) + ";" + "".join(f"[v{n}]" for n in range(len(lines)))
   + f"amix=inputs={len(lines)}:normalize=0:duration=longest,atrim=0:{DUR}[o]", "-map", "[o]", "-ar", str(SR), "-ac", "2", vo_bus)

# 3. Duck the app under the voice, sum, normalise.
ducked = os.path.join(work, "app-ducked.wav")
ff("-i", app_bus, "-i", vo_bus, "-filter_complex", "[1:a]asplit=1[sc];[0:a][sc]sidechaincompress=threshold=0.02:ratio=3.5:attack=15:release=500:knee=3[d]",
   "-map", "[d]", ducked)
red = []
for _, at, _, d in lines:
    if d > 1.2:
        a, b = at + 0.3, at + d - 0.3
        red.append(lufs(app_bus, ["-ss", f"{a:.2f}", "-to", f"{b:.2f}"])[0] - lufs(ducked, ["-ss", f"{a:.2f}", "-to", f"{b:.2f}"])[0])
print("app ducked under the voice by: " + ", ".join(f"{r:.1f}" for r in red) + " dB")
summed = os.path.join(work, "sum.wav")
ff("-i", ducked, "-i", vo_bus, "-filter_complex", "[0:a][1:a]amix=inputs=2:normalize=0:duration=first,afade=t=out:st=" + f"{DUR - 1.2:.2f}:d=1.2[o]", "-map", "[o]", summed)
bed = TL.get("bed")
if bed:  # v4: a quiet CC0 bed that only fills the gaps; the app bus pushes it far down whenever the app plays
    bed0, bed1 = os.path.join(work, "bed0.wav"), os.path.join(work, "bed.wav")
    ff("-i", os.path.join(here, bed["src"]), "-t", f"{DUR}", "-ar", str(SR), "-ac", "2", bed0)
    bi, _ = lufs(bed0)
    ff("-i", bed0, "-i", app_bus, "-filter_complex",
       f"[0:a]volume={bed['lufs'] - bi:.2f}dB,afade=t=in:d=0.8,afade=t=out:st={DUR - 2.0:.2f}:d=2.0[b];"
       "[1:a]asplit=1[sc];[b][sc]sidechaincompress=threshold=0.004:ratio=20:attack=20:release=700:knee=2[o]", "-map", "[o]", bed1)
    with_bed = os.path.join(work, "sum-bed.wav")
    ff("-i", summed, "-i", bed1, "-filter_complex", "[0:a][1:a]amix=inputs=2:normalize=0:duration=first[o]", "-map", "[o]", with_bed)
    summed = with_bed
final_audio = os.path.join(work, "final.wav")
if TL.get("limit"):
    # a wide-range mix (strums, then quiet gaps) keeps loudnorm out of linear mode; instead: gain to the target and a
    # brick-wall limiter under the true-peak cap, repeated so the gain makes up what the limiter took
    si, _ = lufs(summed)
    gain = LUFS - si
    for _ in range(4):
        ff("-i", summed, "-af", f"volume={gain:.2f}dB,alimiter=limit={10 ** ((TP - 0.8) / 20):.4f}:attack=1:release=80:level=disabled", "-ar", str(SR), final_audio)
        fi, _ = lufs(final_audio)
        print(f"limit pass: gain {gain:+.2f} dB -> {fi:.2f} LUFS")
        gain += LUFS - fi
else:
    err = subprocess.run(NICE + ["ffmpeg", "-nostdin", "-hide_banner", "-i", summed, "-af", f"loudnorm=I={LUFS}:TP={TP}:LRA={LRA}:print_format=json", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    m = json.loads(err[err.rfind("{"):err.rfind("}") + 1])
    ff("-i", summed, "-af",
       f"loudnorm=I={LUFS}:TP={TP}:LRA={LRA}:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}"
       f":measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true", "-ar", str(SR), final_audio)
ff("-i", picture, "-i", final_audio, "-map", "0:v", "-map", "1:a", "-map_metadata", "-1", "-map_chapters", "-1", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
   "-shortest", "-movflags", "+faststart", out)
i, peak = lufs(out)
print(f"final: {i:.1f} LUFS integrated, peak {peak} dBFS -> {out}")
