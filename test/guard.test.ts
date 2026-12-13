import { describe, expect, it } from "vitest";
import schema from "@/prompt/schema.json";
import { EXAMPLES } from "@/lib/examples";
import { adoptOrphans, applyEdit, changedStatements, fallbackProgram, guard, looksLikeLyrics } from "@/lib/guard";

const codes = (t: string) => guard(t, schema).issues.map((i) => i.code);

describe("guard", () => {
  it("passes every prompt example and the fallback", () => {
    for (const e of EXAMPLES) expect(guard(e.program, schema).issues, e.question).toEqual([]);
    expect(guard(fallbackProgram("xyz"), schema).ok).toBe(true);
    expect(guard(EXAMPLES[0].program, schema).title).toBe("I–V–vi–IV in G");
  });

  it("rejects unknown parts", () => {
    expect(codes(`root = Screen("x", [a])\na = GuitarHero("C")`)).toContain("unknown-component");
  });

  it("rejects unknown chords everywhere", () => {
    expect(codes(`root = Screen("x", [a])\na = ChordDiagram("H7", "guitar")`)).toContain("bad-chord");
    expect(codes(`root = Screen("x", [a])\na = ProgressionTimeline(["C", "Gzz"], 4)`)).toContain("bad-chord");
    expect(codes(`root = Screen("x", [a])\na = ChordDiagram("C", "guitar", 0, false, "Q")`)).toContain("bad-chord");
    expect(codes(`root = Screen("x", [a])\nv = Query("theory.voicings", {name: "Fzz"}, {list: []})\na = Text("hi")`)).toContain("bad-chord");
    expect(codes(`root = Screen("x", [a])\np = Query("theory.progression", {key: "C", roman: ["I", "IX"]}, {chords: []})\na = ProgressionTimeline(p.chords)`)).toContain("bad-roman");
  });

  it("rejects tempos outside 30-240 and broken patterns", () => {
    expect(codes(`root = Screen("x", [a])\n$bpm = 300\na = TempoSlider($bpm)`)).toContain("bad-tempo");
    expect(codes(`root = Screen("x", [a])\n$bpm = 80\na = TempoSlider($bpm, 10, 400)`)).toContain("bad-tempo");
    expect(codes(`root = Screen("x", [a])\n$pattern = "DDUUQ"\na = StrumGrid($pattern)`)).toContain("bad-pattern");
    expect(codes(`root = Screen("x", [a])\n$pattern = "D-DU-UDU"\na = StrumGrid($pattern)`)).toEqual([]);
  });

  it("rejects unknown tools and missing roots", () => {
    expect(codes(`root = Screen("x", [a])\nq = Query("web.search", {}, {})\na = Text("hi")`)).toContain("unknown-tool");
    expect(codes(`a = Text("hi")`)).toContain("no-root");
  });

  it("flags lyric-shaped text", () => {
    expect(looksLikeLyrics("I walked along the river\nAnd the night was cold and long\nSo I sang my little song")).toBe(true);
    expect(looksLikeLyrics("Am F C G\nAm F C G")).toBe(false);
    expect(looksLikeLyrics("Count four beats per bar and change on beat 1.")).toBe(false);
    expect(codes(`root = Screen("x", [a])\na = Text("Line one of a verse here\\nLine two of the verse here\\nLine three keeps going on")`)).toContain("lyrics");
  });
});

describe("follow-up edits", () => {
  const base = `root = Screen("C to G, clean", [why, shapes, drill, reps], "Move the shape as one hand: lift, hover, land.", ["Chord change", "60-second drill"])
why = Text("Ringed fingers keep their fret and slide one string over.", "lead")
shapes = Stack([ChordDiagram("C", "guitar", 0, false, "G", "From"), ChordDiagram("G", "guitar", 0, false, "C", "To")], "row")
$bpm = 60
$pattern = "D---D---"
drill = Card([ProgressionTimeline(["C", "G"], 4, "guitar", false, "Switch every bar"), Stack([StrumGrid($pattern), TempoSlider($bpm, 40, 120, 90, 5)], "row")], "The drill", "Two strums per bar. Turn on the ramp when it lands clean.")
$switches = 0
reps = Stack([Timer(60, "One minute", true), Counter("Clean switches", $switches, 30)], "row")`;

  it("a tempo edit replaces only the changed statements", () => {
    const patch = `$bpm = 80\ndrill = Card([ProgressionTimeline(["C", "G"], 4, "guitar", false, "Switch every bar"), Stack([StrumGrid($pattern), TempoSlider($bpm, 60, 140, 110, 5)], "row")], "The drill", "Faster now.")`;
    const merged = applyEdit(base, patch);
    expect(changedStatements(base, merged).sort()).toEqual(["$bpm", "drill"]);
    expect(merged).toContain("$bpm = 80");
    expect(merged).toContain('shapes = Stack([ChordDiagram("C", "guitar"');
    expect(guard(merged, schema).ok).toBe(true);
  });

  it("switching to ukulele redraws only the diagram and drill blocks", () => {
    const patch = `shapes = Stack([ChordDiagram("C", "ukulele", 0, false, "G", "From"), ChordDiagram("G", "ukulele", 0, false, "C", "To")], "row")\ndrill = Card([ProgressionTimeline(["C", "G"], 4, "ukulele", false, "Switch every bar"), Stack([StrumGrid($pattern), TempoSlider($bpm, 40, 120, 90, 5)], "row")], "The drill", "Two strums per bar. Turn on the ramp when it lands clean.")`;
    const merged = applyEdit(base, patch);
    expect(changedStatements(base, merged).sort()).toEqual(["drill", "shapes"]);
    expect(merged.match(/"ukulele"/g)).toHaveLength(3);
    expect(merged).toContain("reps = Stack([Timer(60");
  });

  it("adding a block appends it and keeps the rest", () => {
    const patch = `root = Screen("C to G, clean", [why, shapes, drill, reps, bridge], "Move the shape as one hand: lift, hover, land.", ["Chord change", "60-second drill"])\nbridge = Card([ProgressionTimeline(["Am", "F"], 4, "guitar", false, "Bridge")], "Add a bridge")`;
    const merged = applyEdit(base, patch);
    expect(changedStatements(base, merged).sort()).toEqual(["bridge", "root"]);
    expect(guard(merged, schema).ok).toBe(true);
  });
});

describe("guard pattern bindings", () => {
  it("rejects StrumGrid and PickPattern sharing one variable", () => {
    const t = `root = Screen("x", [a, b])\n$pattern = "D-DU-UDU"\na = StrumGrid($pattern)\nb = PickPattern($pattern)`;
    expect(guard(t, schema).issues.map((i) => i.code)).toContain("shared-pattern");
  });
});

describe("guard structure", () => {
  it("rejects parts stored in $variables and duplicate names", () => {
    const codes2 = (t: string) => guard(t, schema).issues.map((i) => i.code);
    expect(codes2(`root = Screen("x", [$t])\n$t = TempoSlider(80)`)).toContain("state-component");
    expect(codes2(`root = Screen("x", [a])\na = Text("one")\na = Text("two")`)).toContain("duplicate");
  });
});

describe("guard musical coherence", () => {
  const codes3 = (t: string) => guard(t, schema).issues.map((i) => i.code);
  it("rejects stray lines and meter mismatches", () => {
    expect(codes3(`root = Screen("x", [a])\na = Text("hi")\nTempoSlider($bpm, 50, 90)`)).toContain("stray-line");
    expect(codes3(`root = Screen("x", [a, b])\n$pattern = "D-DUDU"\na = StrumGrid($pattern)\nb = ProgressionTimeline(["C", "G"], 4)`)).toContain("meter");
    expect(codes3(`root = Screen("x", [a, b])\n$pattern = "D-DUDU"\na = StrumGrid($pattern)\nb = ProgressionTimeline(["C", "G"], 3)`)).toEqual([]);
  });
});

describe("state-only edits", () => {
  it("lights the parts bound to a changed state default", () => {
    const before = `root = Screen("T", [feel, other])\nfeel = Stack([TempoSlider($bpm), Metronome($click)], "row")\nother = Text("hi")\n$bpm = 72\n$click = true`;
    const after = before.replace("$bpm = 72", "$bpm = 90");
    expect(changedStatements(before, after).sort()).toEqual(["$bpm", "feel"]);
  });
});

describe("code-side repair", () => {
  it("adopts orphan parts into the root instead of spending a model call", () => {
    const text = `root = Screen("T", [a], "sub")\na = Text("hi")\nb = Tag("x")\nc = Text("there")`;
    const g = guard(text, schema as any);
    expect(g.ok).toBe(false);
    const fixed = adoptOrphans(text, g.issues)!;
    expect(fixed.split("\n")[0]).toBe(`root = Screen("T", [a, b, c], "sub")`);
    expect(guard(fixed, schema as any).ok).toBe(true);
    expect(adoptOrphans(`root = Screen("T", [a])\na = Fzz()`, guard(`root = Screen("T", [a])\na = Fzz()`, schema as any).issues)).toBeNull();
  });

  it("swaps a renamed root child for the block that was never placed", () => {
    const text = `root = Screen("T", [a, progression, b])\na = Text("x")\nb = Text("y")\nfeel = Text("z")`;
    const fixed = adoptOrphans(text, guard(text, schema as any).issues)!;
    expect(fixed.split("\n")[0]).toBe(`root = Screen("T", [a, b, feel])`);
    expect(guard(fixed, schema as any).ok).toBe(true);
    // an undefined name used inside another block is a real error, not a rename
    const bad = `root = Screen("T", [a])\na = Card([Text("x"), missing])\nfeel = Text("z")`;
    expect(adoptOrphans(bad, guard(bad, schema as any).issues)).toBeNull();
  });
});

describe("guard: tabs", () => {
  it("accepts a playable tab and rejects one that can't be played", () => {
    expect(codes(`root = Screen("x", [t])\nt = Tab("Riff", "6:0pm/8 6:0pm/8 6:3/4 6:5/4 6:0/4 | 6:0+5:2+4:2/1", 120)`)).toEqual([]);
    expect(codes(`root = Screen("x", [t])\nt = Tab("Riff", "7:0/4 6:0/2.", 120)`)).toContain("bad-tab");
    expect(codes(`root = Screen("x", [t])\nt = Tab("Riff", "6:0/2 6:0/2 6:0/2", 120)`)).toContain("bad-tab");
    expect(codes(`root = Screen("x", [t])\nt = Tab("Riff", "6:0/1", 400)`)).toContain("bad-tempo");
  });
});

describe("guard: pattern kinds", () => {
  it("rejects a strum string bound to a PickPattern", () => {
    expect(codes(`root = Screen("x", [p])\n$pattern = "D D D D D D D D"\np = PickPattern($pattern, "guitar")`)).toContain("bad-pattern");
    expect(codes(`root = Screen("x", [p])\n$pick = "B 3 2 1 A 3 2 1"\np = PickPattern($pick, "guitar")`)).not.toContain("bad-pattern");
  });
});

describe("guard: drills", () => {
  it("checks changes, speed and quiz ranges", () => {
    const one = (line: string) => codes(`root = Screen("x", [d])\n$bpm = 60\nd = ${line}`);
    expect(one(`ChangeChallenge(["C", "G"], 60)`)).toEqual([]);
    expect(one(`ChangeChallenge(["C", "C"], 60)`)).toContain("bad-drill");
    expect(one(`ChangeChallenge(["C", "Hm7"], 60)`)).toContain("bad-chord");
    expect(one(`ChangeChallenge(["C"], 60)`)).toContain("bad-drill");
    expect(one(`SpeedTrainer($bpm, 60, 100, 4)`)).toEqual([]);
    expect(one(`SpeedTrainer($bpm, 100, 60, 4)`)).toContain("bad-drill");
    expect(one(`SpeedTrainer($bpm, 60, 300, 4)`)).toContain("bad-tempo");
    expect(one(`FretQuiz([6, 5], 12, true)`)).toEqual([]);
    expect(one(`FretQuiz([7], 12, true)`)).toContain("bad-drill");
    expect(one(`Band("shuffle")`)).toEqual([]);
    expect(one(`TimingMeter(3)`)).toContain("bad-drill");
  });
});

describe("guard: filler", () => {
  it("rejects parts that repeat another part's job", () => {
    expect(codes(`root = Screen("x", [c, t])\nc = ChangeChallenge(["C", "G"], 60)\nt = Timer(60, "One minute")`)).toContain("filler");
    expect(codes(`root = Screen("x", [q, t])\nq = FretQuiz([6], 12, true)\nt = Timer(60, "Go", true)`)).toContain("filler");
    expect(codes(`root = Screen("x", [t])\nt = Timer(60, "Go", true)`)).toContain("filler");
    expect(codes(`root = Screen("x", [p, t])\np = ProgressionTimeline(["C", "G"])\nt = Timer(60, "Go", true)`)).not.toContain("filler");
    expect(codes(`root = Screen("x", [n])\nn = NextSteps(["Slower", "Same on ukulele"])`)).toEqual([]);
    expect(codes(`root = Screen("x", [n])\nn = NextSteps(["a", "b", "c", "d", "e"])`)).toContain("bad-next");
  });
});

describe("guard: duplicate charts", () => {
  it("flags chord charts the timeline already draws", () => {
    expect(codes(`root = Screen("x", [p, c])\np = ProgressionTimeline(["A7", "D7"], 4, "guitar", true)\nc = ChordDiagram("A7", "guitar")`)).toContain("filler");
    expect(codes(`root = Screen("x", [p, c])\np = ProgressionTimeline(["A7", "D7"], 4, "guitar", false)\nc = ChordDiagram("A7", "guitar")`)).not.toContain("filler");
  });
});

describe("applyEdit", () => {
  it("keeps a part a follow-up added but forgot to put on the screen", () => {
    const base = `root = Screen("x", [a, next])\na = Text("hi")\nnext = NextSteps(["Add a solo"])`;
    const out = applyEdit(base, `s = Query("theory.scale", {tonic: "A", type: "blues"}, {boxes: []})\nsolo = Card([Fretboard(s)], "Solo")`);
    expect(out).toMatch(/root = Screen\("x", \[a, next, solo\]\)/);
    expect(out).toContain("s = Query");
  });
});

describe("guard: second play button", () => {
  it("flags an audio.play button next to a timeline", () => {
    expect(codes(`root = Screen("x", [p, b])\np = ProgressionTimeline(["C", "G"])\nb = Button("Play", @Run(go))\ngo = Mutation("audio.play", {chords: ["C"]})`)).toContain("filler");
  });
});

describe("guard: inline play button", () => {
  it("flags an audio.play Mutation written inside a Button", () => {
    expect(codes(`root = Screen("x", [p, b])\np = ProgressionTimeline(["C", "G"])\nb = Button("Play", Action([@Run(Mutation("audio.play", {chords: ["C"]}))]))`)).toContain("filler");
  });
});

describe("guard: quiz cheat sheet", () => {
  it("flags a note map beside the fret quiz", () => {
    expect(codes(`root = Screen("x", [f, q])\nf = Fretboard(null, null, "guitar", "notes")\nq = FretQuiz([6, 5], 12, true, "guitar")`)).toContain("filler");
  });
});

describe("guard: minor numerals in a major key", () => {
  it("asks for the minor key", () => {
    expect(codes(`root = Screen("x", [p])\nprog = Query("theory.progression", {key: "D", roman: ["i", "VI", "III", "VII"]}, {chords: []})\np = ProgressionTimeline(prog.chords)`)).toContain("bad-key");
    expect(codes(`root = Screen("x", [p])\nprog = Query("theory.progression", {key: "Dm", roman: ["i", "VI", "III", "VII"]}, {chords: []})\np = ProgressionTimeline(prog.chords)`)).not.toContain("bad-key");
    expect(codes(`root = Screen("x", [p])\nprog = Query("theory.progression", {key: "G", roman: ["I", "ii", "iii", "IV"]}, {chords: []})\np = ProgressionTimeline(prog.chords)`)).not.toContain("bad-key");
  });
});

describe("guard: timeline title", () => {
  it("must name the chords the progression computes", () => {
    const prog = (key: string, title: string) => `root = Screen("x", [p])\nprog = Query("theory.progression", {key: "${key}", roman: ["vi", "III", "IV", "I"]}, {chords: []})\np = ProgressionTimeline(prog.chords, 4, "guitar", false, "${title}")`;
    expect(codes(prog("D", "Bm F#m G D"))).toContain("bad-title");
    expect(codes(prog("D", "Bm F# G D"))).not.toContain("bad-title");
    expect(codes(prog("D", "Sad loop"))).not.toContain("bad-title");
  });
});
