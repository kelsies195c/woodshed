import { describe, expect, it } from "vitest";
import { bandHits, ChordSteps, findOnset, gradeOnset, HOLD, nextTempo, perMinute, quizHit, quizItem } from "@/lib/drills";

describe("chord steps", () => {
  it("counts a change only after the target rings for a moment", () => {
    const s = new ChordSteps(["G", "C"], 0);
    expect(s.feed(true, 0.1)).toBe(false);
    expect(s.feed(false, 0.2)).toBe(false); // a passing frame is not a change
    for (let i = 0; i < HOLD - 1; i++) expect(s.feed(true, 0.3 + i * 0.1)).toBe(false);
    expect(s.feed(true, 1)).toBe(true);
    expect(s.target).toBe("C");
    expect(s.next).toBe("G");
    expect(s.count).toBe(1);
    expect(s.times).toEqual([1]);
    expect(perMinute(9, 30)).toBe(18);
  });
});

describe("speed trainer", () => {
  it("climbs after a clean loop, eases off after a rough one, stays in range", () => {
    expect(nextTempo(60, 60, 100, 4, { clean: 4, total: 4 })).toBe(64);
    expect(nextTempo(64, 60, 100, 4, { clean: 3, total: 4 })).toBe(64); // 75%: hold
    expect(nextTempo(64, 60, 100, 4, { clean: 1, total: 4 })).toBe(60);
    expect(nextTempo(60, 60, 100, 4, { clean: 0, total: 4 })).toBe(60);
    expect(nextTempo(98, 60, 100, 4, { clean: 4, total: 4 })).toBe(100);
    expect(nextTempo(70, 60, 100, 5, null)).toBe(75); // no mic: a plain ramp
  });
});

describe("fretboard quiz", () => {
  it("asks for reachable notes and wants the exact octave", () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 50; i++) {
      const q = quizItem("guitar", [6, 5], 12, true, rand);
      expect([0, 1]).toContain(q.string);
      expect(q.note).toMatch(/^[A-G]$/);
      expect(q.frets.every((f) => f >= 0 && f <= 12)).toBe(true);
    }
    const c = { string: 1, note: "C", frets: [3], midis: [48] }; // C3 on the A string
    expect(quizHit(c, 130.81)).toBe(true);
    expect(quizHit(c, 261.63)).toBe(false); // C4 is another fret
  });
});

describe("timing", () => {
  it("grades a strum against the nearest beat after the mic latency", () => {
    const beats = [1, 1.5, 2];
    expect(gradeOnset(1.52 + 0.05, beats, 0.05, 0.2)).toEqual({ ms: 20, label: "on" });
    expect(gradeOnset(1.43, beats, 0, 0.2)).toEqual({ ms: -70, label: "early" });
    expect(gradeOnset(1.56, beats, 0, 0.2)?.label).toBe("late");
    expect(gradeOnset(5, beats, 0, 0.2)).toBeNull();
  });
  it("finds a strum over the last one still ringing", () => {
    const sr = 22050;
    const f = new Float32Array(sr / 2);
    for (let i = 0; i < f.length; i++) f[i] = (i < 6000 ? 0.03 : 0.1) * Math.sin(i / 3);
    const at = findOnset(f, 0, sr);
    expect(at).toBeGreaterThanOrEqual(6000);
    expect(at).toBeLessThan(6000 + 120);
    // a steady ring is not a strum
    expect(findOnset(f.slice(0, 5900), 0, sr)).toBe(-1);
  });
});

describe("band", () => {
  it("puts the kick on one and the backbeat on two and four", () => {
    const hits = Array.from({ length: 8 }, (_, i) => bandHits("rock", i, 8, 4));
    expect(hits[0]).toMatchObject({ kick: true, snare: false, bass: 0 });
    expect(hits[2]?.snare).toBe(true);
    expect(hits[6]?.snare).toBe(true);
    // a 16-step grid only sounds on the eighths
    expect(bandHits("rock", 1, 16, 4)).toBeNull();
    expect(bandHits("rock", 4, 16, 4)?.snare).toBe(true);
    // the shuffle walks up the boogie line
    expect(Array.from({ length: 8 }, (_, i) => bandHits("shuffle", i, 8, 4)?.bass)).toEqual([0, 4, 7, 9, 10, 9, 7, 4]);
  });
});
