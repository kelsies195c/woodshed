import { describe, expect, it } from "vitest";
import { PlayAlongGrader } from "@/lib/playalong";

// readings every 10% of a chord
const pass = (g: PlayAlongGrader, loop: number, idx: number, heard: (p: number) => boolean) => {
  const out = [];
  for (let p = 0; p < 1; p += 0.1) out.push(g.feed(loop, idx, p, heard(p)));
  return out.filter(Boolean);
};

describe("play-along grading", () => {
  it("grades a chord when the next one starts, ignoring the change-over at its start", () => {
    const g = new PlayAlongGrader();
    pass(g, 0, 0, () => true);
    // heard only during the grace window: that's the previous chord ringing, not this one
    const [first] = pass(g, 0, 1, (p) => p < 0.3);
    expect(first).toEqual({ key: "0:0", grade: "clean" });
    const [second] = pass(g, 0, 2, (p) => p > 0.5);
    expect(second).toEqual({ key: "0:1", grade: "missed" });
    expect(g.close()).toEqual({ key: "0:2", grade: "clean" });
    expect(g.score(0)).toEqual({ clean: 2, total: 3 });
  });

  it("keeps loops apart and skips a chord with too few readings", () => {
    const g = new PlayAlongGrader();
    pass(g, 0, 0, () => false);
    pass(g, 1, 0, () => true);
    g.feed(1, 1, 0.9, true); // a single reading: not enough to grade
    expect(g.close()).toBeNull();
    expect(g.score(0)).toEqual({ clean: 0, total: 1 });
    expect(g.score(1)).toEqual({ clean: 1, total: 1 });
  });
});
