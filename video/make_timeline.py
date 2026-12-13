#!/usr/bin/env python3
"""Writes film/src/timeline.json: the beats (take segments, crops), the sentence card, the voice cues, the model-call
counter steps and the spotlight rects, all on the film clock. Source times are seconds on each take's master clock.

    python3 -I make_timeline.py

The counter steps are the app's own footer counter (rec.mjs logs every change of it; it counts every model call,
a server-side repair round included), checked here against the ledger of POSTs to /api/generate."""
import json
import os

here = os.path.dirname(os.path.abspath(__file__))
TAKES = ["blues", "rush", "switch", "gallop", "phone"]
ev = {t: json.load(open(os.path.join(here, "takes", t, "events.json"))) for t in TAKES}
FULL = [0, 0, 1280, 900]

# name, take, segments [from, to], crop (CSS px), px per CSS px in the clip
PLAN = [
    ("hook", "blues", [[0.8, 5.3], [8.3, 12.4]], FULL, 1.5),
    ("card1", "blues", [[12.4, 15.0]], None, 0),  # sentence card; the count-in and the groove keep playing under it
    ("band", "blues", [[15.0, 19.0]], FULL, 1.5),
    ("program", "blues", [[21.9, 26.2]], FULL, 1.5),
    ("edit", "blues", [[30.6, 34.4], [35.9, 41.3]], FULL, 1.5),
    ("rush", "rush", [[4.1, 7.4], [10.6, 15.0]], FULL, 1.5),
    ("switch", "switch", [[4.1, 7.2], [13.0, 16.2]], FULL, 1.5),
    ("gallop", "gallop", [[4.4, 5.7], [8.8, 12.6]], FULL, 1.5),
    ("pin", "gallop", [[18.0, 19.8], [20.5, 22.4], [23.3, 25.4]], FULL, 1.5),
    ("phone", "phone", [[7.0, 9.6], [12.0, 12.8], [16.0, 19.0]], [0, 0, 390, 844], 1.25),
]
beats, at = {}, 0.0
for name, take, segs, crop, px in PLAN:
    b = {"at": round(at, 3), "take": take, "segs": [[a, e, 1.0] for a, e in segs]}
    if crop:
        b.update(crop=crop, px=px)
    else:
        b["audioOnly"] = True
    beats[name] = b
    at += sum(e - a for a, e in segs)
END = [round(at, 3), round(at + 4.6, 3)]


def film_t(name, src):
    """Film time of a source time inside a beat; a time inside a cut lands on the next segment's start."""
    b = beats[name]
    acc = b["at"]
    for a, e, _ in b["segs"]:
        if src <= e:
            return round(acc + max(0.0, src - a), 3)
        acc += e - a
    return round(acc, 3)


def mark(take, key):
    return next(e["t"] for e in ev[take] if (e["type"] == "mark" and e.get("id") == key) or (e["type"] == "press" and e.get("label") == key))


def rect(take, key, i=0):
    return next(e["rects"][i][:4] for e in ev[take] if e["type"] == "rects" and e["id"] == key)


# The counter: the app's own footer counter against the request ledger.
for t in TAKES:
    req = [e for e in ev[t] if e["type"] == "call"]
    ticks = [e for e in ev[t] if e["type"] == "counter" and e["n"] > 0]
    print(f"{t}: {len(req)} request(s) in the ledger, footer counter {' -> '.join(str(e['n']) for e in ticks) or '0'}")
    assert len(ticks) >= len(req), "the footer counter missed a request"
blues_ticks = [(e["t"], e["n"]) for e in ev["blues"] if e["type"] == "counter" and e["n"] > 0]


def steps(name, ticks):
    """[film time, count] for the counter during a beat (count before the beat, then every tick inside it)."""
    b = beats[name]
    start = b["segs"][0][0]
    out = [[0, max([n for t, n in ticks if t < start], default=0)]]
    for t, n in ticks:
        if t >= start and t <= b["segs"][-1][1]:
            out.append([film_t(name, t), n])
    return out


calls = {n: steps(n, blues_ticks) for n in ["hook", "band", "program", "edit"]}
vo = {
    "l0": film_t("hook", mark("blues", "typing")) - 0.1,
    "l1": film_t("hook", mark("blues", "written")) - 0.2,
    "l2": beats["card1"]["at"] + 0.1,
    "l3": film_t("band", mark("blues", "band")) + 0.1,
    "l4": beats["program"]["at"] + 0.5,
    "l5": beats["edit"]["at"] + 0.4,
    "l6": beats["rush"]["at"] + 0.3,
    "l7": film_t("switch", mark("switch", "changes")) - 0.5,
    "l8": beats["gallop"]["at"] + 0.3,
    "l9": beats["pin"]["at"] + 0.3,
    "l10": beats["phone"]["at"] + 0.6,
    "l11": END[0] + 0.9,
}
TL = {
    "fps": 30,
    "duration": END[1],
    "takes": {t: {"w": 390 if t == "phone" else 1280, "h": 844 if t == "phone" else 900} for t in ev},
    "beats": beats,
    "card1": [beats["card1"]["at"], round(beats["card1"]["at"] + 2.6, 3)],
    "end": END,
    "vo": {k: round(v, 2) for k, v in vo.items()},
    "url": "Live demo: link in the README",
    "calls": calls,
    "marks": {
        "written": film_t("hook", mark("blues", "written")),
        "play_blues": film_t("hook", mark("blues", "play")),
        "band": film_t("band", mark("blues", "band")),
        "program": film_t("program", mark("blues", "program")),
        "next": film_t("edit", mark("blues", "nextstep")),
        "edited": film_t("edit", mark("blues", "edited")),
        "play2": film_t("edit", mark("blues", "play2")),
        "demo_rush": film_t("rush", mark("rush", "demo")),
        "timing": film_t("rush", mark("rush", "timing")),
        "demo_switch": film_t("switch", mark("switch", "demo")),
        "changes": film_t("switch", mark("switch", "changes")),
        "play_gallop": film_t("gallop", mark("gallop", "play")),
        "pin": film_t("pin", mark("gallop", "pin")),
        "home": film_t("pin", mark("gallop", "home")),
        "reopen": film_t("pin", mark("gallop", "reopen")),
        "play_box": film_t("phone", mark("phone", "play")),
    },
    "rects": {
        "changed": rect("blues", "changed"),
        "program": rect("blues", "program"),
    },
}
json.dump(TL, open(os.path.join(here, "film", "src", "timeline.json"), "w"), indent=1)
print(json.dumps({k: v["at"] for k, v in beats.items()}), "end", END)
print(json.dumps(TL["marks"]))
print(json.dumps(TL["calls"]))
print(json.dumps(TL["vo"]))
