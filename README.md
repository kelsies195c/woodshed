# Woodshed

**Ask how to play it. Get a practice screen you can play.**

**Live demo: https://main.dsold6el2kalw.amplifyapp.com**. The example cards play recorded answers with no model call; typed questions go to the live model (rate-limited per visitor and per hour).

Woodshed is a practice room for guitar, ukulele and piano. Type a question in plain words ("Teach me a 12-bar blues in
A", "I keep fumbling the switch from C to G", "Easier way to play F?"). A model writes a small
[OpenUI Lang](https://github.com/thesysdev/openui) program, and it streams in as a practice screen: chord charts, a
progression that plays with a count-in, a strum grid you can edit, a tempo slider that changes the groove on the next
beat, a metronome, a tuner and a chord check that listens through your mic.

While it plays, the chords flow into a fixed "now" line with the strum pattern riding underneath, a scale box lights
note by note with a trail, and piano chords fall onto their keys. **Play along** silences the instrument, keeps the
click, and listens: every chord that passes the line is graded clean or missed, and the best loop goes into your
practice log. **Share** puts the screen and its tempo into a link that reopens it anywhere. Ask for a riff or a melody and you get
**playable tablature**: a cursor rides the notes, palm mutes and let-ring are heard, speed drops to 75 or 50%, and
shift-clicking two bars loops them. The prompt tells the model to write original or public-domain riffs only, and to answer a copyrighted song with a riff in the same style.

The model also picks **drills that listen**. "I keep fumbling C to G" gets one-minute changes: the mic counts every clean
switch and keeps your best. "Get my blues from 70 to 100" gets a drum and bass **band** (synthesized, follows the chords)
and a **speed trainer** that climbs a step after a clean loop and eases off after a rough one. "I don't know the notes on
the low strings" gets a **fretboard quiz** you answer by playing the note at the exact pitch. "My strumming rushes" gets
a **timing meter** that shows each strum early or late in milliseconds, after a one-step latency calibration.
**Wait for me** turns a progression into a no-clock drill: each chord waits until the mic hears it.

Every screen ends with **next steps** the model chose for it ("10 bpm slower", "Harder: C, G, Am", "Same on ukulele"):
tap one and the screen changes, no typing. No instrument at hand? **No guitar? Demo** above any screen that listens
lets the drills hear Woodshed play your part with its recorded guitar samples instead of the mic, and says so on the
screen. The start page picks up where you left off: the last screen with its tempo, your streak, best tempo and change
records, and your pinned screens.

Everything after the answer runs in the browser with no model call: playing, looping, tempo, editing the pattern,
listening, playing along, pinning, sharing and reopening a screen. The footer counts every request to the model.

Built for the Burn The Chat buildathon (OpenUI), Application track.

## Try it

- **Live:** the demo link goes here once it is deployed.
- **Local:**
  ```bash
  npm ci --no-audit --no-fund
  cp .env.example .env.local      # fill in an OpenAI-compatible endpoint, key and model
  npm run dev                     # http://localhost:3277
  ```
  Needs Node 20.9 or newer. Any OpenAI-compatible chat endpoint works; the replays were recorded with
  qwen3-next-80b-instruct. Without model settings the eleven recorded screens on the start page still work: they replay real answers at their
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
- `NextSteps([...])` buttons have no action of their own, so OpenUI sends their label back as a follow-up
  (`continue_conversation`). On a recorded screen each tap replays a recorded answer.
- The guard also rejects filler: a Timer beside a drill that keeps its own clock, chord charts the timeline already
  draws, a second play button or tempo slider. The repair round removes it.
- It also checks the music the model describes: minor numerals over a major key ask for the minor key, and a
  timeline titled "Dm Bb F C" must play exactly those chords.

27 parts in four groups: layout (Screen, Stack, Card, Text, Tag, Button, NextSteps), charts (ChordDiagram, Fretboard, Keyboard),
playing (ProgressionTimeline, StrumGrid, PickPattern, Tab, Metronome, TempoSlider, LoopRange, Band), listening and practice
(Tuner, ChordCheck, ChangeChallenge, SpeedTrainer, FretQuiz, TimingMeter, Counter, Timer, PracticeLog). The system prompt is
generated from this library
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
  be sample-exact at 240 bpm despite timer jitter; tempo changes land on the next step, loops have no gap.
- **Guard:** every answer is parsed and checked before it is accepted. Unknown chords, impossible voicings, tempos
  outside 30–240, unplayable patterns, a strum pattern that doesn't fit the meter, a pick pattern bound to strum state, tabs that
  don't parse, unknown tools and anything that
  looks like lyrics are rejected. Then one repair round with the findings, then a warm-up screen.
- **Replays:** eleven real answers recorded with their token timing (`replays/`), shown as preset chips.
- **My practice:** pins keep the program and its state (tempo, pattern) and reopen with zero model calls; sessions
  feed a streak, minutes and a 7-day view. All in local storage.

## Copyright

No lyrics anywhere: the prompt forbids them and the guard rejects text that looks like a verse. Tabs follow the same
rule: the prompt asks for original or public-domain riffs; the guard checks that a tab is playable, not where it came from. Only public-domain
songs are named in the demos ("House of the Rising Sun"). For any other song Woodshed shows "Chords as you know them:
check against your source", and you can paste the chords yourself on the start page (this one needs a model key).

## Tests

```bash
npm run typecheck && npm test                 # 88 vitest tests
./local.sh node e2e/run.cjs replays           # all replays + follow-ups + pin round trip, 1440 and 390 px
./local.sh node e2e/run.cjs live              # four live questions and a live follow-up (needs the model env)
./local.sh node e2e/listen.cjs                # Chromium fake mic plays a G chord, the chord check lights
./local.sh node e2e/playalong.cjs             # fake mic plays G over a G C G C lane: G graded clean, C missed, logged
./local.sh node e2e/share.cjs                 # a share link reopens the screen and its tempo with 0 calls
./local.sh node e2e/drills.cjs                # fake mic: changes counted, wait mode, quiz, band, speed trainer, timing calibrated
./local.sh node e2e/demo.cjs                  # no mic at all: the demo player drives changes, wait mode, quiz and timing
./local.sh node e2e/tab.cjs                   # a riff plays in tab mode, 50% halves the tempo, shift-click loops bars
```

`local.sh` is an untracked helper that exports the model env and `PLAYWRIGHT_MODULE`. Browsers always run headless and
muted. Screenshots: `docs/shots/`. Self-review: `docs/REVIEW.md`.

## Credits

Samples: FluidR3_GM (CC BY 3.0) via gleitz/midi-js-soundfonts. Fonts: Young Serif and Atkinson Hyperlegible Next (OFL).
Libraries: OpenUI, tonal, pitchy (MIT). Film v4 music bed: "Chill lofi inspired" by omfgdude (CC0). Full list in
[CREDITS.md](CREDITS.md).

## Limits

The ukulele voice is a nylon-guitar sample, and the chord check hears pitch classes, not the exact shape.
