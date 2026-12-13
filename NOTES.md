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
