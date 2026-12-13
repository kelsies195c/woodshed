// The audio engine: sampled instruments, synthesized clicks, a lookahead transport and
// an event log that can be replayed through an OfflineAudioContext into a WAV.
import { parseToken } from "../tab";
import { bandHits, type BandStyle } from "../drills";
import { Note } from "tonal";
import { bestVoicing, chordInfo, TUNINGS, type Instrument, type Voicing } from "../theory";
import { clampBpm, parsePick, parseStrum, StepScheduler, type PatternMode, type Slot, type TransportSpec } from "./scheduler";

export interface PlaySpec {
  chords?: (string | { name: string; beats?: number })[];
  instrument?: Instrument;
  mode?: PatternMode;
  pattern?: string;
  bpm?: number;
  swing?: number;
  beats?: number; // beats per chord when chords are plain names
  beatsPerBar?: number;
  loop?: boolean;
  countIn?: number;
  metronome?: boolean;
  notes?: number[]; // scale mode
  /** Tab mode: one token per 16th step (lib/tab.ts tabTokens), and how many bars that is. */
  tab?: string[];
  bars?: number;
  loopRange?: [number, number];
  ramp?: { step: number; max: number; every: number } | null;
  /** Chosen shapes per chord name (frets, low string first). */
  shapes?: Record<string, number[]>;
  source?: string; // which part started it, for UI highlighting
}

export interface EngineState {
  ready: boolean;
  playing: boolean;
  source: string;
  bpm: number;
  metronome: boolean;
  volume: number;
  instrument: Instrument;
  swing: number;
  loopRange: [number, number] | null;
  chords: string[];
  mode: PatternMode;
  tokens: string[];
  lastSuccess: number;
  ramp: { step: number; max: number; every: number } | null;
  /** False while playing along: the instrument is silent so the mic hears only the player (clicks stay). */
  backing: boolean;
  /** A synthesized drum and bass band under the music (null = none). */
  band: { style: BandStyle; drums: boolean; bass: boolean } | null;
}

/** Seconds the picture looks ahead of the audio clock to cover the draw pipeline. */
export const VISUAL_LEAD = 0.025;

export interface LogEntry {
  t: number; // audio-clock seconds
  wall: number; // performance.now() ms
  cmd: string;
  args: unknown[];
}

const SAMPLE_NOTES: Record<Instrument, string[]> = {
  guitar: ["E2", "A2", "D3", "G3", "C4", "E4", "A4", "D5", "G5"],
  ukulele: ["C4", "E4", "A4", "D5", "G5", "C6"],
  piano: ["C2", "F2", "A2", "D3", "G3", "C4", "E4", "A4", "D5", "G5", "C6"],
};
// the samples peak near -18 dB, so a single note needs ~5x to sit level with the click; chords scale back by CHORD_GAIN
const INST_GAIN: Record<Instrument, number> = { guitar: 2.1, ukulele: 2.1, piano: 2.2 };
const CHORD_GAIN = 0.45;

interface Voice {
  src: AudioBufferSourceNode;
  env: GainNode;
}

type Bank = { midi: number; buffer: AudioBuffer }[];

export class AudioEngine {
  ctx: BaseAudioContext;
  master: GainNode;
  inst: GainNode;
  clicks: GainNode;
  fx: GainNode;
  band: GainNode;
  private noise: AudioBuffer;
  scope: AnalyserNode;
  /** The demo player: recorded samples played into the listener when there is no instrument to hear. */
  demo: GainNode;
  /** While set, the demo player strums muted strings on every beat (the timing meter). */
  demoMutes = false;
  private route: AudioNode | null = null;
  banks: Partial<Record<Instrument, Bank>> = {};
  scheduler: StepScheduler | null = null;
  voices = new Map<string, Voice>();
  shapes = new Map<string, Voicing>();
  log: LogEntry[] = [];
  logging = true;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  state: EngineState = {
    ready: false,
    playing: false,
    source: "",
    bpm: 80,
    metronome: true,
    volume: 0.8,
    instrument: "guitar",
    swing: 0,
    loopRange: null,
    chords: [],
    mode: "strum",
    tokens: "D-DU-UDU".split(""),
    lastSuccess: 0,
    ramp: null,
    backing: true,
    band: null,
  };
  /** Clock override for offline rendering. */
  clock: (() => number) | null = null;
  baseUrl = "";

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.gain.value = this.state.volume;
    this.inst = ctx.createGain();
    this.clicks = ctx.createGain();
    this.clicks.gain.value = 0.55;
    this.fx = ctx.createGain();
    this.fx.gain.value = 0.5;
    this.inst.connect(this.master);
    this.clicks.connect(this.master);
    this.fx.connect(this.master);
    // the band is not "the instrument": it keeps playing under a play-along, like a backing track
    this.band = ctx.createGain();
    this.band.gain.value = 0.3; // kicks peak near 1: this sits the band level with the guitar
    this.band.connect(this.master);
    this.noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.5), ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    let seed = 7;
    for (let i = 0; i < nd.length; i++) nd[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    // analysis tap for the visuals: the instrument before the volume knob, never routed anywhere
    this.scope = ctx.createAnalyser();
    this.scope.fftSize = 1024;
    this.scope.smoothingTimeConstant = 0;
    this.inst.connect(this.scope);
    this.demo = ctx.createGain();
    this.demo.connect(this.master);
  }

  now() {
    return this.clock ? this.clock() : this.ctx.currentTime;
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private set(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((f) => f());
  }
  private record(cmd: string, args: unknown[]) {
    if (!this.logging) return;
    this.log.push({ t: this.now(), wall: typeof performance !== "undefined" ? performance.now() : 0, cmd, args: JSON.parse(JSON.stringify(args)) });
    if (this.log.length > 5000) this.log.splice(0, 1000);
  }

  // -- samples -------------------------------------------------------------

  private loading = new Map<Instrument, Promise<Bank>>();
  async loadInstrument(inst: Instrument) {
    if (this.banks[inst]) return;
    if (!this.loading.has(inst))
      this.loading.set(
        inst,
        Promise.all(
          SAMPLE_NOTES[inst].map(async (n) => {
            const res = await fetch(`${this.baseUrl}/samples/${inst}/${n}.mp3`);
            const buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
            return { midi: Note.midi(n)!, buffer };
          }),
        ),
      );
    this.banks[inst] = await this.loading.get(inst)!;
  }

  private nearest(inst: Instrument, midi: number) {
    const bank = this.banks[inst];
    if (!bank?.length) return null;
    let best = bank[0];
    for (const b of bank) if (Math.abs(b.midi - midi) < Math.abs(best.midi - midi)) best = b;
    return best;
  }

  /** One sampled note with a click-free envelope; chokes the previous note on the same key. */
  note(inst: Instrument, midi: number, t: number, vel = 1, key?: string, len = 3.5) {
    // the demo player damps each strum before the next, so a listener hears separate strums, not one long ring
    if (this.route) len = Math.min(len, 1.2);
    const s = this.nearest(inst, midi);
    if (!s) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = s.buffer;
    src.playbackRate.value = Math.pow(2, (midi - s.midi) / 12);
    const env = ctx.createGain();
    const peak = INST_GAIN[inst] * vel;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.004);
    const maxLen = Math.min(len, s.buffer.duration / src.playbackRate.value - 0.05);
    env.gain.setTargetAtTime(0, t + Math.max(0.05, maxLen - 0.25), 0.07);
    src.connect(env);
    env.connect(this.route ?? this.inst);
    src.start(t);
    src.stop(t + maxLen + 0.2);
    const k = (this.route ? "demo:" : "") + (key ?? `${inst}:${midi}`);
    const old = this.voices.get(k);
    if (old) this.release(old, t);
    const v = { src, env };
    this.voices.set(k, v);
    src.onended = () => {
      if (this.voices.get(k) === v) this.voices.delete(k);
      env.disconnect();
    };
  }

  private release(v: Voice, t: number, tc = 0.012) {
    try {
      v.env.gain.cancelScheduledValues(t);
      v.env.gain.setTargetAtTime(0, t, tc);
      v.src.stop(t + tc * 8);
    } catch {
      /* already stopped */
    }
  }

  // -- synthesized sounds --------------------------------------------------

  click(t: number, kind: "accent" | "beat" | "count" | "countAccent" | "sub") {
    const ctx = this.ctx;
    const freq = { accent: 1760, beat: 1180, count: 990, countAccent: 1480, sub: 2400 }[kind];
    const level = { accent: 0.6, beat: 0.38, count: 0.5, countAccent: 0.62, sub: 0.12 }[kind];
    const decay = kind.startsWith("count") ? 0.05 : 0.03;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    osc.connect(g);
    g.connect(this.clicks);
    if (kind.startsWith("count")) {
      // A woodblock-ish second partial for the count-in.
      const o2 = ctx.createOscillator();
      o2.frequency.setValueAtTime(freq * 1.5, t);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0, t);
      g2.gain.linearRampToValueAtTime(level * 0.4, t + 0.001);
      g2.gain.exponentialRampToValueAtTime(0.0008, t + decay * 0.6);
      o2.connect(g2);
      g2.connect(this.clicks);
      o2.start(t);
      o2.stop(t + decay + 0.02);
    }
    osc.start(t);
    osc.stop(t + decay + 0.02);
  }

  // -- band: drums and bass, synthesized (no samples, no licences) ----------

  private bandStep(s: Slot, slotsPerBar: number, beatsPerBar: number) {
    const b = this.state.band!;
    const h = bandHits(beatsPerBar === 3 && b.style !== "waltz" ? "waltz" : b.style, s.slotInBar, slotsPerBar, beatsPerBar);
    if (!h) return;
    if (b.drums) {
      if (h.kick) this.kick(s.time);
      if (h.snare) this.snare(s.time, b.style === "ballad" || b.style === "folk" ? 0.55 : 0.8);
      if (h.hat) this.hat(s.time, h.eighth % 2 ? 0.16 : 0.26);
    }
    const info = b.bass && h.bass !== null && s.chordName ? chordInfo(s.chordName) : null;
    if (info) {
      // root in the bass register (E1..D#2), walking line intervals on top; a slash chord's bass note leads
      const root = Note.chroma(info.bass || info.root) ?? 0;
      const midi = 28 + ((root - 4 + 12) % 12) + h.bass!;
      const eighth = (60 / s.bpm) / 2;
      this.bassNote(midi, s.time, b.style === "ballad" ? eighth * 3.5 : eighth * 0.92);
    }
  }
  private kick(t: number) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.9, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    o.connect(g).connect(this.band);
    o.start(t);
    o.stop(t + 0.34);
    this.noiseHit(t, "highpass", 3000, 0.18, 0.012); // the beater click that small speakers can play
  }
  private snare(t: number, level: number) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(200, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level * 0.5, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(g).connect(this.band);
    o.start(t);
    o.stop(t + 0.12);
    this.noiseHit(t, "bandpass", 1900, level * 0.7, 0.16);
  }
  private hat(t: number, level: number) {
    this.noiseHit(t, "highpass", 7500, level, 0.045);
  }
  private noiseHit(t: number, type: BiquadFilterType, freq: number, level: number, decay: number) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.001);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    src.connect(f).connect(g).connect(this.band);
    src.start(t, Math.random() * 0.3);
    src.stop(t + decay + 0.02);
  }
  private bassNote(midi: number, t: number, len: number) {
    const ctx = this.ctx;
    const hz = 440 * Math.pow(2, (midi - 69) / 12);
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(1100, t);
    f.frequency.exponentialRampToValueAtTime(380, t + 0.18);
    f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.006);
    g.gain.setTargetAtTime(0.18, t + 0.05, 0.1);
    g.gain.setTargetAtTime(0, t + Math.max(0.06, len - 0.04), 0.025);
    f.connect(g).connect(this.band);
    // a saw an octave up carries the line on laptop speakers; the sine holds the bottom
    for (const [type, mul, lvl] of [["sawtooth", 1, 0.55], ["sine", 1, 0.9]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(hz * mul, t);
      const og = ctx.createGain();
      og.gain.value = lvl;
      o.connect(og).connect(f);
      o.start(t);
      o.stop(t + len + 0.2);
    }
  }

  /** A soft two-note chime for chord-check success. */
  success(at?: number) {
    const t = at ?? this.now() + 0.01;
    this.record("success", []);
    const ctx = this.ctx;
    [1318.5, 1975.5].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i ? "sine" : "triangle";
      o.frequency.value = f;
      const g = ctx.createGain();
      const s = t + i * 0.09;
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(0.16, s + 0.008);
      g.gain.setTargetAtTime(0, s + 0.05, 0.18);
      o.connect(g);
      g.connect(this.fx);
      o.start(s);
      o.stop(s + 1.2);
    });
    this.set({ lastSuccess: t });
  }

  // -- chords --------------------------------------------------------------

  shapeFor(name: string, inst: Instrument): Voicing | null {
    const k = `${inst}|${name}`;
    if (!this.shapes.has(k)) {
      const v = bestVoicing(name, inst);
      if (v) this.shapes.set(k, v);
    }
    return this.shapes.get(k) ?? null;
  }

  setShape(name: string, inst: Instrument, frets: number[]) {
    if (inst === "piano") return;
    const tuning = TUNINGS[inst];
    if (frets.length !== tuning.length) return;
    const midi = frets.map((f, s) => (f >= 0 ? tuning[s] + f : -1)).filter((m) => m >= 0).sort((a, b) => a - b);
    this.shapes.set(`${inst}|${name}`, { instrument: inst, frets, fingers: [], midi, label: "", difficulty: 1 });
  }

  strum(name: string, inst: Instrument, t: number, dir: "D" | "U" | "d" | "u" | "x", spread = 0.018) {
    const v = this.shapeFor(name, inst);
    if (!v) return;
    if (inst === "piano") {
      const vel = (dir === "x" ? 0.25 : dir === "D" ? 0.9 : 0.6) * CHORD_GAIN;
      v.midi.forEach((m, i) => this.note("piano", m, t + i * 0.004, vel, `p${i}`, dir === "x" ? 0.15 : 2.5));
      return;
    }
    const tuning = TUNINGS[inst];
    let strings = v.frets.map((f, s) => ({ f, s })).filter((x) => x.f >= 0);
    const up = dir === "U" || dir === "u";
    if (up) strings = strings.slice(-4).reverse(); // up-strums catch the top strings
    const soft = dir === "d" || dir === "u";
    strings.forEach((x, i) => {
      const vel = (dir === "x" ? 0.3 : (up ? 0.62 : 0.92) * (soft ? 0.65 : 1) * (1 - i * 0.03)) * CHORD_GAIN;
      this.note(inst, tuning[x.s] + x.f, t + i * spread, vel, `s${x.s}`, dir === "x" ? 0.06 : 3.5);
    });
  }

  pick(name: string, inst: Instrument, t: number, token: string) {
    const v = this.shapeFor(name, inst);
    if (!v || token === "-" || !token) return;
    for (const part of token.split("+")) {
      let midi: number | undefined;
      let key = "";
      if (inst === "piano") {
        const top = [...v.midi].sort((a, b) => b - a);
        if (part === "B") midi = v.midi[0];
        else if (part === "A") midi = v.midi[0] + 7;
        else midi = top[Number(part) - 1];
        key = `p${part}`;
      } else {
        const tuning = TUNINGS[inst];
        const sounding = v.frets.map((f, s) => ({ f, s })).filter((x) => x.f >= 0);
        let str: { f: number; s: number } | undefined;
        if (part === "B") str = sounding[0];
        else if (part === "A") str = sounding[1];
        else str = sounding.find((x) => x.s === tuning.length - Number(part));
        if (!str) continue;
        midi = tuning[str.s] + str.f;
        key = `s${str.s}`;
      }
      if (midi !== undefined) this.note(inst, midi, t, part === "B" || part === "A" ? 0.85 : 0.7, key);
    }
  }

  // -- transport -------------------------------------------------------------

  async play(spec: PlaySpec) {
    const inst = spec.instrument ?? this.state.instrument;
    await this.loadInstrument(inst);
    // The live state the spec leans on (tempo, feel, pattern, volume), so an offline replay starts identical.
    const { bpm: b0, metronome: m0, volume: v0, swing: s0, mode: md0, tokens: t0, loopRange: l0, ramp: r0, instrument: i0, backing: k0, band: d0 } = this.state;
    this.record("state", [{ bpm: b0, metronome: m0, volume: v0, swing: s0, mode: md0, tokens: t0, loopRange: l0, ramp: r0, instrument: i0, backing: k0, band: d0 }]);
    this.record("play", [spec]);
    this.stopVoices(this.now());
    const beats = spec.beats ?? 4;
    const chords = (spec.chords ?? [])
      .map((c) => (typeof c === "string" ? { name: c, beats } : { name: c.name, beats: c.beats ?? beats }))
      .filter((c) => chordInfo(c.name));
    if (spec.shapes) for (const [n, f] of Object.entries(spec.shapes)) this.setShape(n, inst, f);
    let mode: PatternMode = spec.mode ?? (spec.notes?.length ? "scale" : chords.length ? this.state.mode : "metronome");
    let tokens = this.state.tokens;
    if (spec.pattern) {
      const strum = parseStrum(spec.pattern);
      const pick = parsePick(spec.pattern);
      if (strum && mode !== "pick") {
        tokens = strum;
        mode = "strum";
      } else if (pick) {
        tokens = pick;
        mode = "pick";
      }
    }
    if (mode === "scale") tokens = (spec.notes ?? []).map(String);
    if (mode === "tab") tokens = spec.tab ?? [];
    if ((mode === "strum" && !tokens.every((t) => /^[DUdux-]$/.test(t))) || (mode === "pick" && !parsePick(tokens.join(" ")))) {
      tokens = "D-DU-UDU".split("");
      mode = "strum";
    }
    if (chords.length === 0 && mode !== "scale" && mode !== "tab") mode = "metronome";
    const tabBpb = spec.beatsPerBar ?? 4;
    const bpm = clampBpm(spec.bpm ?? this.state.bpm);
    const metronome = spec.metronome ?? this.state.metronome;
    const swing = spec.swing ?? this.state.swing;
    const loopRange = spec.loopRange ?? this.state.loopRange ?? undefined;
    const tspec: TransportSpec = {
      chords:
        mode === "tab"
          ? Array.from({ length: Math.max(1, spec.bars ?? Math.ceil(tokens.length / (tabBpb * 4))) }, () => ({ name: "", beats: tabBpb }))
          : mode === "scale" || mode === "metronome"
            ? [{ name: chords[0]?.name ?? "", beats: 4 }]
            : chords,
      mode,
      tokens,
      bpm,
      beatsPerBar: spec.beatsPerBar ?? (tokens.length === 6 && mode !== "scale" ? 3 : 4),
      swing: mode === "tab" ? 0 : swing,
      loop: spec.loop ?? true,
      countInBars: spec.countIn ?? 1,
      loopRange: loopRange && (chords.length || mode === "tab") ? loopRange : undefined,
      ramp: (spec.ramp === undefined ? this.state.ramp : spec.ramp) ?? undefined,
    };
    const sch = new StepScheduler(tspec);
    sch.onSlot = (s) => this.onSlot(s, inst, metronome);
    sch.onBpm = (b) => this.set({ bpm: b });
    sch.onEnd = () => setTimeout(() => this.scheduler === sch && this.set({ playing: false }), 300);
    this.scheduler?.stop();
    this.scheduler = sch;
    sch.start(this.now() + 0.06);
    this.set({ playing: true, source: spec.source ?? "", bpm, instrument: inst, swing, chords: chords.map((c) => c.name), mode, tokens, metronome });
    this.pump();
  }

  private onSlot(s: Slot, inst: Instrument, _m: boolean) {
    const met = this.state.metronome;
    if (s.countIn) {
      if (s.beatStart) this.click(s.time, s.accent ? "countAccent" : "count");
      return;
    }
    if ((met || this.scheduler?.spec.mode === "metronome") && s.beatStart) this.click(s.time, s.accent ? "accent" : "beat");
    if (this.state.band && this.scheduler) this.bandStep(s, this.scheduler.slotsPerBar, this.scheduler.spec.beatsPerBar);
    // a human-ish strummer for the timing meter: a little early more often than late
    if (this.demoMutes && s.beatStart) void this.demoPlay({ chord: s.chordName || "E", dir: "x" }, inst === "piano" ? "guitar" : inst, s.time + (Math.random() * 45 - 32) / 1000);
    const mode = this.scheduler?.spec.mode;
    const spread = Math.min(0.022, (60 / s.bpm) * 0.035);
    if (mode === "strum" && /^[DUdux]$/.test(s.token)) this.strum(s.chordName, inst, s.time, s.token as "D", spread);
    else if (mode === "pick") this.pick(s.chordName, inst, s.time, s.token);
    else if (mode === "block" && s.token === "C") this.strum(s.chordName, inst, s.time, "D", 0.006);
    else if (mode === "scale" && s.token) this.note(inst, Number(s.token), s.time, 0.8, "scale", 0.9);
    else if (mode === "tab" && s.token) {
      const t = parseToken(s.token);
      if (!t) return;
      // each string is its own voice: a new note on a string chokes the last one, like a real string
      const held = t.len * s.dur;
      const len = t.dead ? 0.05 : t.pm ? Math.min(held, 0.16) : t.ring ? Math.max(held, 2.5) : held + 0.08;
      const vel = t.dead ? 0.45 : t.pm ? 0.75 : 0.9;
      t.notes.forEach((n, i) => this.note(inst, n.midi, s.time + i * 0.004, vel / Math.sqrt(t.notes.length), `tab${n.string}`, len));
    }
  }

  /** Coarse timer; all precision comes from the audio clock. */
  private pump() {
    if (this.timer) clearTimeout(this.timer);
    if (this.clock) return; // offline rendering ticks manually
    const loop = () => {
      if (!this.scheduler?.running) {
        this.timer = null;
        return;
      }
      this.scheduler.tick(this.now());
      this.timer = setTimeout(loop, 25);
    };
    loop();
  }

  stop() {
    this.record("stop", []);
    this.scheduler?.stop();
    this.scheduler = null;
    this.stopVoices(this.now());
    this.set({ playing: false, source: "" });
  }

  private stopVoices(t: number) {
    for (const v of this.voices.values()) this.release(v, t, 0.03);
    this.voices.clear();
  }

  setBpm(bpm: number) {
    const b = clampBpm(bpm);
    if (b === this.state.bpm) return;
    this.record("bpm", [b]);
    this.scheduler?.setBpm(b);
    this.set({ bpm: b });
  }
  setMetronome(on: boolean) {
    this.record("metronome", [on]);
    this.set({ metronome: on });
  }
  setSwing(sw: number) {
    this.record("swing", [sw]);
    if (this.scheduler) this.scheduler.spec.swing = sw;
    this.set({ swing: sw });
  }
  setPattern(pattern: string) {
    const strum = parseStrum(pattern);
    const pick = strum ? null : parsePick(pattern);
    const tokens = strum ?? pick;
    if (!tokens) return;
    this.record("pattern", [pattern]);
    const mode: PatternMode = strum ? "strum" : "pick";
    const sch = this.scheduler;
    if (sch && (sch.spec.mode === "strum" || sch.spec.mode === "pick") && tokens.length === sch.spec.tokens.length) {
      sch.spec.tokens = tokens;
      sch.spec.mode = mode;
    }
    this.set({ tokens, mode });
  }
  setLoopRange(r: [number, number] | null) {
    this.record("loop", [r]);
    if (this.scheduler) this.scheduler.spec.loopRange = r ?? undefined;
    this.set({ loopRange: r });
  }
  setRamp(r: { step: number; max: number; every: number } | null) {
    this.record("ramp", [r]);
    if (this.scheduler) this.scheduler.spec.ramp = r ?? undefined;
    this.set({ ramp: r });
  }
  setVolume(v: number) {
    const vol = Math.max(0, Math.min(1, v));
    this.record("volume", [vol]);
    this.master.gain.setTargetAtTime(vol, this.now(), 0.02);
    this.set({ volume: vol });
  }
  setBacking(on: boolean) {
    this.record("backing", [on]);
    this.inst.gain.setTargetAtTime(on ? 1 : 0, this.now(), 0.03);
    this.set({ backing: on });
  }
  setBand(b: EngineState["band"]) {
    this.record("band", [b]);
    this.set({ band: b });
  }
  setInstrument(inst: Instrument) {
    this.set({ instrument: inst });
  }

  /** Strum one chord right now (diagram taps). */
  async strumNow(name: string, inst: Instrument, frets?: number[]) {
    await this.loadInstrument(inst);
    this.record("strumNow", [name, inst, frets]);
    if (frets) this.setShape(`${name}#tap`, inst, frets);
    this.strum(frets ? `${name}#tap` : name, inst, this.now() + 0.02, "D", 0.03);
  }

  /** The demo player plays a chord or a note into its own bus (heard, and heard by the listener). */
  async demoPlay(what: { chord?: string; midi?: number; dir?: "D" | "x" }, inst: Instrument, at = this.now() + 0.02) {
    this.record("demoPlay", [what, inst, at - this.now()]);
    await this.loadInstrument(inst);
    this.route = this.demo;
    if (what.chord) this.strum(what.chord, inst, at, what.dir ?? "D", what.dir === "x" ? 0.008 : 0.03);
    else if (what.midi) this.note(inst, what.midi, at, 0.9, "demo-note", 2.5);
    this.route = null;
  }

  /** Play notes once (a keyboard key, a fretboard dot). */
  async notesNow(midis: number[], inst: Instrument, gap = 0) {
    await this.loadInstrument(inst);
    this.record("notesNow", [midis, inst, gap]);
    const t = this.now() + 0.02;
    midis.forEach((m, i) => this.note(inst, m, t + i * gap, 0.8, gap ? "run" : undefined, 1.6));
  }

  position(): Slot | null {
    if (!this.scheduler) return null;
    const latency = this.ctx instanceof AudioContext ? (this.ctx as AudioContext).outputLatency || 0 : 0;
    // A frame read here reaches the screen about 1.5 frames later (rAF, React commit, paint), so the
    // picture looks that far ahead; measured with video/sync.py (picture within a frame of the click).
    return this.scheduler.positionAt(this.now() - latency + VISUAL_LEAD);
  }
}

// ---------------------------------------------------------------------------
// Live singleton (browser)

let live: AudioEngine | null = null;
let liveCtx: AudioContext | null = null;
const pending = new Set<() => void>();
let shadowState: EngineState | null = null;

/** The engine, created on the first user gesture. Null until then. */
export function getEngine(): AudioEngine | null {
  return live;
}

export async function startAudio(): Promise<AudioEngine> {
  if (!live) {
    liveCtx = new AudioContext({ latencyHint: "interactive" });
    live = new AudioEngine(liveCtx);
    if (shadowState) live.state = { ...live.state, ...shadowState, ready: true, playing: false };
    live.master.gain.value = live.state.volume;
    pending.forEach((f) => live!.subscribe(f));
    (globalThis as any).__wsEngine = live;
  }
  if (liveCtx!.state !== "running") await liveCtx!.resume();
  live.state = { ...live.state, ready: true };
  pending.forEach((f) => f());
  return live;
}

/** Subscribe even before the engine exists (UI renders before the first gesture). */
export function subscribeEngine(fn: () => void) {
  pending.add(fn);
  const off = live?.subscribe(fn);
  return () => {
    pending.delete(fn);
    off?.();
  };
}

const DEFAULT_STATE: EngineState = {
  ready: false,
  playing: false,
  source: "",
  bpm: 80,
  metronome: true,
  volume: 0.8,
  instrument: "guitar",
  swing: 0,
  loopRange: null,
  chords: [],
  mode: "strum",
  tokens: "D-DU-UDU".split(""),
  lastSuccess: 0,
  ramp: null,
  backing: true,
  band: null,
};
export function engineState(): EngineState {
  return live?.state ?? shadowState ?? DEFAULT_STATE;
}
/** Settings chosen before audio starts (volume, metronome) are kept here and applied on start. */
export function presetState(patch: Partial<EngineState>) {
  shadowState = { ...(shadowState ?? DEFAULT_STATE), ...patch };
  pending.forEach((f) => f());
}

// ---------------------------------------------------------------------------
// Offline render: replay an event log into a WAV (used for the demo film).

export async function renderOffline(log: LogEntry[], seconds: number, sampleRate = 48000, baseUrl = ""): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const eng = new AudioEngine(ctx);
  eng.baseUrl = baseUrl;
  eng.logging = false;
  let vt = 0;
  let at = 0;
  eng.clock = () => at; // commands see their exact logged time, the scheduler sees the 10 ms steps
  const insts = new Set<Instrument>(["guitar"]);
  for (const e of log) {
    const a = e.args as any[];
    if ((e.cmd === "play" || e.cmd === "state") && a[0]?.instrument) insts.add(a[0].instrument);
    if ((e.cmd === "strumNow" || e.cmd === "notesNow" || e.cmd === "demoPlay") && a[1]) insts.add(a[1]);
  }
  for (const i of insts) await eng.loadInstrument(i);
  const t0 = log.length ? log[0].t : 0;
  const events = log.map((e) => ({ ...e, rel: e.t - t0 }));
  let k = 0;
  for (vt = 0; vt < seconds; vt += 0.01) {
    while (k < events.length && events[k].rel <= vt) {
      const e = events[k++];
      const a = e.args as any[];
      at = e.rel;
      switch (e.cmd) {
        case "state": Object.assign(eng.state, a[0]); eng.setVolume(a[0].volume); eng.setBacking(a[0].backing ?? true); break;
        case "backing": eng.setBacking(a[0]); break;
        case "band": eng.setBand(a[0]); break;
        case "play": await eng.play(a[0]); break;
        case "stop": eng.stop(); break;
        case "bpm": eng.setBpm(a[0]); break;
        case "metronome": eng.setMetronome(a[0]); break;
        case "swing": eng.setSwing(a[0]); break;
        case "pattern": eng.setPattern(a[0]); break;
        case "loop": eng.setLoopRange(a[0]); break;
        case "strumNow": await eng.strumNow(a[0], a[1], a[2]); break;
        case "notesNow": await eng.notesNow(a[0], a[1], a[2]); break;
        case "demoPlay": await eng.demoPlay(a[0], a[1], at + (a[2] ?? 0.02)); break;
        case "success": eng.success(); break;
        case "volume": eng.setVolume(a[0]); break;
        case "ramp": eng.setRamp(a[0]); break;
      }
    }
    at = vt;
    eng.scheduler?.tick(vt);
  }
  return ctx.startRendering();
}

export function encodeWav(buf: AudioBuffer, channels = buf.numberOfChannels): ArrayBuffer {
  const ch = Math.min(channels, buf.numberOfChannels);
  const len = buf.length;
  const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  out.setUint32(4, 36 + len * ch * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true);
  w(36, "data");
  out.setUint32(40, len * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++)
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  return out.buffer;
}
