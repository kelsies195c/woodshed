# Self-review

Written while looking at every screenshot in `docs/shots/` (1440 and 390 px, start / mid-stream / done, follow-ups, pin
reopen) and the live runs in `docs/e2e-live.json`. Harsh on purpose.

## Found and fixed

| What was wrong | Where it showed | Fix |
|---|---|---|
| Tempo slider and metronome echoed their own engine updates back, React hit "maximum update depth" | first replay run, console | follow effects read the live engine value and skip their own last push |
| A part with `instrument: null` (the model wrote `null` for an optional arg) crashed the voicing search | blues replay | every part normalises its instrument; optional numbers are null-safe |
| Ukulele G drawn as a "Full barre, fret 2" | "switch to ukulele" follow-up | mini barre only when the covered strings are neighbours; "full" means every string. Test added |
| Caption repeated the computed label ("Full barre, fret 1" twice) | Easier F | the role line is hidden when it says the same thing |
| A shape near the nut with no open strings was called "Up the neck, fret 1" | Easier F | named "4-string shape" |
| Phone layout 60 px wider than the screen | 390 px blues | grid tracks use `minmax(0, 1fr)`; the prompt can shrink |
| While a screen streamed in, the hidden phone tab row pushed the transport bar up by 70 px | mid-stream shots | grid rows are placed explicitly |
| Hydration mismatch: pin count read from local storage during the first render | fake-mic run | storage is read after hydration |
| "make it faster" changed `$bpm` but nothing lit up, so the edit looked like it did nothing | blues follow-up | a changed state default lights every block bound to it. Test added |
| One live answer in five fell back to the warm-up screen because the model defined a block and forgot to place it, twice | `live-d7` | orphans are adopted into the root in code before a repair call is spent. Test added |
| Chroma wheel was almost invisible | chord check | normalised to the loudest pitch class; chord tones get a dashed target wedge |
| Box selector wrapped to two lines, "Loop bar" crowded the phone transport | 390 px pentatonic | the selector scrolls sideways; loop stays a keyboard and desktop control |
| Strings ran under the string names on the fretboard | pentatonic | strings start at the nut |
| "Waiting for chords…" was a bare line of grey text | mid-stream | it is a shimmering placeholder the size of the timeline |
| After a follow-up the changed block could be off screen | blues follow-up | the first changed block scrolls into the middle of the view |
| A pin made after an edit reopened at the old tempo (60, not 80) | film take: ukulele edit, then pin | the app keeps the edited state values after the remount, so the pin saves 80 and reopens at 80 |
| Logging a short session left the streak at 0 | film take: log right after pinning | any logged session counts for that day |
| The playhead was drawn about one frame after the beat was heard | film sync check | the picture runs 25 ms ahead of the audio clock, and the position loop keeps running between plays (worst offset 20.5 ms) |
| "How do I play a D7" fell back when the model renamed a block in the root and left the real one unplaced | live run | the rename is swapped for the unplaced block in code; the live run passes |

## Still true (not fixed, by choice or by limit)

- **The model's prose is not checked.** Chords, voicings, tempos and patterns are computed and guarded, but a Text line
  can still describe a fingering wrongly (seen once live on D7). The diagram next to it is always right.
- **Chord check listens for pitch classes, not voicings.** A G played as a barre at fret 3 also lights the open-G
  diagram. Good enough for "is it clean", not for "is it this exact shape".
- **The ukulele voice is a nylon-string guitar sample** pitched into ukulele range. It reads as ukulele in a mix, but a
  player will hear the difference.
- **The tuner on a piano screen** compares against guitar strings.
- **Picking pattern lanes** show all strings even when the pattern only uses three.
- **Live answers take 2 to 5 seconds** with the current model; the replays show the real token timing of recorded
  answers and say so in the corner.
- **The server-side pin test** can prove the program and state round-trip with zero network calls, but not that the slider
  shows the pinned tempo (React state settles after hydration). The browser run checks that (`pin-round-trip`, 80 bpm in
  and 80 bpm out, model calls 0).

## Polish passes

1. First look at all six replays (eight since the tab and play-along answers were added) at 1440: sync loop, null instrument, captions, fretboard labels.
2. Light mode, phone and the ukulele follow-up: mobile overflow, ukulele fingering, Stack spotlight.
3. Full e2e run with mid-stream and live shots: transport row, hydration, state-only edits, orphans, chroma wheel, phone
   selector.
