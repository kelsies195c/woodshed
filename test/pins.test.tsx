import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Renderer } from "@openuidev/react-lang";
import { library } from "@/lib/library";
import { guard } from "@/lib/guard";
import schema from "@/prompt/schema.json";
import { changeRecords, listPins, memoryKV, readLast, saveLast, savePin, summarize, logSession, touchPin, updatePinState } from "@/lib/practice";
import { REPLAYS, replayText } from "@/lib/replays";
import { createTools } from "@/lib/tools";

afterEach(() => vi.restoreAllMocks());

describe("pins", () => {
  it("round-trips a screen and its state, and reopens it with zero model calls", () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("no network in tests")));
    vi.stubGlobal("fetch", fetchSpy);
    const kv = memoryKV();
    const blues = REPLAYS.find((r) => r.id === "blues")!;
    const program = replayText(blues);
    savePin(kv, { title: "12-Bar Blues in A", program, state: { $bpm: 96, $pattern: "D-DUDUDU" } });
    const [pin] = listPins(kv);
    expect(pin.program).toBe(program);
    expect(pin.state).toEqual({ $bpm: 96, $pattern: "D-DUDUDU" });
    expect(guard(pin.program, schema as any).ok).toBe(true);

    const tools = createTools({ kv, snapshot: () => ({ program: "", state: {}, title: "" }), practicedMinutes: () => 0, onPinned: () => {}, onLogged: () => {} });
    const html = renderToString(
      createElement(Renderer as any, { response: pin.program, library, toolProvider: tools, initialState: pin.state, isStreaming: false }),
    );
    expect(html).toContain("12-Bar Blues in A");
    expect(html).toContain("10 bpm slower"); // its NextSteps
    // (The pinned $bpm reaching the slider is checked in the browser run, e2e/run.cjs.)
    expect(fetchSpy).not.toHaveBeenCalled();

    updatePinState(kv, pin.id, { $bpm: 100 });
    touchPin(kv, pin.id);
    expect(listPins(kv)[0].state.$bpm).toBe(100);
  });

  it("pinning the same title replaces the old pin", () => {
    const kv = memoryKV();
    savePin(kv, { title: "Drill", program: "a" });
    savePin(kv, { title: "Drill", program: "b" });
    expect(listPins(kv).map((p) => p.program)).toEqual(["b"]);
  });
});

describe("practice log", () => {
  it("keeps a streak, today's minutes and the best tempo", () => {
    const kv = memoryKV();
    const day = 24 * 3600e3;
    const now = new Date(2026, 11, 13, 18).getTime();
    logSession(kv, { minutes: 10, bpm: 80, title: "Blues" }, now - 2 * day);
    logSession(kv, { minutes: 5, bpm: 92, title: "Blues" }, now - day);
    logSession(kv, { minutes: 12, bpm: 88, title: "Switch" }, now);
    const s = summarize(kv, now);
    expect(s.streakDays).toBe(3);
    expect(s.minutesToday).toBe(12);
    expect(s.bestBpm).toBe(92);
    expect(s.week.reduce((a, d) => a + d.minutes, 0)).toBe(27);
  });
});

describe("streak", () => {
  it("counts a day with a short logged session", () => {
    const kv = memoryKV();
    const now = new Date(2026, 11, 13, 18).getTime();
    logSession(kv, { minutes: 0, bpm: 60, title: "Drill" }, now);
    expect(summarize(kv, now).streakDays).toBe(1);
  });
});

describe("pick up where you left off", () => {
  it("remembers the last screen with its state, and reads change records", () => {
    const kv = memoryKV();
    expect(readLast(kv)).toBeNull();
    saveLast(kv, { title: "C to G", program: "root = Screen(\"C to G\", [])", state: { $bpm: 64 } }, 5);
    expect(readLast(kv)).toEqual({ title: "C to G", program: "root = Screen(\"C to G\", [])", state: { $bpm: 64 }, at: 5 });
    const store: Record<string, string> = { "woodshed.best.changes.C-G.60": "23", "woodshed.best.changes.Am-E.30": "15", "woodshed.x": "1" };
    const keys = Object.keys(store);
    const recs = changeRecords({ getItem: (k: string) => store[k] ?? null, setItem: () => {}, length: keys.length, key: (i: number) => keys[i] } as any);
    expect(recs).toEqual([{ chords: ["Am", "E"], seconds: 30, count: 15 }, { chords: ["C", "G"], seconds: 60, count: 23 }]);
  });
});
