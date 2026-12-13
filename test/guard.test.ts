import { describe, expect, it } from "vitest";
import schema from "@/prompt/schema.json";
import { EXAMPLES } from "@/lib/examples";
import { applyEdit, changedStatements, fallbackProgram, guard, looksLikeLyrics } from "@/lib/guard";

const codes = (t: string) => guard(t, schema).issues.map((i) => i.code);

describe("guard", () => {
  it("passes every prompt example and the fallback", () => {
    for (const e of EXAMPLES) expect(guard(e.program, schema).issues, e.question).toEqual([]);
    expect(guard(fallbackProgram("xyz"), schema).ok).toBe(true);
    expect(guard(EXAMPLES[0].program, schema).title).toBe("12-bar blues in A");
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
  const base = EXAMPLES[1].program; // C to G drill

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
