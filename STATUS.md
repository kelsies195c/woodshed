# Status

Woodshed, Burn The Chat buildathon (OpenUI), Application track. Public at github.com/kelsies195c/woodshed, live at https://main.dsold6el2kalw.amplifyapp.com (AWS Amplify, every push to main deploys).

| Phase | Status |
|---|---|
| 1. Scaffold, theory layer and tests, audio engine | done |
| 2. Parts library (27 with Tab, the listening drills and NextSteps), generated prompt, guard with filler rules | done |
| 3. Model route, streaming, self-heal, 6 replays, `$state` wiring, playback | done |
| 4. Listen mode (tuner, chord check) with fake-mic tests | done |
| 5. My practice (pins, log, streak, week), follow-up edits, instrument switch | done |
| 6. Design, motion, sound, phone layout, keyboard, a11y | done |
| 7. Playwright, screenshots, 3 polish passes, self-review fixes | done (`docs/REVIEW.md`) |
| 8. Demo film, 2 review passes | done (`video/FILM.md`) |
| 9. README, credits, deploy prep, this file | done |
| 10. Tap-not-type next steps, demo player (no instrument), pick up where you left off, My practice drawer | done (13 Dec) |
| 11. Visual pass: compact head, centred chord charts, light control rail, brass-edged drills, focused fret quiz | done (13 Dec) |

## Tests (13 Dec 2026)

- **vitest: 88 passing** (13 Dec, latest). Earlier count: **62 passing** in 5 files: theory, scheduler, guard, listen (WAV fixtures), pins and practice log.
  No network.
- **Replays e2e:** 6 of 6 at 1440 px and 390 px, no page errors, 0 model calls. Each played (the right chord lit,
  Space stops). Follow-ups changed only their blocks (blues: `feel`, C to G: `shapes`, `drill`). Pin round trip
  80 bpm in, 80 out, 0 calls.
- **Live e2e:** 4 of 4 questions (waltz 2.8 s, D7 4.1 s after one repair round, ukulele tune and check C 2.1 s, travis
  picking 2.4 s), then a live follow-up "make it slower and add a metronome" changed only `tempo` with 1 call.
- **Fake mic:** Chromium fake capture plays a sampled G chord; the chord check lights green, 0 model calls.
- **Demo player (no mic device):** `e2e/demo.cjs` counted 9 changes in 12 s, finished wait mode (3 chords), a
  10-note fret quiz and 7 graded strums, 0 model calls.
- **Replays (re-recorded 13 Dec):** all eleven end with NextSteps; each tap on the first three replays a recorded
  answer with 0 model calls (`e2e/run.cjs replays`, errors: none).
- **Production build:** `next build` passes (one dynamic route, `/api/generate`).

## Timing accuracy

- Scheduler, simulated clock: metronome beats land on their exact sample at 240 bpm despite timer jitter; notes are
  always scheduled ahead by the lookahead; tempo changes land on the next step without a gap; loops have no gap.
- Picture vs sound (film sync take): worst offset between a drawn downbeat and its metronome click is **20.5 ms**
  (3 downbeats: 20.5, 19.4, 2.9 ms), under one frame at 30 fps.
- Listen mode: pitch within 10 cents on E2, A2, G3, E4; chord match on G, C, D, Em, Am and ukulele F; G never matched
  as C, D or Em.

## Screenshots

`docs/shots/`: 58 PNGs (refreshed 13 Dec 2026). Start page, the eleven replays mid-stream and done at 1440 and 390 px, the follow-ups, the pin
reopen, and the four live answers.

## Film

`video/out/woodshed-demo.mp4`: 63.4 s, 1920×1080, 20.8 MB, −16.1 LUFS. Stills in `video/out/stills/` (8).
Beats: blues hook (live, 1 call) → card → tempo drag 72→89 (0 new calls) → OpenUI Lang program → C to G drill →
chord check with the fake mic (live, 1 call) → "switch to ukulele" (only changed blocks) → pin, reopen, log (streak 1)
→ 390 px pentatonic → end card. The sound is the app's own engine rendered offline; details in `video/FILM.md`.

## Run

```bash
npm ci --no-audit --no-fund
cp .env.example .env.local          # OPENUI_LLM_API_BASE, OPENUI_LLM_API_KEY, OPENUI_LLM_MODEL
npm run dev                         # http://localhost:3277
npm run typecheck && npm test
npm run prompt                      # regenerate prompt/system-prompt.txt from the parts library
# with PLAYWRIGHT_MODULE (and the model env for live) exported, e.g. by an untracked ./local.sh:
node e2e/run.cjs replays
node e2e/run.cjs live
node e2e/listen.cjs
npm run build                       # what amplify.yml runs
```

## Open

- Hosted check (14 Dec): a live ask renders (12-bar blues in E, one repair round, 2 model calls), the recorded answers
  play, the 429 message shows, 390 px has no sideways scroll. Amplify returns the live answer in one piece instead of
  streaming it, so on the hosted site a live screen appears at once; the recorded answers still stream line by line.
