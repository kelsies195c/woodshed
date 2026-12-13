// Example programs for the system prompt (deliberately not the demo questions). They also back the guard tests.
export const EXAMPLES: { question: string; program: string }[] = [
  {
    question: "Strum the I V vi IV in G",
    program: `root = Screen("I–V–vi–IV in G", [intro, play, feel, chords, next], "The four chords under half the songs on the radio.", ["Key of G", "Strumming", "Beginner"])
intro = Text("Change on beat 1 and keep your hand moving even when you miss a strum.", "lead")
prog = Query("theory.progression", {key: "G", roman: ["I", "V", "vi", "IV"]}, {chords: []})
play = ProgressionTimeline(prog.chords, 4, "guitar", false, "G D Em C")
$bpm = 76
$pattern = "D-DU-UDU"
$click = true
feel = Stack([StrumGrid($pattern), TempoSlider($bpm, 50, 140, 100, 4), Metronome($click, 4)], "row")
chords = Card([Stack([ChordDiagram("G", "guitar"), ChordDiagram("D", "guitar"), ChordDiagram("Em", "guitar"), ChordDiagram("C", "guitar")], "row")], "The four shapes")
next = NextSteps(["10 bpm slower", "Add a band", "Same on ukulele"])`,
  },
  {
    question: "Drill the change from Am to E",
    program: `root = Screen("Am to E, clean", [why, shapes, drill, reps, next], "Same shape, one string over.", ["Chord change", "Drill"])
why = Text("Your fingers keep their shape and move up one string together.", "lead")
shapes = Stack([ChordDiagram("Am", "guitar", 0, false, "E", "From"), ChordDiagram("E", "guitar", 0, false, "Am", "To")], "row")
$bpm = 56
$pattern = "D---D---"
drill = Card([ProgressionTimeline(["Am", "E"], 4, "guitar", false, "Switch every bar"), Stack([StrumGrid($pattern), TempoSlider($bpm, 40, 120, 90, 4)], "row")], "The drill")
reps = ChangeChallenge(["Am", "E"], 60, "guitar")
next = NextSteps(["Harder: Am, E, Dm", "30 seconds", "Same on ukulele"])`,
  },
  {
    question: "Get my 12-bar shuffle in E up to speed",
    program: `root = Screen("Shuffle in E, faster", [play, band, speed, feel, next], "Same 12 bars, a little faster every clean pass.", ["Blues", "Speed"])
prog = Query("theory.progression", {key: "E", roman: ["I7", "I7", "I7", "I7", "IV7", "IV7", "I7", "I7", "V7", "IV7", "I7", "V7"]}, {chords: []})
play = ProgressionTimeline(prog.chords, 4, "guitar", false, "12-bar in E")
band = Band("shuffle")
$bpm = 70
speed = SpeedTrainer($bpm, 70, 110, 4)
$pattern = "D-DUD-DU"
feel = Stack([StrumGrid($pattern, true), TempoSlider($bpm, 50, 140)], "row")
next = NextSteps(["Straight rock feel", "Drill the turnaround", "Play along graded"])`,
  },
  {
    question: "Fingerpick a gentle C major on ukulele",
    program: `root = Screen("Gentle picking in C", [play, pick, tempo, scale, next], "Thumb on the bass, fingers roll up and back.", ["Ukulele", "Fingerpicking"])
prog = Query("theory.progression", {key: "C", roman: ["I", "vi", "IV", "V"]}, {chords: []})
play = ProgressionTimeline(prog.chords, 4, "ukulele", true, "C Am F G")
$pattern = "B 3 2 1 B 3 2 1"
pick = PickPattern($pattern, "ukulele")
$bpm = 66
tempo = TempoSlider($bpm, 40, 110)
s = Query("theory.scale", {tonic: "C", type: "major", instrument: "ukulele"}, {boxes: []})
$box = 1
scale = Card([Fretboard(s, $box, "ukulele", "notes")], "Melody notes", "Pick out a tune over the chords.")
next = NextSteps(["Slower", "Waltz feel in 3/4", "Add a melody tab"])`,
  },
  {
    question: "Tune up and check my D chord",
    program: `root = Screen("Tune, then check D", [tune, check, log, next], "In tune first, then every string of D ringing.", ["Listen mode"])
pitch = Query("mic.pitch", {instrument: "guitar"}, {}, 0.1)
tune = Card([Tuner(pitch, "guitar")], "Tune up")
heard = Query("mic.chord", {target: "D"}, {}, 0.25)
check = ChordCheck("D", heard, "guitar", 5)
history = Query("practice.log", {}, {})
logIt = Mutation("log.session", {title: "Tune and check D", bpm: 0})
log = Card([PracticeLog(history), Button("Log practice", Action([@Run(logIt), @Run(history)]))], "Today")
next = NextSteps(["Check G next", "Drill D to A"])`,
  },
  {
    question: "A first melody to practice single notes on guitar",
    program: `root = Screen("Ode to Joy, single notes", [intro, melody, feel, next], "Beethoven's tune on the top two strings.", ["Melody", "Tab", "Beginner"])
intro = Text("Use one finger per fret: index on 1, ring on 3. Start at 50% and speed up when it's clean.", "lead")
melody = Tab("Ode to Joy", "1:0/4 1:0/4 1:1/4 1:3/4 | 1:3/4 1:1/4 1:0/4 2:3/4 | 2:1/4 2:1/4 2:3/4 1:0/4 | 1:0/4. 2:3/8 2:3/2", 100, "guitar", 4)
$click = true
feel = Stack([Metronome($click, 4)], "row")
next = NextSteps(["Second half", "Lower octave", "Add a backing band"])`,
  },
];
