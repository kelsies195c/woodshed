#!/usr/bin/env python3
"""v5 (every screen born on camera; v4's style, a light voice): writes film/src/timeline-v5.json, the beats (take segments on each take's master clock, crop, px per
CSS px), the marks the camera and the light bands hang on, and the model-call counter steps, all on the film clock.
No voice; the soundtrack is the app's engine audio of the same segments (mix.py), at -14 LUFS.

    python3 -I make_timeline_v5.py"""
import json
import os

here = os.path.dirname(os.path.abspath(__file__))
TAKES = ["write", "v5-rush", "v5-switch", "v5-riff", "v5-penta", "share"]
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
# recorded beats: the card click through a push-in on the key statement, then the screen at work from `go + lead`
REC = [("rush", "v5-rush", 2.6), ("cg", "v5-switch", 3.6), ("riff", "v5-riff", 2.8), ("penta", "v5-penta", 0.4)]
PLAN = [
    ("ask", "write", [[w("typing") - 0.6, w("ask") + 0.3]], F14, 1.5),
    ("build", "write", [[w("ask") + 0.3, w("written") + 1.6]], F14, 2),  # real speed: the pane writes, nothing cut
    ("band", "write", [[w("play") + 0.9, w("play") + 2.5], [w("band") - 0.6, w("band") + 3.6]], F14, 1.5),
    ("uke", "write", [[w("next") - 0.4, w("folded2") + 0.2], [w("play2") + 3.1, w("play2") + 5.4]], F14, 2),
] + [(n, t, [[mk(t, "ask") - 0.9, mk(t, "written") + 1.4], [mk(t, "go") + lead, mk(t, "go") + lead + 3.5]], F14, 2) for n, t, lead in REC] + [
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


# a light voice (Kokoro af_heart, vo/lines-v5.json): what the model is doing while the pane writes, never over a part's
# first sounds
VO = {
    "v0": beats["build"]["at"] + 0.2,
    "v1": beats["uke"]["at"] + 0.9,
    "v2": beats["rush"]["at"] + 0.4,
    "v3": beats["riff"]["at"] + 0.9,
    "v4": beats["share"]["at"] + 0.6,
    "v5": END[0] + 0.8,
}
TL = {
    "fps": 30,
    "duration": END[1],
    "lufs": -14,
    "tp": -2.2,
    "lra": 25,
    "limit": True,  # gain + brick-wall limiter instead of loudnorm (the range is too wide for its linear mode)
    "beats": beats,
    "end": END,
    "voDir": "vo/v5",
    "vo": VO,
    # "Chill lofi inspired" by omfgdude, CC0 (OpenGameArt); a copy of the video kit's track, untracked like all audio
    "bed": {"src": "audio/bed-chill-lofi.mp3", "lufs": -35},
    # the ask and the build read as one counter: 0 while typing, 1 at Enter, 2 at the repair round
    "calls": {"build": [[0, 0]] + [[film_t("ask" if t <= beats["ask"]["segs"][0][1] else "build", t), n] for t, n in ticks if t <= beats["build"]["segs"][0][1]],
              "uke": steps("uke")},
    "rec": {n: {"ask": film_t(n, mk(t, "ask")), "pane": film_t(n, mk(t, "pane")), "written": film_t(n, mk(t, "written")),
                "cut": round(beats[n]["at"] + beats[n]["segs"][0][1] - beats[n]["segs"][0][0], 3),
                # the key statement's line, widened to the pane's text column
                "key": (lambda r: [893, r[1] - 5, 530, r[3] + 10])(next(e["rect"] for e in ev[t] if e["type"] == "mark" and e.get("id") == "keyline")),
                "stage": rects(t, "stage")[0],
                # the start-page card that was clicked (the ask of a recorded answer)
                "card": (lambda p: next(r for r in rects(t, "card") if r[0] <= p["x"] <= r[0] + r[2] and r[1] <= p["y"] <= r[1] + r[3]))(
                    next(e for e in ev[t] if e["type"] == "press" and e["label"] == "ask"))} for n, t, _ in REC},
    "marks": {
        "pane": film_t("build", w("pane")),
        "written": film_t("build", w("written")),
        "band": film_t("band", w("band")),
        "edited": film_t("uke", w("edited")),
        "folded2": film_t("uke", w("folded2")),
        "share": film_t("share", s("share")),
        "home_share": film_t("share", s("home")),
        "light": film_t("share", s("light")),
    },
    "rects": {
        "plines": rects("write", "plines"),
        "changed_open": rects("write", "changed-open")[0],
        "side": rects("write", "side")[0],
        "toast": rects("share", "toast")[0],
        "stats": rects("share", "stats")[0],
        "resume_share": rects("share", "resume")[0],
    },
    "url": "Live demo: link in the README",
}
json.dump(TL, open(os.path.join(here, "film", "src", "timeline-v5.json"), "w"), indent=1)
print(json.dumps({k: [v["at"], round(sum(e - a for a, e, _ in v["segs"]), 2)] for k, v in beats.items()}), "end", END)
print(json.dumps(TL["marks"]))
print(json.dumps(TL["calls"]))
