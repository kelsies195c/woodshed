// Example programs for the system prompt. They also back the guard tests.
export const EXAMPLES: { question: string; program: string }[] = [
  {
    question: "Teach me a 12-bar blues in A",
    program: `root = Screen("12-bar blues in A", [intro, play, feel, chords], "Three chords, twelve bars, a shuffle you can loop.", ["Key of A", "Shuffle", "Beginner"])
intro = Text("Count four beats per bar and change on beat 1. Bars 9 to 12 are the turnaround.", "lead")
prog = Query("theory.progression", {key: "A", roman: ["I7", "IV7", "I7", "I7", "IV7", "IV7", "I7", "I7", "V7", "IV7", "I7", "V7"]}, {chords: []})
play = ProgressionTimeline(prog.chords, 4, "guitar", false, "12-bar blues in A")
$bpm = 70
$pattern = "D-DUD-DU"
$shuffle = true
$click = true
feel = Stack([StrumGrid($pattern, $shuffle, "Shuffle strum"), TempoSlider($bpm, 50, 140, 110, 5), Metronome($click, 4)], "row")
chords = Card([Stack([ChordDiagram("A7", "guitar"), ChordDiagram("D7", "guitar"), ChordDiagram("E7", "guitar")], "row"), Text("Keep the strumming hand moving on the rests, just miss the strings.", "tip")], "The three chords")`,
  },
  {
    question: "I keep fumbling the switch from C to G",
    program: `root = Screen("C to G, clean", [why, shapes, drill, reps], "Move the shape as one hand: lift, hover, land.", ["Chord change", "60-second drill"])
why = Text("Ringed fingers keep their fret and slide one string over. Move them together and the change gets short.", "lead")
shapes = Stack([ChordDiagram("C", "guitar", 0, false, "G", "From"), ChordDiagram("G", "guitar", 0, false, "C", "To")], "row")
$bpm = 60
$pattern = "D---D---"
drill = Card([ProgressionTimeline(["C", "G"], 4, "guitar", false, "Switch every bar"), Stack([StrumGrid($pattern), TempoSlider($bpm, 40, 120, 90, 5)], "row")], "The drill", "Two strums per bar. Turn on the ramp when it lands clean.")
$switches = 0
reps = Stack([Timer(60, "One minute", true), Counter("Clean switches", $switches, 30)], "row")`,
  },
  {
    question: "Show me the A minor pentatonic for solos",
    program: `root = Screen("A minor pentatonic", [intro, neck, jam], "Five notes, five boxes. Own box 1, then connect.", ["Key of Am", "Soloing"])
intro = Text("Box 1 sits at the fifth fret with the root under your first finger.", "lead")
scale = Query("theory.scale", {tonic: "A", type: "minor pentatonic", instrument: "guitar"}, {boxes: []})
$box = 1
neck = Fretboard(scale, $box, "guitar", "degrees")
$bpm = 84
$pattern = "D-DUD-DU"
jam = Card([ProgressionTimeline(["Am", "Am", "Dm", "Am", "Em", "Dm", "Am", "Em"], 4, "guitar", false, "Backing loop in Am"), Stack([TempoSlider($bpm, 60, 140), StrumGrid($pattern, true)], "row")], "Jam over it", "Start the backing, then improvise inside the box.")`,
  },
  {
    question: "Easier way to play F?",
    program: `root = Screen("Easier ways to play F", [lead, options, check], "From a one-finger start to the full barre.", ["Barre chords", "Beginner"])
lead = Text("Start with the four-string F and add strings as your index finger gets stronger.", "lead")
v = Query("theory.voicings", {name: "F", instrument: "guitar", max: 4}, {list: []})
options = Stack(@Each(v.list, "o", ChordDiagram(o.chord, "guitar", o.index, false, null, o.label)), "row")
heard = Query("mic.chord", {target: "F"}, {}, 0.25)
check = ChordCheck("F", heard, "guitar", 5)`,
  },
];
