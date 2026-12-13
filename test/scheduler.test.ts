import { describe, expect, it } from "vitest";
import { parsePick, parseStrum, StepScheduler, type Slot, type TransportSpec } from "@/lib/audio/scheduler";

const blues: TransportSpec = {
  chords: ["A7", "D7", "A7", "A7"].map((name) => ({ name, beats: 4 })),
  mode: "strum",
  tokens: "D-DUD-DU".split(""),
  bpm: 240,
  beatsPerBar: 4,
  swing: 0,
  loop: true,
  countInBars: 1,
};

/** Drive the scheduler with a jittery, sometimes stalling timer, like a busy main thread. */
function run(spec: TransportSpec, seconds: number, onTick?: (s: StepScheduler, now: number) => void) {
  const s = new StepScheduler(spec);
  const slots: Slot[] = [];
  s.onSlot = (x) => slots.push(x);
  s.start(0.05);
  let now = 0;
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  while (now < seconds) {
    onTick?.(s, now);
    s.tick(now);
    now += 0.025 + rand() * 0.02 + (rand() < 0.05 ? 0.06 : 0); // 25-45 ms, 5% stalls of +60 ms
  }
  return { s, slots };
}

describe("lookahead scheduler", () => {
  it("metronome beats are sample-exact at 240 bpm despite timer jitter", () => {
    const { slots } = run(blues, 20);
    const beats = slots.filter((x) => x.beatStart);
    expect(beats.length).toBeGreaterThan(70);
    beats.forEach((b, i) => {
      // Every beat sits exactly on the grid: start + i * 0.25 s.
      expect(Math.abs(b.time - (0.05 + i * 0.25))).toBeLessThan(1e-9);
      // Within one sample at 48 kHz.
      expect(Math.abs(Math.round(b.time * 48000) - Math.round((0.05 + i * 0.25) * 48000))).toBe(0);
    });
    // No step is skipped or doubled.
    slots.forEach((x, i) => expect(x.seq).toBe(i));
  });

  it("never schedules in the past by more than the stall, and always ahead by the lookahead", () => {
    const s = new StepScheduler(blues);
    s.start(0);
    let latest = 0;
    s.onSlot = (x) => (latest = Math.max(latest, x.time));
    for (let now = 0; now < 5; now += 0.025) {
      s.tick(now);
      expect(latest).toBeGreaterThanOrEqual(now - 1e-9);
      expect(latest).toBeLessThan(now + s.lookahead + 0.0626);
    }
  });

  it("counts in one bar, then the accent lands on chord 1", () => {
    const { slots } = run(blues, 4);
    const count = slots.filter((x) => x.countIn);
    expect(count).toHaveLength(8);
    expect(count.filter((x) => x.beatStart)).toHaveLength(4);
    const first = slots.find((x) => !x.countIn)!;
    expect(first.chordName).toBe("A7");
    expect(first.accent).toBe(true);
    expect(first.time).toBeCloseTo(0.05 + 4 * 0.25, 9);
  });

  it("walks the chords and loops", () => {
    const { slots } = run({ ...blues, countInBars: 0, bpm: 120 }, 17);
    const firsts = slots.filter((x) => x.slotInBar === 0).map((x) => x.chordName);
    expect(firsts.slice(0, 6)).toEqual(["A7", "D7", "A7", "A7", "A7", "D7"]);
    expect(slots.some((x) => x.loopIdx === 1)).toBe(true);
  });

  it("tempo changes live, without a gap or a jump back", () => {
    let changed = false;
    const { slots } = run({ ...blues, countInBars: 0, bpm: 70 }, 12, (s, now) => {
      if (!changed && now > 4) {
        s.setBpm(100);
        changed = true;
      }
    });
    for (let i = 1; i < slots.length; i++) expect(slots[i].time).toBeGreaterThan(slots[i - 1].time);
    const beats = slots.filter((x) => x.beatStart);
    const gaps = beats.slice(1).map((b, i) => +(b.time - beats[i].time).toFixed(6));
    expect(gaps[0]).toBeCloseTo(60 / 70, 6);
    expect(gaps[gaps.length - 1]).toBeCloseTo(60 / 100, 6);
    expect(slots[slots.length - 1].bpm).toBe(100);
  });

  it("shuffle swing makes long-short eighth pairs that still fill the beat", () => {
    const { slots } = run({ ...blues, countInBars: 0, bpm: 60, swing: 1 }, 4);
    expect(slots[0].dur).toBeCloseTo(2 / 3, 9);
    expect(slots[1].dur).toBeCloseTo(1 / 3, 9);
    expect(slots[2].time).toBeCloseTo(slots[0].time + 1, 9);
  });

  it("tempo ramp raises bpm after each loop up to the max", () => {
    const bpms: number[] = [];
    const s = new StepScheduler({ ...blues, chords: [{ name: "C", beats: 4 }, { name: "G", beats: 4 }], countInBars: 0, bpm: 60, ramp: { step: 5, max: 70, every: 1 } });
    s.onBpm = (b) => bpms.push(b);
    s.start(0);
    for (let t = 0; t < 40; t += 0.03) s.tick(t);
    expect(bpms).toEqual([65, 70]);
  });

  it("loop range restricts the loop to chosen chords", () => {
    const { slots } = run({ ...blues, chords: ["C", "G", "Am", "F"].map((name) => ({ name, beats: 4 })), countInBars: 0, bpm: 240, loopRange: [2, 3] }, 8);
    const names = new Set(slots.map((x) => x.chordName));
    expect([...names].sort()).toEqual(["Am", "F"]);
  });

  it("stops at the end when not looping", () => {
    let ended = -1;
    const s = new StepScheduler({ ...blues, loop: false, countInBars: 0 });
    s.onEnd = (t) => (ended = t);
    s.start(0);
    for (let t = 0; t < 10; t += 0.03) s.tick(t);
    expect(s.running).toBe(false);
    expect(ended).toBeCloseTo(4, 6); // 4 bars of 1 s at 240 bpm
  });

  it("positionAt follows the audio clock, not the scheduling time", () => {
    const s = new StepScheduler({ ...blues, countInBars: 0, bpm: 120 });
    s.start(0);
    s.tick(0); // schedules up to 0.12 s ahead
    expect(s.positionAt(0.01)!.slotInBar).toBe(0);
    expect(s.positionAt(-0.01)).toBeNull();
    s.tick(1.0);
    expect(s.positionAt(0.76)!.slotInBar).toBe(3); // eighths of 0.25 s
  });

  it("scale mode plays the note list in order", () => {
    const { slots } = run({ ...blues, mode: "scale", tokens: ["57", "60", "62"], countInBars: 0, bpm: 120 }, 2);
    expect(slots.slice(0, 5).map((x) => x.token)).toEqual(["57", "60", "62", "57", "60"]);
  });
});

describe("pattern parsing", () => {
  it("accepts strum and pick patterns, rejects junk", () => {
    expect(parseStrum("D-DU -UDU")).toHaveLength(8);
    expect(parseStrum("DUDUX")).toBeNull();
    expect(parseStrum("D-D-D-D")!.join("")).toBe("D-D-D-D-");
    expect(parseStrum("D-DU")!.join("")).toBe("D-DU");
    expect(parseStrum("DDDDDDDDDD")).toBeNull();
    expect(parseStrum("")).toBeNull();
    expect(parsePick("B 3 2 1 2 3 A 3")).toHaveLength(8);
    expect(parsePick("B+1 - 2 3")).toHaveLength(4);
    expect(parsePick("B 7 2 1")).toBeNull();
  });
});

describe("tab mode", () => {
  it("steps in 16ths through every bar's tokens, and a loop range is a bar range", () => {
    const tokens = Array.from({ length: 32 }, (_, i) => (i % 4 === 0 ? `6:${40 + i}` : ""));
    const s = new StepScheduler({ chords: [{ name: "", beats: 4 }, { name: "", beats: 4 }], mode: "tab", tokens, bpm: 120, beatsPerBar: 4, swing: 0, loop: true, countInBars: 0 });
    const got: { t: string; bar: number; dur: number }[] = [];
    s.onSlot = (x) => got.push({ t: x.token, bar: x.chordIdx, dur: x.dur });
    s.start(0);
    s.tick(4.5); // 2 bars at 120 bpm = 4 s, plus a little of the next loop
    expect(got[0]).toEqual({ t: "6:40", bar: 0, dur: 0.125 });
    expect(got[16]).toEqual({ t: "6:56", bar: 1, dur: 0.125 });
    expect(got[32].t).toBe("6:40"); // looped back to bar 1
    const l = new StepScheduler({ chords: [{ name: "", beats: 4 }, { name: "", beats: 4 }], mode: "tab", tokens, bpm: 120, beatsPerBar: 4, swing: 0, loop: true, countInBars: 0, loopRange: [1, 1] });
    const bars: number[] = [];
    l.onSlot = (x) => bars.push(x.chordIdx);
    l.start(0);
    l.tick(4.5);
    expect(new Set(bars)).toEqual(new Set([1]));
  });
});
