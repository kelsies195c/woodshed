// Practice drills that listen: pure logic, so it is tested with plain readings.
// The parts (components/parts/drills.tsx) feed it mic readings and the audio clock.
import { TUNINGS } from "./theory";

// ---------------------------------------------------------------------------
// Chord steps: the target only counts once the mic hears it for a moment, not on a passing frame.

/** Readings in a row that must hear the target (reads come every ~80 ms, so ~0.2 s of ringing). */
export const HOLD = 3;

export class ChordSteps {
  idx = 0;
  count = 0;
  private run = 0;
  private since: number;
  times: number[] = [];
  constructor(
    public targets: string[],
    now = 0,
  ) {
    this.since = now;
  }
  get target() {
    return this.targets[this.idx % this.targets.length];
  }
  get next() {
    return this.targets[(this.idx + 1) % this.targets.length];
  }
  /** Feed one reading; true when the target was just played clean (and the next one is up). */
  feed(match: boolean, now: number): boolean {
    this.run = match ? this.run + 1 : 0;
    if (this.run < HOLD) return false;
    this.run = 0;
    this.times.push(now - this.since);
    this.since = now;
    this.count++;
    this.idx++;
    return true;
  }
}

/** One-minute changes, scaled to any length: clean changes per minute. */
export const perMinute = (count: number, seconds: number) => (seconds > 0 ? Math.round((count * 60) / seconds) : 0);

// ---------------------------------------------------------------------------
// Speed trainer: up a step after a clean loop, down a step after a rough one, never past the ends.

export const CLIMB = 0.8; // share of clean chords that earns the next step
export const DROP = 0.5; // below this the tempo eases off a step

export function nextTempo(bpm: number, from: number, to: number, step: number, score: { clean: number; total: number } | null): number {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const s = Math.max(1, Math.round(step));
  let b = bpm;
  // without the mic every finished loop counts as clean (a plain ramp)
  const ratio = score ? (score.total ? score.clean / score.total : 0) : 1;
  if (ratio >= CLIMB) b += s;
  else if (ratio < DROP) b -= s;
  return Math.max(lo, Math.min(hi, b));
}

// ---------------------------------------------------------------------------
// Fretboard quiz: "find C on the A string", answered by the mic.

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NATURAL = [0, 2, 4, 5, 7, 9, 11];

export interface QuizItem {
  string: number; // 0 = lowest string, as in TUNINGS
  note: string;
  frets: number[]; // where it sits on that string within the range
  midis: number[];
}

/** strings are counted like a guitarist: 6 = low E ... 1 = high e (ukulele 4..1). */
export function quizItem(instrument: "guitar" | "ukulele", strings: number[], maxFret: number, naturals: boolean, rand: () => number, avoid?: QuizItem | null): QuizItem {
  const tuning = TUNINGS[instrument];
  const n = tuning.length;
  const pool = strings.map((s) => n - s).filter((i) => i >= 0 && i < n);
  const idxs = pool.length ? pool : [0];
  const top = Math.max(1, Math.min(15, Math.round(maxFret)));
  for (let tries = 0; ; tries++) {
    const si = idxs[Math.floor(rand() * idxs.length)];
    const pcs = (naturals ? NATURAL : NAMES.map((_, i) => i)).filter((pc) => {
      // reachable on this string between fret 0 and the top fret
      for (let f = 0; f <= top; f++) if ((tuning[si] + f) % 12 === pc) return true;
      return false;
    });
    const pc = pcs[Math.floor(rand() * pcs.length)];
    const frets: number[] = [];
    for (let f = 0; f <= top; f++) if ((tuning[si] + f) % 12 === pc) frets.push(f);
    const item = { string: si, note: NAMES[pc], frets, midis: frets.map((f) => tuning[si] + f) };
    if (!avoid || tries > 8 || item.note !== avoid.note || item.string !== avoid.string) return item;
  }
}

export const hzToMidi = (hz: number) => (hz > 0 ? Math.round(69 + 12 * Math.log2(hz / 440)) : -1);

/** The exact pitch, not just the note name: an A on the wrong octave is the wrong fret. */
export function quizHit(item: QuizItem, hz: number): boolean {
  return item.midis.includes(hzToMidi(hz));
}

// ---------------------------------------------------------------------------
// Timing: where a strum landed against the nearest beat.

export interface TimingHit {
  ms: number; // + late, - early
  label: "on" | "early" | "late";
}
export const ON_TIME_MS = 35;

/** onset and beats in seconds on the audio clock; latency = how late the mic hears what the speakers play. */
export function gradeOnset(onset: number, beats: number[], latency: number, window: number): TimingHit | null {
  const t = onset - latency;
  let best = Infinity;
  for (const b of beats) if (Math.abs(t - b) < Math.abs(best)) best = t - b;
  if (!isFinite(best) || Math.abs(best) > window) return null;
  const ms = Math.round(best * 1000);
  return { ms, label: Math.abs(ms) <= ON_TIME_MS ? "on" : ms < 0 ? "early" : "late" };
}

/**
 * Where a strum starts in the newest part of a mic frame, or -1: a 5 ms block that is several times louder
 * than the frame 10-40 ms before it. Relative, because the last strum is usually still ringing.
 */
export function findOnset(frame: Float32Array, from: number, sampleRate: number, minLevel = 0.02, rise = 2.5): number {
  const B = Math.max(16, Math.round(sampleRate * 0.005));
  const env: number[] = [];
  for (let i = 0; i + B <= frame.length; i += B) {
    let m = 0;
    for (let k = i; k < i + B; k++) m = Math.max(m, Math.abs(frame[k]));
    env.push(m);
  }
  for (let b = Math.max(8, Math.floor(from / B)); b < env.length; b++) {
    if (env[b] < minLevel) continue;
    const before = Math.min(...env.slice(b - 8, b - 1));
    if (env[b] > rise * Math.max(before, minLevel / rise)) {
      // the first sample of the attack inside this block
      for (let k = b * B; k < b * B + B; k++) if (Math.abs(frame[k]) > env[b] * 0.5) return k;
      return b * B;
    }
  }
  return -1;
}

export function median(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

// ---------------------------------------------------------------------------
// Backing band: drum and bass parts per style, on an eighth-note grid.

export type BandStyle = "rock" | "shuffle" | "ballad" | "waltz" | "folk";
export const BAND_STYLES: BandStyle[] = ["rock", "shuffle", "ballad", "waltz", "folk"];

interface Groove {
  kick: number[];
  snare: number[];
  hat: number[];
  /** Bass: [eighth, interval above the root in semitones]. */
  bass: [number, number][];
  eighths: number;
}
// eighths in a bar: 8 for 4/4, 6 for 3/4
export const GROOVES: Record<BandStyle, Groove> = {
  rock: { eighths: 8, kick: [0, 3, 4], snare: [2, 6], hat: [0, 1, 2, 3, 4, 5, 6, 7], bass: [[0, 0], [2, 0], [3, 0], [4, 0], [6, 7]] },
  // the boogie walk: root, third, fifth, sixth, flat seventh, sixth, fifth, third
  shuffle: { eighths: 8, kick: [0, 4], snare: [2, 6], hat: [0, 1, 2, 3, 4, 5, 6, 7], bass: [[0, 0], [1, 4], [2, 7], [3, 9], [4, 10], [5, 9], [6, 7], [7, 4]] },
  ballad: { eighths: 8, kick: [0, 5], snare: [4], hat: [0, 2, 4, 6], bass: [[0, 0], [5, 7], [6, 0]] },
  waltz: { eighths: 6, kick: [0], snare: [2, 4], hat: [0, 2, 4], bass: [[0, 0]] },
  folk: { eighths: 8, kick: [0, 4], snare: [2, 6], hat: [0, 2, 4, 6], bass: [[0, 0], [4, 7]] },
};

/** Which drum and bass hits fall on a scheduler step (slotInBar of slotsPerBar), if it sits on an eighth. */
export function bandHits(style: BandStyle, slotInBar: number, slotsPerBar: number, beatsPerBar: number) {
  const g = GROOVES[style];
  const perEighth = slotsPerBar / (beatsPerBar * 2);
  // a quarter-note grid (4 steps) lands on every other eighth; finer grids only sound on the eighths
  if (perEighth >= 1 && slotInBar % perEighth !== 0) return null;
  const e = perEighth >= 1 ? slotInBar / perEighth : slotInBar * Math.round(1 / perEighth);
  const pos = e % g.eighths;
  return {
    eighth: pos,
    kick: g.kick.includes(pos),
    snare: g.snare.includes(pos),
    hat: g.hat.includes(pos),
    bass: g.bass.find(([b]) => b === pos)?.[1] ?? null,
  };
}
