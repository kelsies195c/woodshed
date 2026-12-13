import { describe, expect, it } from "vitest";
import { decodeShare, encodeShare } from "@/lib/share";
import { REPLAYS } from "@/lib/replays";

describe("share links", () => {
  it("round-trips a real screen with its state, small enough for a URL", async () => {
    const r = REPLAYS[0];
    const program = r.chunks.map((c) => c.d).join("");
    const code = await encodeShare({ title: "12-Bar Blues", program, state: { $bpm: 96, $pattern: "D-DU-UDU" } });
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(program.length);
    const back = await decodeShare(code);
    expect(back).toEqual({ v: 1, title: "12-Bar Blues", program, state: { $bpm: 96, $pattern: "D-DU-UDU" } });
  });

  it("rejects junk and strips state that isn't plain data", async () => {
    expect(await decodeShare("")).toBeNull();
    expect(await decodeShare("not base64 !!")).toBeNull();
    expect(await decodeShare("AAAA")).toBeNull();
    const code = await encodeShare({ title: "x", program: "root = Screen(\"x\", [])", state: { $bpm: 80, $evil: { toString: "x" }, "bad key": 1 } as any });
    expect((await decodeShare(code))!.state).toEqual({ $bpm: 80 });
  });
});
