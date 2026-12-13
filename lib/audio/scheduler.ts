// A lookahead step scheduler ("a tale of two clocks"): a coarse timer calls tick(now)
// and every step inside [now, now + lookahead) is scheduled at an exact audio-clock
// time. Pure TypeScript with an injected clock, so it is tested with a simulated one.

export type PatternMode = "strum" | "pick" | "scale" | "block" | "metronome" | "tab";

export interface SeqChord {
  name: string;
  beats: number;
}

export interface TransportSpec {
  chords: SeqChord[];
  mode: PatternMode;
  /** Pattern tokens for one bar: strum D/U/x/-, pick B/A/1..6/-. Scale mode: MIDI notes. */
  tokens: string[];
  bpm: number;
  beatsPerBar: number;
  /** 0 straight .. 1 full triplet shuffle. */
  swing: number;
  loop: boolean;
  countInBars: number;
  /** Inclusive chord index range that loops. */
  loopRange?: [number, number];
  ramp?: { step: number; max: number; every: number };
}

export interface Slot {
  seq: number; // running step number since play
  time: number;
  dur: number;
  countIn: boolean;
  chordIdx: number;
  chordName: string;
  bar: number;
  beat: number; // beat inside the bar
  beatStart: boolean;
  accent: boolean;
  slotInBar: number;
  token: string;
  loopIdx: number;
  bpm: number;
}

export const clampBpm = (b: number) => Math.max(30, Math.min(240, Math.round(Number(b) || 90)));

export class StepScheduler {
  spec: TransportSpec;
  lookahead = 0.12;
  private nextTime = 0;
  private seq = 0;
  private countLeft = 0;
  private chordIdx = 0;
  private slotInChord = 0;
  private slotInBar = 0;
  private bar = 0;
  private loopIdx = 0;
  private scaleIdx = 0;
  running = false;
  history: Slot[] = [];
  onSlot: (s: Slot) => void = () => {};
  onBpm: (bpm: number) => void = () => {};
  onEnd: (time: number) => void = () => {};

  constructor(spec: TransportSpec) {
    this.spec = { ...spec, bpm: clampBpm(spec.bpm) };
  }

  get slotsPerBar() {
    // tab: one step per 16th, one "chord" per bar (so loop ranges are bar ranges)
    if (this.spec.mode === "tab") return this.spec.beatsPerBar * 4;
    return this.spec.mode === "scale" || this.spec.mode === "metronome" || this.spec.mode === "block"
      ? this.spec.beatsPerBar * 2
      : Math.max(1, this.spec.tokens.length);
  }
  get slotsPerBeat() {
    return this.slotsPerBar / this.spec.beatsPerBar;
  }

  private range(): [number, number] {
    const n = this.spec.chords.length;
    const [a, b] = this.spec.loopRange ?? [0, n - 1];
    const lo = Math.max(0, Math.min(n - 1, Math.floor(a)));
    const hi = Math.max(lo, Math.min(n - 1, Math.floor(b)));
    return [lo, hi];
  }

  start(at: number) {
    this.nextTime = at;
    this.seq = 0;
    this.countLeft = Math.max(0, Math.round(this.spec.countInBars)) * this.spec.beatsPerBar * this.slotsPerBeat;
    this.chordIdx = this.range()[0];
    this.slotInChord = 0;
    this.slotInBar = 0;
    this.bar = 0;
    this.loopIdx = 0;
    this.scaleIdx = 0;
    this.history = [];
    this.running = true;
  }

  stop() {
    this.running = false;
  }

  setBpm(bpm: number) {
    this.spec.bpm = clampBpm(bpm);
  }

  /** Duration of one step at the current tempo, with swing on the off-step of each pair. */
  private stepDur(slotInBar: number) {
    const beat = 60 / this.spec.bpm;
    const spb = this.slotsPerBeat;
    const base = beat / spb;
    if (spb % 2 !== 0 || this.spec.swing <= 0) return base;
    const pair = base * 2;
    const first = pair * (0.5 + Math.min(1, this.spec.swing) / 6);
    return slotInBar % 2 === 0 ? first : pair - first;
  }

  /** Schedule every step that starts before now + lookahead. */
  tick(now: number) {
    if (!this.running) return;
    // If the timer stalled past due steps, they are still scheduled (late but never skipped).
    while (this.running && this.nextTime < now + this.lookahead) this.emit();
  }

  private emit() {
    const spb = this.slotsPerBeat;
    const spBar = this.slotsPerBar;
    const time = this.nextTime;
    let slot: Slot;
    if (this.countLeft > 0) {
      const total = Math.max(0, Math.round(this.spec.countInBars)) * this.spec.beatsPerBar * spb;
      const k = total - this.countLeft;
      const sib = k % spBar;
      slot = {
        seq: this.seq,
        time,
        dur: this.stepDur(sib),
        countIn: true,
        chordIdx: -1,
        chordName: "",
        bar: -1,
        beat: Math.floor(sib / spb),
        beatStart: sib % spb === 0,
        accent: sib === 0,
        slotInBar: sib,
        token: "",
        loopIdx: -1,
        bpm: this.spec.bpm,
      };
      this.countLeft--;
    } else {
      const chord = this.spec.chords[this.chordIdx] ?? { name: "", beats: this.spec.beatsPerBar };
      const sib = this.slotInBar;
      let token = "";
      if (this.spec.mode === "scale") token = this.spec.tokens[this.scaleIdx % Math.max(1, this.spec.tokens.length)] ?? "";
      else if (this.spec.mode === "tab") token = this.spec.tokens[this.chordIdx * spBar + this.slotInChord] ?? "";
      else if (this.spec.mode === "block") token = this.slotInChord === 0 ? "C" : "";
      else if (this.spec.mode !== "metronome") token = this.spec.tokens[sib % Math.max(1, this.spec.tokens.length)] ?? "-";
      slot = {
        seq: this.seq,
        time,
        dur: this.stepDur(sib),
        countIn: false,
        chordIdx: this.chordIdx,
        chordName: chord.name,
        bar: this.bar,
        beat: Math.floor(sib / spb),
        beatStart: sib % spb === 0,
        accent: sib === 0,
        slotInBar: sib,
        token,
        loopIdx: this.loopIdx,
        bpm: this.spec.bpm,
      };
      this.advance(Math.max(1, Math.round(chord.beats * spb)));
    }
    this.seq++;
    this.nextTime += slot.dur;
    this.history.push(slot);
    if (this.history.length > 256) this.history.splice(0, 64);
    this.onSlot(slot);
  }

  private advance(chordSlots: number) {
    const spBar = this.slotsPerBar;
    this.scaleIdx++;
    this.slotInBar = (this.slotInBar + 1) % spBar;
    if (this.slotInBar === 0) this.bar++;
    this.slotInChord++;
    const [lo, hi] = this.range();
    if (this.spec.mode === "scale") {
      if (this.scaleIdx >= this.spec.tokens.length) {
        this.scaleIdx = 0;
        this.wrap(lo);
      }
      return;
    }
    if (this.slotInChord < chordSlots) return;
    this.slotInChord = 0;
    let next = this.chordIdx + 1;
    if (next > hi || next < lo) this.wrap(lo);
    else this.chordIdx = next;
  }

  private wrap(lo: number) {
    if (!this.spec.loop) {
      this.running = false;
      this.onEnd(this.nextTime + this.stepDur(this.slotInBar));
      return;
    }
    this.chordIdx = lo;
    this.loopIdx++;
    const r = this.spec.ramp;
    if (r && r.step > 0 && this.loopIdx % Math.max(1, Math.round(r.every)) === 0 && this.spec.bpm < r.max) {
      this.spec.bpm = clampBpm(Math.min(r.max, this.spec.bpm + r.step));
      this.onBpm(this.spec.bpm);
    }
  }

  /** The latest step that has started by audio time t (what the UI should glow). */
  positionAt(t: number): Slot | null {
    for (let i = this.history.length - 1; i >= 0; i--) if (this.history[i].time <= t) return this.history[i];
    return null;
  }
}

// ---------------------------------------------------------------------------
// Pattern parsing (shared by the guard, the parts and the engine)

const STRUM_RE = /^[DUdux\-]+$/;
export function parseStrum(p: string): string[] | null {
  let s = String(p ?? "").replace(/\s+/g, "");
  if (!s || !STRUM_RE.test(s)) return null;
  // "D-D-D-D" (7) means "D-D-D-D-": one missing trailing rest is padded, nothing else is guessed.
  if ([3, 5, 7, 11, 15].includes(s.length)) s += "-";
  if (![4, 6, 8, 12, 16].includes(s.length)) return null;
  return s.split("");
}

const PICK_TOKEN = /^(B|A|[1-6])(\+(B|A|[1-6]))*$|^-$/;
export function parsePick(p: string): string[] | null {
  const t = String(p ?? "").trim().split(/[\s,]+/).filter(Boolean);
  if (![4, 6, 8, 12, 16].includes(t.length) || !t.every((x) => PICK_TOKEN.test(x))) return null;
  return t;
}

export const STRUM_PRESETS: Record<string, string> = {
  basic: "D-D-D-D-",
  folk: "D-DU-UDU",
  shuffle: "D-DUD-DU",
  reggae: "-D-D-D-D",
  waltz: "D-DUDU",
  sixteenth: "D-DUD-DUD-DUD-DU",
};
