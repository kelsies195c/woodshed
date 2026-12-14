# Woodshed demo film

**v5 (current: every screen born on camera, light voice):** `video/out/woodshed-demo-v5.mp4`: 62.9 s, 1920×1080, 30 fps,
H.264 (crf 17, yuv420p) + AAC 48 kHz stereo, about 24 MB, metadata stripped. Loudness −14.1 LUFS integrated, true peak
−1.6 dBFS. Not tracked (the repo goes public; only v1 and v4 are). Stills: `video/out/stills-v5/`.

| # | time (s) | clock | headline | how the screen is made |
|---|---|---|---|---|
| 1 | 0–3.4 | 6:42 PM | I want to learn the blues. / So I just ask. | typed in the app (live) |
| 2 | 3.4–8.6 | 6:42 PM | It writes the lesson. / Line by line, part by part. | live stream, real speed, counter 0 → 1 → 2 (repair round) |
| 3 | 8.6–14.4 | 6:50 PM | Playing alone is dull. / A band joins in. | the lane, the Band panel |
| 4 | 14.4–21.2 | 7:15 PM | I only own a ukulele. / It rewrites two lines. | tapped next step (live), the patch lights `play =` and `next =`, counter 2 → 3, then the ukulele lane |
| 5 | 21.2–28.5 | 7:40 PM | My strumming keeps rushing. / It writes a timing drill. | card → pane → push-in on `meter = TimingMeter(` → the meter grades the demo player |
| 6 | 28.5–35.7 | 8:20 PM | I keep fumbling C to G. / It writes a one-minute drill. | card → `reps = ChangeChallenge(` → the ring counts |
| 7 | 35.7–43.3 | 9:30 PM | Tabs lose me mid-riff. / It writes a riff that scrolls. | card → `riff = Tab(` → the tab flows |
| 8 | 43.3–51.0 | 10:20 PM | My solos sound the same. / It maps the scale. | card → `scale = Card([Fretboard(` → the box plays |
| 9 | 51.0–57.9 | 11:30 PM | Keep the evening. / Or send the screen. | Share, the start page numbers, dark → light |
| 10 | 57.9–62.9 | — | end card (light) | — |

- **Voice:** Kokoro af_heart, `vo/lines-v5.json` (wavs in `vo/v5/`, untracked), six short lines placed only where the
  app is silent (while the pane writes, on the share), so none covers a part's first sound.
- **The recorded beats' ask:** the clicked start-page card carries the question in the learner's words; the headline
  and its dark floor fade in when the pane opens, so the card can be read first.
- **Takes:** `v5-rush`, `v5-switch`, `v5-riff`, `v5-penta` (1440 px, recorded answers, 0 model requests); the live
  `write` take and the `share` take are reused from v3/v4.
- **Mix:** the app bus is now summed in numpy; ffmpeg's amix ended a bus of many delayed pieces early (62.9 s → 54.2 s).
- Rebuild: `python3 -I make_timeline_v5.py`, then `FILM=v5 CHUNK=75 heavy-run ./render.sh` (75-frame chunks: the
  2880 px clips push a 150-frame chunk past 3 GB).

## v5 beat sheet (every screen is born on camera)

Planned before the cut. v4's style (problems first, two-line headlines, darkened footage with push-ins and a light
band, the evening clock, no voice, dark-to-light ending), with one new rule: every practice screen in the film is
made on camera. Each problem beat runs: the problem as a headline, the ask, the OpenUI Lang pane writing beside the
screen while the parts land (a push-in on the key statement), then the screen doing its job.

- **The ask.** The blues and the ukulele follow-up are live and typed or tapped in the app. The other screens are
  recorded real model answers that replay with their original token timing through the same pane. In the app a
  recorded answer starts from its card on the start page (typing a question always goes to the live model), so in
  those beats the ask is the click on the card that carries the question. They are labelled "Recorded answer, real
  timing", as the app labels them. Their streams last 1-2 s, so nothing is sped up and no speed badge is needed.
- **Pin and phone are cut.** Neither makes a screen. "Pick up where you left off" still shows in the ending (the
  share take's start page), and the phone width (390 px) has no pane to show the writing.
- All desktop takes for v5 are 1440 px wide, so the pane opens beside the screen.

| # | clock | problem | headline (line 1 / line 2) | ask | key statement | the screen does |
|---|---|---|---|---|---|---|
| 1 | 6:42 PM | "Where do I even start with the blues?" | I want to learn the blues. / So I just ask. | typed, live | — | — |
| 2 | 6:42 PM | (the build) | It writes the lesson. / Line by line, part by part. | live stream, counter 1 → 2 (repair round) | the whole program | the screen assembles |
| 3 | 6:50 PM | "Playing alone is dull." | Playing alone is dull. / A band joins in. | — | — | the lane flows, the Band panel |
| 4 | 7:15 PM | "I only own a ukulele." | I only own a ukulele. / It rewrites two lines. | tapped next step, live, counter 2 → 3 | the lit `play =` and `next =` lines | the ukulele lane |
| 5 | 7:40 PM | "My strumming keeps rushing." | My strumming keeps rushing. / It writes a timing drill. | card, recorded | `meter = TimingMeter(` | the demo player strums, the meter grades |
| 6 | 8:20 PM | "I keep fumbling C to G." | I keep fumbling C to G. / It writes a one-minute drill. | card, recorded | `reps = ChangeChallenge(` | the ring counts clean changes |
| 7 | 9:30 PM | "Tabs lose me mid-riff." | Tabs lose me mid-riff. / It writes a riff that scrolls. | card, recorded | `riff = Tab(` | the tab flows past the playhead |
| 8 | 10:20 PM | "My solos all sound the same." | My solos sound the same. / It maps the scale. | card, recorded | the Fretboard statement | the box plays note by note |
| 9 | 11:30 PM | "Did tonight count?" | Keep the evening. / Or send the screen. | — | — | Share, the start page numbers, dark → light |
| 10 | — | — | end card (light) | — | — | — |

**v4 (story style, no voice):** `video/out/woodshed-demo-v4.mp4`: 62.6 s, 1920×1080, 30 fps, H.264 (crf 17, yuv420p) +
AAC 48 kHz stereo, 21.1 MB (tracked), metadata stripped. Loudness −14.5 LUFS integrated, true peak −2.2 dBFS. Stills:
`video/out/stills-v4/`. The beat sheet is below; as cut:

| # | time (s) | clock | headline | take |
|---|---|---|---|---|
| 1 | 0–6.0 | 6:42 PM | My strumming keeps rushing. / It times every hit. | rush |
| 2 | 6.0–12.0 | 7:05 PM | I keep fumbling C to G. / Every clean change counts. | switch |
| 3 | 12.0–15.4 | 7:30 PM | I want to learn the blues. / So I just ask. | write (live) |
| 4 | 15.4–20.0 | 7:30 PM | It writes the lesson. / Line by line, part by part. | write: the pane writes, real speed, counter 1 → 2 |
| 5 | 20.0–25.8 | 7:41 PM | Practising alone is dull. / A band follows the chords. | write |
| 6 | 25.8–32.6 | 8:15 PM | I only own a ukulele. / One tap. Only that changes. | write (live follow-up): lit lines, counter 2 → 3, then the ukulele lane |
| 7 | 32.6–38.8 | 9:02 PM | Tabs lose me mid-riff. / Here the tab moves. | gallop |
| 8 | 38.8–44.5 | 10:20 PM | I'll forget this by tomorrow. / Pin it. It waits. | gallop |
| 9 | 44.5–50.7 | 10:48 PM | Away from the desk? / The scales fit your phone. | phone |
| 10 | 50.7–57.6 | 11:30 PM | Keep the evening. / Or send the screen. | share: Share, the start page numbers, dark → light |
| 11 | 57.6–62.6 | — | Woodshed / Ask how to play it. Get a screen you can play. | end card (light) |

Notes:
- **Sound:** the app's engine audio for the same segments, in sync. The app is silent in about a third of the film
  (typing, the stream, the pin, the share), so a CC0 bed ("Chill lofi inspired" by omfgdude, OpenGameArt) fills the
  gaps: about 14 dB under the app before mastering and sidechain-ducked far down whenever the app plays. The mix
  is too wide for loudnorm's linear mode, so v4 uses gain and a brick-wall limiter (`limit` in the timeline).
- **Share take:** a recorded answer practised for 33 s (the app logs sessions of 30 s or more when the page goes
  away), Share (headless Chromium denies the clipboard, so the app's own fallback toast says the link is in the
  address bar), the link opened in a new page load (that logs the session), the start page with 1 day streak, 0.6 min
  today, best 72 bpm, then the theme toggle. No model call.
- **Honesty:** the clock is a story device; the takes were not shot at those times. The live beats (3, 4, 6) are
  real speed with nothing cut; recorded answers are labelled in the corner line.
- Rebuild: `python3 -I make_timeline_v4.py`, then `FILM=v4 CHUNK=150 flock <heavy.lock> ./render.sh`.

**v3 (voiced):** `video/out/woodshed-demo-v3.mp4`: 65.9 s, 1920×1080, 30 fps, H.264 (crf 17, yuv420p) + AAC
48 kHz stereo, 26.7 MB (not tracked), metadata stripped. Loudness −16.0 LUFS integrated, true peak −2.0 dBFS. Stills:
`video/out/stills-v3/`. It shows the model writing: the app opens the program pane beside the screen while an answer
streams, so the hook keeps the whole live stream (real speed, nothing cut) with the OpenUI Lang writing line by line
on the right while the parts land on the left, the repair round included (the pane starts over; counter 1 → 2). The
separate Program beat is gone. The ukulele follow-up streams with the pane open again: the rewritten lines are lit
(`.pline.changed`) and only that part of the screen changes.

| beat | time (s) | take | what |
|---|---|---|---|
| hook | 0–13.0 | write (live) | typed, the pane writes beside the screen (real speed), a push-in on the finished code, it folds, count-in, the lane |
| card | 13.0–15.5 | write | "Ask how to play it. Get a screen you can play." over the groove |
| band | 15.5–19.7 | write | the Band panel, drums and bass |
| edit | 19.7–30.4 | write (live) | "Same on ukulele": the pane writes again, rewritten lines lit, the changed part ringed, then the ukulele lane |
| rush | 30.4–37.7 | rush | demo player, timing meter |
| switch | 37.7–44.0 | switch | C to G, one-minute changes |
| gallop | 44.0–49.1 | gallop | the riff tab flows |
| pin | 49.1–54.9 | gallop | Pin, the start page, pick up where you left off |
| phone | 54.9–61.3 | phone | 390 px, the scale box plays |
| end | 61.3–65.9 | — | end card |

Voice: Kokoro af_heart, `vo/lines-v3.json` (wavs in `vo/v3/`, untracked). Rebuild: `python3 -I make_timeline_v3.py`,
then `FILM=v3 RENDER_MEM=4G CHUNK=200 flock <heavy.lock> ./render.sh`. The live take `write` made 2 requests
(the screen, with the app's own repair round, and the follow-up); 4 requests were spent getting it (one take had a
stop-button misclick in the script, one live answer fell back to the warm-up screen and was rejected by the take's
check).

**v2:** `video/out/woodshed-demo-v2.mp4`: 64.6 s, 1920×1080, 30 fps, H.264 (crf 17, yuv420p) + AAC 48 kHz
stereo, 26.9 MB, metadata stripped. Loudness −16.0 LUFS integrated, true peak −1.4 dBFS (ebur128). It is over
25 MB, so it is not tracked (`.gitignore`); the stills are in `video/out/stills-v2/`.

**v1:** `video/out/woodshed-demo.mp4` (63.4 s), kept as it was. It shows the earlier page layout (tempo slider, follow-up
chips, fake-mic chord check); its takes no longer run against the current app.

## v4 beat sheet (story style: problems first, one evening, no voice)

Planned before the cut. Each beat: a real problem in a learner's words, then the app handles it on real footage. Two-line
headlines (line 1 white, line 2 accent), darkened full-bleed footage with slow push-ins and a light band on the detail
that matters, a small clock for the evening. No voice-over: the soundtrack is the app's own engine audio, in sync, at
−14 LUFS. The clock is a story device (one evening of practice); the takes were not shot at those times.

| # | clock | problem, in the user's words | headline (line 1 / line 2) | footage |
|---|---|---|---|---|
| 1 | 6:42 PM | "My strumming keeps rushing." | My strumming keeps rushing. / It times every hit. | rush take: the demo player strums, the meter marks each hit |
| 2 | 7:05 PM | "I keep fumbling C to G." | I keep fumbling C to G. / Every clean change counts. | switch take: the 60-second drill counts changes |
| 3 | 7:30 PM | "I want the blues. Where do I start?" | I want to learn the blues. / So I just ask. | write take: the question is typed |
| 4 | 7:30 PM | (the build) | It writes the lesson. / Line by line, part by part. | write take: the OpenUI Lang pane writes while the screen assembles beside it, real speed; model-call counter (call 2 is the app's repair round) |
| 5 | 7:41 PM | "I can't keep time alone." | Playing alone drags. / A band follows the chords. | write take: play, the Band panel, drums and bass |
| 6 | 8:15 PM | "I only own a ukulele." | I only own a ukulele. / One tap. Only that changes. | write take: live follow-up, the pane opens with the rewritten lines lit, the changed part, then it plays on ukulele; counter 2 → 3 |
| 7 | 9:02 PM | "Tabs lose me mid-riff." | Tabs lose me mid-riff. / Here the tab moves. | gallop take: the tab flows past the playhead |
| 8 | 10:20 PM | "Tomorrow I'll forget this." | I'll forget this by tomorrow. / Pin it. It waits. | gallop take: Pin, the start page, pick up where you left off |
| 9 | 10:48 PM | "I'm away from the desk." | Away from the desk? / The scales fit your phone. | phone take: the scale box plays note by note |
| 10 | 11:30 PM | "Did tonight count?" | Keep the evening. / Or send the screen. | share take: Share copies a link, the link opens the screen without a model call, the start page shows the streak, minutes and best tempo, the theme flips dark to light |
| 11 | — | — | end card (light): Woodshed / Ask how to play it. Get a screen you can play. | name, tagline, URL |

Proof layer, kept small: the model-call counter only in beats 4 and 6; one bottom line where a source matters (live
model in 4 and 6, demo player in 1–2, recorded answers in 7–10).

## Sound

The soundtrack is Woodshed's own audio engine. Every take logs the commands it sent to the engine (play, stop, tempo,
pattern, band, backing, demo player, with the audio-clock and wall-clock time of each). `audio.mjs` replays that log in
the app's own `renderOffline` (an OfflineAudioContext with the same samples and synth) and writes
`takes/<take>/app.wav`. `mix.py` cuts the same segments the picture uses and lays them at the same film time. No music
bed. Nothing was played aloud or captured from a loopback.

- **Demo player:** the drills in the rush and C-to-G beats are graded from the demo player, which strums Woodshed's own
  guitar samples into the listener. Until this film the demo player did not write to the engine log, so an offline
  render would have been silent there. `lib/audio/engine.ts` now records each `demoPlay` (chord or note, instrument,
  and its scheduled offset, including the timing meter's small human jitter) and `renderOffline` replays it on the same
  demo bus. What you hear in those beats is what the listener heard: 9 muted strums in the rush take, 11 C and G strums
  in the C-to-G take (the drill counted 10 changes).
- **Sync check** (`sync.py`, take `sync`): the timing drill with Chromium's default fake mic, so the guitar goes quiet
  and only the click plays. Visual downbeats (the transport's first beat pip, rAF) against click onsets in the rendered
  WAV. 5 downbeats, worst offset **28.4 ms** (3.4, 28.4, 5.3, 7.8, 11.1 ms), under one frame (33.3 ms). PASS. A first
  run of the same take had one downbeat at 66 ms (the other four under 23 ms); the re-run passed.
- **Voice:** Kokoro-82M, voice af_heart (local), levelled to −20 LUFS. The app bus sits at −21 LUFS and ducks about
  8–12 dB under the voice where the app is playing.

## Beats

| Film time | On screen | Voice | Model calls |
|---|---|---|---|
| 0.0–8.6 | "Teach me a 12-bar blues in A" is typed, the screen streams in (wait cut), play: the count-in and the chord lane start | "Type what you want to play, in plain words." / "It writes a practice screen, and the screen plays." | 0 → 1 → 2 (live answer + the app's repair round) |
| 8.6–11.2 | Card: "Ask how to play it. Get a screen you can play." (the blues keeps playing under it) | "Ask how to play it. Get a screen you can play." | |
| 11.2–15.2 | Band pill: the drums and bass panel opens beside the flowing lane | "A band joins in. Drums and bass follow the chords." | still 2 |
| 15.2–19.5 | Program: the OpenUI Lang the model wrote (`Query("theory.progression", …)`, `Band(…)`, `NextSteps(…)`) | "The model wrote this, in Open U I Lang." | still 2 |
| 19.5–28.7 | Stop, tap the next step "Same on ukulele": only the timeline part (and the next steps) come back, spotlighted "Changed", ukulele chord charts; play again, the ukulele lane counts in and flows | "Tap a next step. Only the changed part is rewritten, and now it plays on ukulele." | 2 → 3 (live follow-up) |
| 28.7–36.4 | "My strumming keeps rushing" (recorded): No guitar? Demo, Check my timing; the demo player's muted strums land on the meter, streak climbs | "No guitar? The demo player strums, and the meter times every hit." | 0 |
| 36.4–42.7 | "I keep fumbling the switch from C to G" (recorded): demo player on, one-minute changes, the ring counts clean changes | "C to G. It counts every clean change for a minute." | 0 |
| 42.7–47.8 | Gallop riff (recorded): the flowing tab plays past the playhead | "Ask for a riff, and the tab flows past the playhead." | 0 |
| 47.8–53.6 | Pin, start page with "Pick up where you left off", tap it: the riff screen is back at once | "Pin it. The start page picks up where you left off." | 0 |
| 53.6–60.0 | 390 px phone in a bezel: the A minor pentatonic box plays note by note | "On a phone, the scale box plays note by note." | 0 |
| 60.0–64.6 | End card: Woodshed, tagline, Built with OpenUI, demo link placeholder, github.com/kelsies195c/woodshed | "Woodshed. Built with Open U I." | |

Model waits are jump-cut; nothing is sped up. The counter in the corner is the app's own footer counter (it counts
every model call), logged by `rec.mjs` at every change and checked against the ledger of `/api/generate` requests
(`make_timeline.py` asserts the counter never misses a request).

**The repair round.** All 6 live runs of "Teach me a 12-bar blues in A" for this film came back "Fixed after one
repair round": the first answer failed one of the app's own checks and the server fixed it (in the used take with a
second model call inside the same request, the footer counter shows it). The film keeps
that: the counter goes 1 → 2 while the screen streams in, the app shows "Fixed after one repair round" under the
question, and the source note says call 2 is the repair round. The live "Same on ukulele" follow-up needed no repair.

**Stopped before the follow-up.** The take stops the groove before tapping "Same on ukulele" and presses play again
after the edit. In a dry run, tapping it while playing left the old guitar groove running while the stage showed the
new ukulele screen at rest (the stage no longer recognised the running groove as its own). Not fixed in the app.

**"Changed" spotlight.** The brass ring and the "Changed" label in the edit beat are drawn by the film around the
real rect of the part the app marked as changed (`.part.changed`). The app's own small "Changed" flag on that part sits
at its top edge and is partly clipped by the stage box, so the film's label is placed over it.

## Review passes

1. **Pass 1** (frames every 2 s + close-ups of the counter, the program, the Changed ring, the pin and the end card):
   the push onto the stage cut the top of the band beat and let the card touch the source note; the edit beat ended
   still in the count-in, before the ukulele groove; the rush and C-to-G wide shots showed half of the top bar; the
   rush beat ended with one dot on the meter; the C-to-G voice line came before the drill started; the program card
   ran under the source note. Fixed by re-framing the stage push (below the head), lengthening the edit and rush
   segments, trimming the C-to-G, hook and phone segments, re-cueing the C-to-G line to the drill start, and a shorter
   program crop.
2. **Pass 2:** every beat reads; the stage push sits under the head; the edit beat ends with the ukulele groove
   playing; the meter shows four strums, the ring counts to 6; each voice line lands on what it describes (C to G
   line at the drill start, pin line over the pin and the start page); the counter matches the app's footer
   (0, 1, 2 during the hook, 3 after the follow-up, 0 for every recorded beat). The opening 4 s were silent (typing
   makes no sound), so a voice line over the typing was added (audio only, re-mixed). Final checks: −16.0 LUFS
   integrated, true peak −1.4 dBFS, 1920×1080 30 fps H.264 High yuv420p, AAC 48 kHz stereo, no metadata beyond the
   container defaults; a `strings` scan of the file for personal names, home paths and email addresses finds none.

## Rebuild

```bash
npm run dev                                                   # the app on :3277 (model env from an untracked start script)
cd video
for t in blues rush switch gallop phone sync; do ../local.sh node takes.mjs $t; python3 -I encode.py takes/$t; done
                                                              # local.sh (untracked) exports PLAYWRIGHT_MODULE; blues = 2 requests
../local.sh node audio.mjs blues rush switch gallop phone sync
python3 -I sync.py takes/sync
python3 -I make_timeline.py
/tmp/cutroom-story/venv/bin/python vo/make_vo.py <kokoro model dir> af_heart   # only for missing vo/*.wav
RENDER_MEM=4G CHUNK=200 flock <video-kit>/render.lock ./render.sh  # prep -> Remotion (chunked) -> mix -> review frames
```

The blues take checks the live answer (a play button, a chord lane, a Band panel, next steps, no error notice) and the
live edit (a part marked changed, no notice) and throws if either is unusable; run it again in that case.
