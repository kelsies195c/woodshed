#!/usr/bin/env python3
"""Soundtrack of the Woodshed film: the app's own audio under the picture, the voice on top.

    python3 -I mix.py PICTURE.mp4 OUT.mp4 WORKDIR

- App bus: for every beat, the same segments of the take's offline render (takes/<take>/app.wav, placed on the
  take clock with app.json) are cut and laid at the beat's film time, with 15 ms fades at every cut. The
  chord-check take also gets the fake-mic WAV (audio/mic-G.wav, looped) from the moment the mic opened, so the
  viewer hears the chord that turns the diagram green. No music bed: the playing is the soundtrack.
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
TL = json.load(open(os.path.join(here, "film", "src", "timeline.json")))
os.makedirs(work, exist_ok=True)
DUR = TL["duration"]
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
    take = b["take"]
    app = json.load(open(os.path.join(here, "takes", take, "app.json")))
    off = app["startEpoch"] - take_t0(take)  # app.wav second 0 on the take clock
    at = b["at"]
    for a, e, _ in b["segs"]:
        pieces.append((os.path.join(here, "takes", take, "app.wav"), a - off, e - a, at))
        at += e - a
    if take == "check":
        mic_t = next(e["t"] for e in json.load(open(os.path.join(here, "takes", take, "events.json"))) if e.get("id") == "mic")
        at = b["at"]
        for a, e, _ in b["segs"]:
            lo, hi = max(a, mic_t), e
            if hi > lo:
                # the fake mic file starts when the stream opens and loops
                pieces.append(("mic", lo - mic_t, hi - lo, at + (lo - a)))
            at += e - a

inputs, chains = [], []
for n, (src, start, dur, at) in enumerate(pieces):
    if src == "mic":
        inputs += ["-stream_loop", "-1", "-i", os.path.join(here, "audio", "mic-G.wav")]
        gain = "volume=0.9,"
    else:
        inputs += ["-i", src]
        gain = ""
    pad = 0.0
    if start < 0:  # before the first engine event: silence
        pad, dur, start = -start, dur + start, 0.0
    if dur <= 0:
        inputs = inputs[:-2] if src != "mic" else inputs[:-4]
        continue
    ms = int(round((at + pad) * 1000))
    chains.append(f"[{len([c for c in chains])}:a]{gain}atrim=start={start:.4f}:duration={dur:.4f},asetpts=N/SR/TB,aformat=sample_rates={SR}:channel_layouts=stereo,"
                  f"afade=t=in:d=0.015,afade=t=out:st={max(0, dur - 0.015):.4f}:d=0.015,adelay={ms}|{ms},apad=whole_dur={DUR}[p{len(chains)}]")
app_bus0 = os.path.join(work, "app-bus0.wav")
ff(*inputs, "-filter_complex", ";".join(chains) + ";" + "".join(f"[p{n}]" for n in range(len(chains)))
   + f"amix=inputs={len(chains)}:normalize=0:duration=longest,atrim=0:{DUR}[o]", "-map", "[o]", "-ar", str(SR), "-ac", "2", app_bus0)
i, _ = lufs(app_bus0)
app_bus = os.path.join(work, "app-bus.wav")
ff("-i", app_bus0, "-af", f"volume={-21 - i:.2f}dB", app_bus)
print(f"app bus: {len(chains)} pieces, {i:.1f} -> {lufs(app_bus)[0]:.1f} LUFS")

# 2. Voice.
lines = []
for key, at in TL["vo"].items():
    src = os.path.join(here, "vo", f"{key}.wav")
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
err = subprocess.run(NICE + ["ffmpeg", "-nostdin", "-hide_banner", "-i", summed, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                     capture_output=True, text=True).stderr
m = json.loads(err[err.rfind("{"):err.rfind("}") + 1])
final_audio = os.path.join(work, "final.wav")
ff("-i", summed, "-af",
   f"loudnorm=I=-16:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}"
   f":measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true", "-ar", str(SR), final_audio)
ff("-i", picture, "-i", final_audio, "-map", "0:v", "-map", "1:a", "-map_metadata", "-1", "-map_chapters", "-1", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
   "-shortest", "-movflags", "+faststart", out)
i, peak = lufs(out)
print(f"final: {i:.1f} LUFS integrated, peak {peak} dBFS -> {out}")
