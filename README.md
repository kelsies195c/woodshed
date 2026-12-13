# Woodshed

**Ask how to play it. Get a practice screen you can play.**

Woodshed is a practice room for guitar, ukulele and piano. Type a question in plain words ("Teach me a 12-bar blues in
A", "I keep fumbling the switch from C to G", "Easier way to play F?"). A model writes a small
[OpenUI Lang](https://github.com/thesysdev/openui) program, and it streams in as a practice screen: chord charts, a
progression that plays with a count-in, a strum grid you can edit, a tempo slider that changes the groove on the next
beat, a metronome, a tuner and a chord check that listens through your mic.

Everything after the answer runs in the browser with no model call: playing, looping, tempo, editing the pattern,
listening, pinning and reopening a screen. The footer counts every request to the model.

Built for the Burn The Chat buildathon (OpenUI), Application track.

## Try it

- **Live:** the demo link goes here once it is deployed.
- **Local:**
  ```bash
  npm ci --no-audit --no-fund
  cp .env.example .env.local      # fill in an OpenAI-compatible endpoint, key and model
  npm run dev                     # http://localhost:3277
  ```
  Without model settings the six recorded screens on the start page still work: they replay real answers at their
  recorded token timing, with no network.

Keys: **Space** play or stop, **← →** tempo, **L** loop the current bar, **M** metronome, **/** ask.

## How a screen is composed

The model never draws a chord or names a fret. It composes generic parts, and code does the music: chord spelling
(tonal), a playable-voicing search over the real tuning, finger assignment, scale boxes, progressions from Roman
numerals, pitch detection and chroma matching. This is the recorded answer to "I keep fumbling the switch from C to G":

```
root = Screen("C to G Switch Drill", [why, shapes, drill, reps], "Move as one unit — keep your hand shape.", ["Chord Change", "Beginner"])
why = Text("Your fingers keep their shape — lift and drop together like a claw.", "lead")
shapes = Stack([
  ChordDiagram("C", "guitar", 0, false, "G", "From"),
  ChordDiagram("G", "guitar", 0, false, "C", "To")
], "row")
$bpm = 60
$pattern = "D U D U D U D U"
drill = Card([
  ProgressionTimeline(["C", "G"], 4, "guitar", false, "Switch every bar"),
  Stack([StrumGrid($pattern), TempoSlider($bpm, 40, 100, 80, 4)], "row")
], "The Drill")
$switches = 0
reps = Stack([Timer(60, "One minute", true), Counter("Clean switches", $switches, 20)], "row")
```

- `ChordDiagram("C", …, "G")` draws the computed C shape and rings the fingers it shares with G.
- `$bpm` and `$pattern` are OpenUI state: the slider and the grid edit them, the audio engine follows, no round trip.
- Screens can also call tools: `Query("theory.progression", {key: "A", roman: [...]})`, `Query("mic.chord", {target:
  "G"})`, `Mutation("log.session", …)`.
- A follow-up ("switch to ukulele", "make it faster", "add a bridge") is answered with only the changed statements,
  merged into the program. The changed blocks get a "Changed" spotlight; the rest stays put.

20 parts in four groups: layout (Screen, Stack, Card, Text, Tag, Button), charts (ChordDiagram, Fretboard, Keyboard),
playing (ProgressionTimeline, StrumGrid, PickPattern, Metronome, TempoSlider, LoopRange), listening and practice
(Tuner, ChordCheck, Counter, Timer, PracticeLog). The system prompt is generated from this library
(`npm run prompt` → `prompt/system-prompt.txt`).

## Architecture

```
browser                                                   server (Next.js route, Node)
───────                                                   ────────────────────────────
prompt ──question / follow-up──────────────────────────►  /api/generate
                                                            rate limits (per IP, global)
         ◄── NDJSON: streamed program text ─────────────     OpenAI-compatible model, streaming
OpenUI Renderer (react-lang)                                guard: parse, parts, chords, tempos,
  20 music parts ── $state ──┐                                patterns, meter, tools, lyrics
  tools (Query / Mutation) ──┤                              → orphan fix in code
     theory.*  (tonal + voicing search)                     → one repair round
     mic.pitch / mic.chord  (pitchy, own FFT chroma)        → safe fallback screen
     log.session / pin.save (local storage)
  audio engine (Web Audio): lookahead scheduler, sampled guitar / ukulele / piano,
     synthesized clicks, live tempo and swing, loop range, tempo ramps
```

- **Timing:** a "two clocks" lookahead scheduler puts every note on the audio clock. Tested with a simulated clock to
  be sample-exact at 240 bpm through timer jitter and stalls; tempo changes land on the next step, loops have no gap.
- **Guard:** every answer is parsed and checked before it is accepted. Unknown chords, impossible voicings, tempos
  outside 30–240, unplayable patterns, a strum pattern that doesn't fit the meter, unknown tools and anything that
  looks like lyrics are rejected. Then one repair round with the findings, then a warm-up screen.
- **Replays:** six real answers recorded with their token timing (`replays/`), shown as preset chips.
- **My practice:** pins keep the program and its state (tempo, pattern) and reopen with zero model calls; sessions
  feed a streak, minutes and a 7-day view. All in local storage.

## Copyright

No lyrics anywhere: the prompt forbids them and the guard rejects text that looks like a verse. Only public-domain
songs are named in the demos ("House of the Rising Sun"). For any other song Woodshed shows "Chords as you know them:
check against your source", and you can paste the chords yourself on the start page.

## Tests

```bash
npm run typecheck && npm test                 # 61 vitest tests
./local.sh node e2e/run.cjs replays           # all replays + follow-ups + pin round trip, 1440 and 390 px
./local.sh node e2e/run.cjs live              # four live questions and a live follow-up (needs the model env)
./local.sh node e2e/listen.cjs                # Chromium fake mic plays a G chord, the chord check lights
```

`local.sh` is an untracked helper that exports the model env and `PLAYWRIGHT_MODULE`. Browsers always run headless and
muted. Screenshots: `docs/shots/`. Self-review: `docs/REVIEW.md`.

## Credits

Samples: FluidR3_GM (CC BY 3.0) via gleitz/midi-js-soundfonts. Fonts: Young Serif and Atkinson Hyperlegible Next (OFL).
Libraries: OpenUI, tonal, pitchy (MIT). Full list in [CREDITS.md](CREDITS.md).

## Limits

The ukulele voice is a nylon-guitar sample, and the chord check hears pitch classes, not the exact shape.
