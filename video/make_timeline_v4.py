#!/usr/bin/env python3
"""v4 (story style): writes film/src/timeline-v4.json, the beats (take segments on each take's master clock, crop, px per
CSS px), the marks the camera and the light bands hang on, and the model-call counter steps, all on the film clock.
No voice; the soundtrack is the app's engine audio of the same segments (mix.py), at -14 LUFS.

    python3 -I make_timeline_v4.py"""
import json
import os

here = os.path.dirname(os.path.abspath(__file__))
TAKES = ["rush", "switch", "write", "gallop", "phone", "share"]
ev = {t: json.load(open(os.path.join(here, "takes", t, "events.json"))) for t in TAKES}


def mark(take, key):
    return next(e["t"] for e in ev[take] if (e["type"] == "mark" and e.get("id") == key) or (e["type"] == "press" and e.get("label") == key))


def mk(take, key):
    """A scripted mark only (a cursor press can share its label)."""
    return next(e["t"] for e in ev[take] if e["type"] == "mark" and e.get("id") == key)


def rects(take, key):
    return next([r[:4] for r in e["rects"]] for e in ev[take] if e["type"] == "rects" and e["id"] == key)


F12, F14 = [0, 0, 1280, 900], [0, 0, 1440, 900]
w = lambda k: mk("write", k)
s = lambda k: mk("share", k)
# name, take, segments, crop, px
PLAN = [
    ("rush", "rush", [[9.0, 15.0]], F12, 1.5),
    ("switch", "switch", [[9.4, 15.4]], F12, 1.5),
    ("ask", "write", [[w("typing") - 0.6, w("ask") + 0.3]], F14, 1.5),
    ("build", "write", [[w("ask") + 0.3, w("written") + 1.0]], F14, 2),  # real speed: the pane writes, nothing cut
    ("band", "write", [[w("play") + 0.9, w("play") + 2.5], [w("band") - 0.6, w("band") + 3.6]], F14, 1.5),
    ("uke", "write", [[w("next") - 0.4, w("folded2") + 0.2], [w("play2") + 3.1, w("play2") + 5.4]], F14, 2),
    ("riff", "gallop", [[9.3, 15.5]], F12, 1.5),
    ("pin", "gallop", [[mark("gallop", "pin") - 0.7, mark("gallop", "pin") + 1.1], [mark("gallop", "home") - 0.2, mark("gallop", "home") + 1.9],
                       [mark("gallop", "reopen") - 0.3, mark("gallop", "reopen") + 1.5]], F12, 1.5),
    ("phone", "phone", [[12.3, 18.5]], [0, 0, 390, 844], 2),
    ("share", "share", [[s("share") - 0.2, s("share") + 1.9], [s("home") + 0.2, s("light") + 2.6]], F12, 1.5),
]
beats, at = {}, 0.0
for name, take, segs, crop, px in PLAN:
    beats[name] = {"at": round(at, 3), "take": take, "segs": [[round(a, 3), round(e, 3), 1.0] for a, e in segs], "crop": crop, "px": px}
    if name == "share":
        beats[name]["silent"] = True  # stopped before Share; the page reload ends the take's engine log
    at += sum(e - a for a, e in segs)
END = [round(at, 3), round(at + 5.0, 3)]


def film_t(name, src):
    b = beats[name]
    acc = b["at"]
    for a, e, _ in b["segs"]:
        if src <= e:
            return round(acc + max(0.0, src - a), 3)
        acc += e - a
    return round(acc, 3)


ticks = [(e["t"], e["n"]) for e in ev["write"] if e["type"] == "counter" and e["n"] > 0]
req = [e for e in ev["write"] if e["type"] == "call"]
assert len(ticks) >= len(req), "the footer counter missed a request"
for t in TAKES:
    if t != "write":
        assert not [e for e in ev[t] if e["type"] == "call"], f"{t} made a model request"


def steps(name):
    b = beats[name]
    a0, e1 = b["segs"][0][0], b["segs"][-1][1]
    return [[0, max([n for t, n in ticks if t < a0], default=0)]] + [[film_t(name, t), n] for t, n in ticks if a0 <= t <= e1]


TL = {
    "fps": 30,
    "duration": END[1],
    "lufs": -14,
    "tp": -2.2,
    "lra": 25,
    "limit": True,  # gain + brick-wall limiter instead of loudnorm (the range is too wide for its linear mode)
    "beats": beats,
    "end": END,
    "vo": {},
    # "Chill lofi inspired" by omfgdude, CC0 (OpenGameArt); a copy of the video kit's track, untracked like all audio
    "bed": {"src": "audio/bed-chill-lofi.mp3", "lufs": -35},
    "calls": {"build": steps("build"), "uke": steps("uke")},
    "marks": {
        "pane": film_t("build", w("pane")),
        "written": film_t("build", w("written")),
        "band": film_t("band", w("band")),
        "edited": film_t("uke", w("edited")),
        "folded2": film_t("uke", w("folded2")),
        "home_pin": film_t("pin", mark("gallop", "home")),
        "share": film_t("share", s("share")),
        "home_share": film_t("share", s("home")),
        "light": film_t("share", s("light")),
    },
    "rects": {
        "plines": rects("write", "plines"),
        "changed_open": rects("write", "changed-open")[0],
        "side": rects("write", "side")[0],
        "resume": rects("gallop", "resume")[0],
        "toast": rects("share", "toast")[0],
        "stats": rects("share", "stats")[0],
        "resume_share": rects("share", "resume")[0],
    },
    "url": "Live demo: link in the README",
}
json.dump(TL, open(os.path.join(here, "film", "src", "timeline-v4.json"), "w"), indent=1)
print(json.dumps({k: [v["at"], round(sum(e - a for a, e, _ in v["segs"]), 2)] for k, v in beats.items()}), "end", END)
print(json.dumps(TL["marks"]))
print(json.dumps(TL["calls"]))
