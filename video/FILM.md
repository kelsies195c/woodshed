# Woodshed demo film

`video/out/woodshed-demo.mp4`: 63.4 s, 1920×1080, 30 fps, H.264 + AAC 192k, 20.8 MB.
Loudness −16.1 LUFS integrated, true peak −1.0 dBFS (ebur128). Stills: `video/out/stills/`.

## Sound

The soundtrack is Woodshed's own audio engine. Every take logs the commands it sent to the engine (play, stop, tempo,
pattern, metronome, with the audio-clock and wall-clock time of each). `audio.mjs` replays that log in the app's own
`renderOffline` (an OfflineAudioContext with the same samples and synth) and writes `takes/<take>/app.wav`. `mix.py`
cuts the same segments the picture uses and lays them at the same film time. No music bed. Nothing was played aloud
or captured from a loopback.

- **Sync check** (`sync.py`, take `sync`): visual downbeats (the transport's first beat pip) against metronome accent
  onsets in the rendered WAV. 3 downbeats, worst offset **20.5 ms**, under one frame (33.3 ms). PASS.
- **Mic beat:** the chord-check take ran with Chromium's fake mic fed `audio/mic-G.wav` (a G chord strummed with the
  app's own guitar samples). The film mixes that WAV in from the moment the mic opened, so the chord you hear is the
  chord the check heard.
- **Voice:** Kokoro-82M, voice af_heart, levelled to −20 LUFS. The app bus sits at −21 LUFS and ducks about 8–11 dB
  under the voice.

## Beats

| Film time | Beat | Source | Model calls |
|---|---|---|---|
| 0.0–7.8 | "Teach me a 12-bar blues in A" streams in, counts in and plays | live model, real speed | 1 |
| 7.8–10.2 | Card: "Ask how to play it. Get a screen you can play." (the blues keeps playing) | | |
| 10.2–18.5 | Tempo slider dragged 72 → 89 while it plays; the groove speeds up on the next beat | same take | still 1 |
| 18.5–22.6 | Program panel: the OpenUI Lang the model wrote | same take | still 1 |
| 22.6–29.7 | "I keep fumbling the switch from C to G": shared fingers, the drill plays | recorded answer, real timing | 0 |
| 29.7–35.6 | Chord check: the fake mic plays G, the diagram and wheel turn green, success chime | live model | 1 |
| 35.6–42.2 | Follow-up "switch to ukulele": only the two changed blocks are rewritten and marked | recorded follow-up | 0 |
| 42.2–50.7 | Pin → start page → reopen from My practice at 80 bpm → log: streak 1, best 80 | same | 0 |
| 50.7–58.6 | 390 px phone: A minor pentatonic box plays note by note | recorded answer | 0 |
| 58.6–63.4 | End card: Woodshed, tagline, Built with OpenUI, demo link placeholder, github.com/kelsies195c/woodshed | | |

Model waits are jump-cut; nothing is sped up. The counter in the corner of each beat is the app's own footer counter,
checked against a ledger of `/api/generate` requests recorded with every take.

## Review passes

1. **Pass 1** (full contact sheet, every 2 s): the opening held on an empty screen while the model answered, the
   chord-check beat did the same, the program line's voice ran into the next beat's line, the pin beat cut before the
   streak updated. Fixed by retiming the segments and the voice cue.
2. **Pass 2:** every beat reads; counters match the ledger; streak and best bpm visible; voice lines no longer overlap;
   identity strings absent from the file (`strings | grep` empty).

## Rebuild

```bash
npm run dev                                                   # the app on :3277 (model env from an untracked start script)
cd video
for t in blues switch check phone sync; do ../local.sh node takes.mjs $t; done   # local.sh (untracked) exports PLAYWRIGHT_MODULE
../local.sh node audio.mjs mic                                # make the fake-mic G before the check take
../local.sh node audio.mjs blues switch check phone sync
python3 -I sync.py takes/sync
python3 -I make_timeline.py
flock <video-kit>/render.lock ./render.sh                     # prep -> Remotion (chunked) -> mix -> review frames
```
