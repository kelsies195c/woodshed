#!/usr/bin/env python3
"""Writes film/src/timeline.json: the beats (take segments, crops), the sentence card, the voice cues and the
model-call ledger steps, all on the film clock. Source times are seconds on each take's master clock.

    python3 -I make_timeline.py"""
import json
import os

here = os.path.dirname(os.path.abspath(__file__))
ev = {t: json.load(open(os.path.join(here, "takes", t, "events.json"))) for t in ["blues", "switch", "check", "phone"]}

# name, take, segments [from, to], crop (CSS px), px per CSS px in the clip
PLAN = [
    ("hook", "blues", [[3.0, 6.3], [8.0, 9.2], [11.2, 14.5]], [0, 0, 1280, 900], 1.5),
    ("card1", "blues", [[14.5, 16.9]], None, 0),  # sentence card; the groove keeps playing under it
    ("tempo", "blues", [[17.0, 25.3]], [0, 72, 984, 828], 1.6),
    ("program", "blues", [[31.8, 35.9]], [0, 0, 1280, 900], 1.5),
    ("switch", "switch", [[1.3, 3.2], [5.0, 6.0], [9.2, 13.4]], [0, 0, 1280, 900], 1.5),
    ("check", "check", [[3.4, 4.6], [5.9, 10.6]], [0, 0, 1280, 900], 1.6),
    ("uke", "switch", [[15.3, 18.2], [21.5, 25.2]], [0, 72, 984, 828], 1.5),
    ("pin", "switch", [[27.0, 29.9], [31.8, 37.4]], [0, 0, 1280, 900], 1.5),
    ("phone", "phone", [[3.6, 5.4], [10.7, 16.8]], [0, 0, 390, 844], 1.25),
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
END = [round(at, 3), round(at + 4.8, 3)]


def film_t(name, src):
    """Film time of a source time inside a beat (None if cut)."""
    b = beats[name]
    acc = b["at"]
    for a, e, _ in b["segs"]:
        if a <= src <= e:
            return round(acc + src - a, 3)
        acc += e - a
    return None


def mark(take, key):
    return next(e["t"] for e in ev[take] if (e["type"] == "mark" and e.get("id") == key) or (e["type"] == "press" and e.get("label") == key))


calls = {t: [e["t"] for e in ev[t] if e["type"] == "call"] for t in ev}
vo = {
    "l1": beats["card1"]["at"] - 0.15,
    "l2": film_t("tempo", mark("blues", "tempo-start")) - 0.5,
    "l3": beats["program"]["at"] + 0.2,
    "l4": beats["switch"]["at"] + 0.55,
    "l5": film_t("check", mark("check", "mic")) + 0.1,
    "l6": beats["uke"]["at"] + 0.2,
    "l7": beats["pin"]["at"] + 0.4,
    "l8": beats["phone"]["at"] + 0.6,
    "l9": END[0] + 0.9,
}
TL = {
    "fps": 30,
    "duration": END[1],
    "takes": {t: {"w": 390 if t == "phone" else 1280, "h": 844 if t == "phone" else 900} for t in ev},
    "beats": beats,
    "card1": [beats["card1"]["at"], round(beats["card1"]["at"] + 2.4, 3)],
    "end": END,
    "vo": {k: round(v, 2) for k, v in vo.items()},
    "url": "Live demo: link in the README",
    "marks": {
        "call_blues": film_t("hook", calls["blues"][0]),
        "play_blues": film_t("hook", mark("blues", "play")),
        "tempo_start": film_t("tempo", mark("blues", "tempo-start")),
        "tempo_end": film_t("tempo", mark("blues", "tempo-end")),
        "call_check": film_t("check", calls["check"][0]),
        "mic": film_t("check", mark("check", "mic")),
        "lit": film_t("check", mark("check", "lit")),
        "edited": film_t("uke", mark("switch", "edited")) or beats["uke"]["at"] + 1.2,
        "reopen": film_t("pin", mark("switch", "reopen")),
        "logged": film_t("pin", mark("switch", "logged")),
        "play_box": film_t("phone", mark("phone", "play")),
    },
}
json.dump(TL, open(os.path.join(here, "film", "src", "timeline.json"), "w"), indent=1)
print(json.dumps({k: v["at"] for k, v in beats.items()}), "end", END)
print(json.dumps(TL["marks"]))
print(json.dumps(TL["vo"]))
