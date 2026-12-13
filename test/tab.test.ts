import { describe, expect, it } from "vitest";
import { parseTab, parseToken, tabMidi, tabTokens } from "@/lib/tab";

describe("tab", () => {
  it("parses notes, chords, rests, dotted values and techniques", () => {
    const t = parseTab("6:0pm/16 6:0pm/16 6:3/8 -/8 6:0+5:2+4:2/4 3:7~/4. | 1:12/1");
    expect(t.errors).toEqual([]);
    const [b1, b2] = t.bars;
    expect(b1.events.map((e) => [e.at, e.len])).toEqual([[0, 1], [1, 1], [2, 2], [4, 2], [6, 4], [10, 6]]);
    expect(b1.events[0].notes[0]).toEqual({ string: 6, fret: 0, pm: true, ring: false });
    expect(b1.events[4].notes.map((n) => n.string)).toEqual([6, 5, 4]);
    expect(b1.events[5].notes[0].ring).toBe(true);
    expect(b2.events).toEqual([{ at: 0, len: 16, notes: [{ string: 1, fret: 12, pm: false, ring: false }] }]);
  });

  it("pads a short bar with a rest and rejects what can't be played", () => {
    expect(parseTab("6:0/4 6:0/4 6:0/4").padded).toEqual([0]);
    // a figure that divides the bar repeats instead: one gallop beat fills a 4/4 bar
    const g = parseTab("6:0pm/8 6:0pm/16 6:0pm/16");
    expect(g.padded).toEqual([]);
    expect(g.bars[0].events.map((e) => e.at)).toEqual([0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15]);
    expect(parseTab("6:0/2 6:0/2 6:0/4").errors[0]).toMatch(/5 beats/);
    expect(parseTab("7:0/4").errors[0]).toMatch(/string 7/);
    expect(parseTab("5:0/4", "ukulele").errors[0]).toMatch(/string 5/);
    expect(parseTab("1:30/4").errors[0]).toMatch(/24th/);
    expect(parseTab("1:3+1:5/4").errors[0]).toMatch(/twice/);
    expect(parseTab("E-A-D/4").errors[0]).toMatch(/string:fret/);
    expect(parseTab("").errors[0]).toMatch(/empty/);
  });

  it("maps strings to pitches and lays steps on a 16th grid", () => {
    expect(tabMidi("guitar", 6, 0)).toBe(40); // low E
    expect(tabMidi("guitar", 1, 5)).toBe(69); // A4
    expect(tabMidi("ukulele", 4, 0)).toBe(67); // re-entrant G
    const t = parseTab("6:0pm/8 -/8 6:x/4 5:2+4:2/2 | 1:0~/1");
    const tok = tabTokens(t);
    expect(tok.length).toBe(32);
    expect(tok[0]).toBe("6:40;2;p");
    expect(tok[2]).toBe("");
    expect(tok[4]).toBe("6:40;4;x");
    expect(parseToken(tok[8])).toEqual({ notes: [{ string: 5, midi: 47 }, { string: 4, midi: 52 }], len: 8, pm: false, ring: false, dead: false });
    expect(tok[16]).toBe("1:64;16;r");
  });
});
