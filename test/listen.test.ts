import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chroma, detectPitch, matchChord, rms } from "@/lib/listen";

// Fixtures are rendered from the instrument samples by e2e/make-fixtures.cjs (offline, no speakers).
function wav(name: string) {
  const b = readFileSync(join(import.meta.dirname, "fixtures", name + ".wav"));
  const ch = b.readUInt16LE(22);
  const sr = b.readUInt32LE(24);
  const n = (b.length - 44) / 2 / ch;
  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) data[i] = b.readInt16LE(44 + i * 2 * ch) / 0x8000;
  return { sr, data };
}
const frame = (d: Float32Array, sr: number, at: number, len: number) => d.slice(Math.round(at * sr), Math.round(at * sr) + len);

function chordAt(name: string, at = 0.35) {
  const { sr, data } = wav(name);
  const f = frame(data, sr, at, 8192);
  return { c: chroma(f, sr), level: rms(f) };
}

describe("tuner pitch on sampled strings", () => {
  for (const [file, note, octave] of [
    ["note-E2", "E", 2],
    ["note-A2", "A", 2],
    ["note-G3", "G", 3],
    ["note-E4", "E", 4],
  ] as const) {
    it(`hears ${note}${octave} within 10 cents`, () => {
      const { sr, data } = wav(file);
      const r = detectPitch(frame(data, sr, 0.3, 4096), sr);
      expect(r.note).toBe(note);
      expect(r.octave).toBe(octave);
      expect(Math.abs(r.cents)).toBeLessThanOrEqual(10);
      expect(r.string).toBe(`${note}${octave}`);
    });
  }

  it("reads cents sharp on a detuned sine and says nothing on silence", () => {
    const sr = 22050;
    const hz = 110 * 2 ** (20 / 1200); // A2 + 20 cents
    const f = new Float32Array(4096).map((_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / sr));
    const r = detectPitch(f, sr);
    expect(r.note).toBe("A");
    expect(r.cents).toBeGreaterThanOrEqual(17);
    expect(r.cents).toBeLessThanOrEqual(23);
    expect(detectPitch(new Float32Array(4096), sr).note).toBe("");
  });
});

describe("chord check on strummed samples", () => {
  for (const chord of ["G", "C", "D", "Em", "Am"]) {
    it(`matches ${chord} when ${chord} is strummed`, () => {
      const { c, level } = chordAt(`chord-${chord}`);
      const r = matchChord(c, chord, level);
      expect(r.heard).toBe(chord);
      expect(r.match).toBe(true);
    });
  }

  it("does not light G for a strummed C, D or Em", () => {
    for (const other of ["C", "D", "Em"]) {
      const { c, level } = chordAt(`chord-${other}`);
      expect(matchChord(c, "G", level).match).toBe(false);
    }
  });

  it("matches a ukulele F", () => {
    const { c, level } = chordAt("chord-F-uke");
    expect(matchChord(c, "F", level).match).toBe(true);
  });

  it("stays dark on silence", () => {
    const f = new Float32Array(8192);
    expect(matchChord(chroma(f, 22050), "G", rms(f)).match).toBe(false);
  });

  it("keeps matching while the fake-mic loop rings", () => {
    const { sr, data } = wav("mic-G-loop");
    let hits = 0;
    for (let t = 0.2; t < 5.5; t += 0.25) {
      const f = frame(data, sr, t, 8192);
      if (matchChord(chroma(f, sr), "G", rms(f)).match) hits++;
    }
    expect(hits).toBeGreaterThanOrEqual(18); // of 22 frames
  });
});
