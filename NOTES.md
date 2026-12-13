# Notes and decisions

## Field check (13 Dec 2026)
- Read the public leaderboard (`/api/leaderboard`, 133 entries, all pages).
- Music entries: RackSmith (application, 174 votes, beat + effect rack), YuE Music Studio (song generation),
  Suitcase (AI band writes a song). **No instrument-practice entry.** Woodshed is about learning to play.

## Decisions
- **Next.js (App Router) for Amplify SSR.** One server route streams the model; everything else is client-side.
- **Own Web Audio engine instead of Tone.js.** The lookahead scheduler is ~250 lines, pure and tested with a simulated
  clock; the same code drives the live context and the OfflineAudioContext used for the film. Tone.js would add
  ~300 KB for the same.
- **Voicings are searched, not hand-typed.** A playable-shape search (4-fret window, no interior mutes, bass note
  lowest, at most 4 fingers counting a barre) over the real tuning. A small table of familiar shapes only ranks them.
  Fingers come from a rule (barre on the lowest fret when needed, then fret order), which reproduces the standard
  fingerings for the open and barre chords we test.
- **Samples:** FluidR3_GM via gleitz/midi-js-soundfonts (CC BY 3.0). Steel guitar (9 notes), nylon guitar standing in
  for ukulele (6 notes, there is no GM ukulele), grand piano (11 notes). Notes in between are pitch-shifted from the
  nearest sample (at most ±2–3 semitones).
- **Clicks are synthesized** (metronome, count-in woodblock, success chime), so they are sample-accurate oscillators.
- **Replays record the final passing answer with its real token timing.** When the guard needed a repair round, the
  replay file says `repaired: true` and holds the repaired answer. Recording happened through the same route the app
  uses; replays then play from the browser with no network.
- **Prompt examples are deliberately not the six demo questions,** so the recorded answers can't be copies of examples.
- **Guard leniency:** a 7-step strum pattern is padded with one rest instead of rejected (the model writes 7 often and
  the meaning is clear). Everything else that the parts can't play or draw is rejected and repaired.
- **Orphans are fixed in code.** When the only issue is a block the model defined but forgot to place, it is appended
  to the root instead of spending a repair call (seen in one of five live runs).
- **A changed state default lights its parts.** "make it faster" only changes `$bpm`; the parts bound to it get the
  "Changed" spotlight, and the screen remounts with the new value (OpenUI keeps old `$state` values on reparse).
- **Port 3277 for dev,** because another local project already uses 3210.
- **Playhead looks 25 ms ahead of the audio clock** (`VISUAL_LEAD`): measured with the film's sync check, the drawn beat
  lagged the click by about one frame (rAF, React commit, paint). With the lead and an always-running position loop the
  worst offset is about 20 ms.
- **The film's soundtrack is the app's own engine, rendered offline** from each take's event log (a `state` snapshot is
  logged before every `play` so the replay starts with the same tempo, feel and volume). No music bed under the
  playing; nothing is played aloud.
- **The live blues take was re-recorded until it needed no repair round,** so the on-screen counter (1) and the request
  ledger (1) say the same thing. Earlier takes that needed a repair showed 2 and were dropped, not edited.
- **Live demo URL is a placeholder** in the film's end card and README until a deploy exists (deploy is out of scope here).

- **Tabs are text the model writes, not a grid it fills.** `6:0pm/16 5:2+4:2/4 | ...` is short enough for a
  model to get right and for `lib/tab.ts` to check every bar adds up to the meter; a broken tab goes back for a
  repair round like a bad chord. One engine step is a 16th and each string is its own voice, so a new note on a
  string chokes the last one. Copyrighted riffs are never tabbed: the prompt asks for an original riff in the
  same style and a line saying so.
