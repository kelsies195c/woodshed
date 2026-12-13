import { describe, expect, it } from "vitest";
import {
  bestVoicing,
  chordInfo,
  isValidChord,
  parseChordList,
  progression,
  scaleBoxes,
  sharedFingers,
  TUNINGS,
  voicings,
} from "@/lib/theory";

const fretStr = (f: number[]) => f.map((x) => (x < 0 ? "x" : x)).join("");

describe("chord spelling", () => {
  it("spells common chords", () => {
    expect(chordInfo("C")!.notes).toEqual(["C", "E", "G"]);
    expect(chordInfo("Am")!.notes).toEqual(["A", "C", "E"]);
    expect(chordInfo("E7")!.notes).toEqual(["E", "G#", "B", "D"]);
    expect(chordInfo("F#m7b5")!.notes).toEqual(["F#", "A", "C", "E"]);
    expect(chordInfo("D/F#")!.bass).toBe("F#");
  });
  it("normalises spellings and rejects junk", () => {
    expect(chordInfo("Amin")!.name).toBe("Am");
    expect(chordInfo("B♭")!.name).toBe("Bb");
    expect(chordInfo("Bø7")!.name).toBe("Bm7b5");
    expect(isValidChord("H7")).toBe(false);
    expect(isValidChord("Xyz")).toBe(false);
    expect(isValidChord("")).toBe(false);
  });
});

describe("voicings", () => {
  it("puts the familiar open shape first", () => {
    expect(fretStr(bestVoicing("C")!.frets)).toBe("x32010");
    expect(fretStr(bestVoicing("G")!.frets)).toBe("320003");
    expect(fretStr(bestVoicing("D")!.frets)).toBe("xx0232");
    expect(fretStr(bestVoicing("Am")!.frets)).toBe("x02210");
    expect(fretStr(bestVoicing("E")!.frets)).toBe("022100");
    expect(fretStr(bestVoicing("C", "ukulele")!.frets)).toBe("0003");
    expect(fretStr(bestVoicing("G", "ukulele")!.frets)).toBe("0232");
  });

  it("offers a full barre and an easier F", () => {
    const f = voicings("F").map((v) => fretStr(v.frets));
    expect(f).toContain("133211");
    expect(f).toContain("xx3211");
    const full = voicings("F").find((v) => fretStr(v.frets) === "133211")!;
    expect(full.barre).toEqual({ fret: 1, from: 0, to: 5 });
    expect(full.fingers).toEqual([1, 3, 4, 2, 1, 1]);
  });

  const names = ["C", "G", "D", "A", "E", "F", "Am", "Em", "Dm", "Bm", "A7", "E7", "B7", "Cmaj7", "Fmaj7", "Dsus4", "Cadd9", "Bb", "F#m", "C#m", "Ab", "Eb", "G7", "D/F#", "Gm7"];
  for (const instrument of ["guitar", "ukulele"] as const) {
    it(`every ${instrument} voicing is playable and spells the chord`, () => {
      for (const n of names) {
        const info = chordInfo(n)!;
        const vs = voicings(n, instrument);
        expect(vs.length, n).toBeGreaterThan(0);
        for (const v of vs) {
          const fretted = v.frets.filter((f) => f > 0);
          if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted), `${n} ${fretStr(v.frets)}`).toBeLessThanOrEqual(3);
          // At most four fingers, counting a barre as one.
          const fingers = new Set(v.fingers.filter((f) => f > 0));
          expect(fingers.size).toBeLessThanOrEqual(4);
          // Every sounding note belongs to the chord, root and third are present.
          const pcs = v.midi.map((m) => m % 12);
          for (const p of pcs) expect(info.chroma).toContain(p);
          for (const t of info.chroma.slice(0, 2)) expect(pcs, `${n} ${fretStr(v.frets)}`).toContain(t);
          // Midi agrees with the tuning.
          const tuning = TUNINGS[instrument];
          const fromFrets = v.frets.map((f, s) => (f >= 0 ? tuning[s] + f : -1)).filter((m) => m >= 0).sort((a, b) => a - b);
          expect(v.midi).toEqual(fromFrets);
          if (instrument === "guitar") expect(v.midi[0] % 12, n).toBe((chordInfo(info.bass)!.chroma[0]));
        }
      }
    });
  }

  it("piano voicings are inversions with a bass note", () => {
    const vs = voicings("C", "piano");
    expect(vs.map((v) => v.label)).toEqual(["Root position", "First inversion", "Second inversion"]);
    expect(vs[0].midi).toEqual([36, 48, 52, 55]);
  });

  it("finds shared fingers for the C to G switch drill", () => {
    const c = voicings("C")[0];
    const am = voicings("Am")[0];
    // C x32010 and Am x02210 share the index on the B string and the middle on the D string.
    expect(sharedFingers(c, am)).toEqual([2, 4]);
    // C to G: ring and middle keep their frets and slide up one string.
    const g = voicings("G")[0];
    expect(g.fingers).toEqual([3, 2, 0, 0, 0, 4]);
    expect(sharedFingers(c, g)).toEqual([1, 2]);
    expect(sharedFingers(g, c)).toEqual([0, 1]);
  });
});

describe("progressions", () => {
  it("12-bar blues in A from roman numerals", () => {
    const romans = ["I7", "IV7", "I7", "I7", "IV7", "IV7", "I7", "I7", "V7", "IV7", "I7", "V7"];
    expect(progression("A", romans).map((c) => c.name).join(" ")).toBe("A7 D7 A7 A7 D7 D7 A7 A7 E7 D7 A7 E7");
  });
  it("minor keys use natural-minor degrees", () => {
    expect(progression("Am", ["i", "VI", "III", "VII", "iv", "V7"]).map((c) => c.name)).toEqual(["Am", "F", "C", "G", "Dm", "E7"]);
  });
  it("pop progression and diminished", () => {
    expect(progression("D", ["I", "vi", "IV", "V", "viidim", "iiø7"]).map((c) => c.name)).toEqual(["D", "Bm", "G", "A", "C#dim", "Em7b5"]);
  });
  it("unknown numerals give an empty name the guard can reject", () => {
    expect(progression("C", ["IX"])[0].name).toBe("");
  });
  it("parses pasted chords", () => {
    expect(parseChordList("| Am | F | C G |")).toEqual(["Am", "F", "C", "G"]);
    expect(parseChordList("Am la la F")).toEqual(["Am", "F"]);
  });
});

describe("scale boxes", () => {
  it("A minor pentatonic box 1 is the classic fifth-fret shape", () => {
    const [box1] = scaleBoxes("A", "minor pentatonic");
    expect(box1.map((n) => `${n.string}:${n.fret}`).join(" ")).toBe("0:5 0:8 1:5 1:7 2:5 2:7 3:5 3:7 4:5 4:8 5:5 5:8");
    expect(box1[0].degree).toBe(0);
  });
  it("gives five boxes that stay on the first 17 frets", () => {
    const boxes = scaleBoxes("A", "minor pentatonic");
    expect(boxes).toHaveLength(5);
    for (const b of boxes) {
      const frets = b.map((n) => n.fret);
      expect(Math.max(...frets)).toBeLessThanOrEqual(17);
      expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(4);
    }
  });
  it("seven-note scales use three notes per string", () => {
    const [box] = scaleBoxes("G", "major");
    expect(box).toHaveLength(18);
  });
});

describe("ukulele fingering", () => {
  it("fingers G as 1-3-2 without a barre and labels it honestly", () => {
    const g = voicings("G", "ukulele")[0];
    expect(g.frets.join("")).toBe("0232");
    expect(g.barre).toBeUndefined();
    expect(g.fingers).toEqual([0, 1, 3, 2]);
    expect(g.label).not.toMatch(/barre/i);
  });
});
