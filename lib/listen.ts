// Listen mode: pitch (McLeod method via pitchy, MIT) for the tuner, and a 12-bin chroma
// from our own FFT for chord check. Pure functions are tested on rendered WAVs.
import { PitchDetector } from "pitchy";
import { chordInfo, TUNINGS, type Instrument } from "./theory";

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

export interface PitchReading {
  listening: boolean;
  hz: number;
  note: string;
  octave: number;
  cents: number;
  clarity: number;
  /** Nearest open string for the instrument, and cents from it. */
  string: string;
  stringCents: number;
}

export const SILENT_PITCH: PitchReading = { listening: false, hz: 0, note: "", octave: 0, cents: 0, clarity: 0, string: "", stringCents: 0 };

const detectors = new Map<number, PitchDetector<Float32Array>>();
export function detectPitch(frame: Float32Array, sampleRate: number, instrument: Instrument = "guitar"): PitchReading {
  if (!detectors.has(frame.length)) detectors.set(frame.length, PitchDetector.forFloat32Array(frame.length));
  const det = detectors.get(frame.length)!;
  det.minVolumeDecibels = -50;
  const [hz, clarity] = det.findPitch(frame, sampleRate);
  if (!hz || clarity < 0.85 || hz < 50 || hz > 1500) return { ...SILENT_PITCH, listening: true, clarity };
  const midiF = 69 + 12 * Math.log2(hz / 440);
  const midi = Math.round(midiF);
  const cents = Math.round((midiF - midi) * 100);
  const tuning = instrument === "piano" ? TUNINGS.guitar : TUNINGS[instrument];
  let best = tuning[0];
  for (const m of tuning) if (Math.abs(m - midiF) < Math.abs(best - midiF)) best = m;
  return {
    listening: true,
    hz: Math.round(hz * 10) / 10,
    note: NAMES[((midi % 12) + 12) % 12],
    octave: Math.floor(midi / 12) - 1,
    cents,
    clarity: Math.round(clarity * 100) / 100,
    string: NAMES[best % 12] + (Math.floor(best / 12) - 1),
    stringCents: Math.max(-99, Math.min(99, Math.round((midiF - best) * 100))),
  };
}

// ---------------------------------------------------------------------------
// FFT and chroma

function fftMag(input: Float32Array): Float32Array {
  const n = input.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = input[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))); // Hann
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
  const mag = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

export function rms(frame: Float32Array) {
  let s = 0;
  for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i];
  return Math.sqrt(s / frame.length);
}

/** 12-bin chroma (C..B), normalised to max 1. Frame length must be a power of two. */
export function chroma(frame: Float32Array, sampleRate: number): number[] {
  const mag = fftMag(frame);
  const out = new Array(12).fill(0);
  const binHz = sampleRate / frame.length;
  const lo = Math.ceil(70 / binHz);
  const hi = Math.min(mag.length - 1, Math.floor(1400 / binHz));
  // Peak picking keeps leakage between neighbouring semitones out.
  for (let i = Math.max(lo, 1); i < hi; i++) {
    const m = mag[i];
    if (m <= mag[i - 1] || m < mag[i + 1]) continue;
    // Parabolic interpolation for a finer frequency estimate.
    const a = mag[i - 1];
    const c = mag[i + 1];
    const p = (0.5 * (a - c)) / (a - 2 * m + c || 1);
    const hz = (i + p) * binHz;
    const midiF = 69 + 12 * Math.log2(hz / 440);
    const pcIdx = ((Math.round(midiF) % 12) + 12) % 12;
    // Higher partials count less, so harmonics do not swamp the fundamentals.
    out[pcIdx] += Math.sqrt(m) / Math.sqrt(Math.max(1, hz / 220));
  }
  const max = Math.max(...out);
  return max > 0 ? out.map((v) => v / max) : out;
}

function template(pcs: number[], root: number) {
  const t = new Array(12).fill(0);
  for (const p of pcs) t[p] = p === root ? 1 : 0.85;
  return t;
}
function cosine(a: number[], b: number[]) {
  let d = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < 12; i++) {
    d += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

const CANDIDATES: { name: string; t: number[] }[] = (() => {
  const out: { name: string; t: number[] }[] = [];
  for (let r = 0; r < 12; r++) {
    out.push({ name: NAMES[r], t: template([r, (r + 4) % 12, (r + 7) % 12], r) });
    out.push({ name: NAMES[r] + "m", t: template([r, (r + 3) % 12, (r + 7) % 12], r) });
  }
  return out;
})();

export interface ChordReading {
  listening: boolean;
  target: string;
  match: boolean;
  score: number;
  heard: string;
  chroma: number[];
  level: number;
}

export function matchChord(c: number[], target: string, level = 1): ChordReading {
  const info = chordInfo(target);
  const base: ChordReading = { listening: true, target, match: false, score: 0, heard: "", chroma: c, level };
  if (!info || level < 0.004) return base;
  const rootPc = info.chroma[0];
  const tt = template(info.chroma, rootPc);
  const score = cosine(c, tt);
  let best = { name: info.name, s: score };
  for (const cand of CANDIDATES) {
    const s = cosine(c, cand.t);
    if (s > best.s + 0.005) best = { name: cand.name, s };
  }
  // Same pitch classes (e.g. the target is a triad spelled differently) count as the target.
  const bestInfo = chordInfo(best.name);
  const samePcs = bestInfo && bestInfo.chroma.length === info.chroma.length && bestInfo.chroma.every((p) => info.chroma.includes(p));
  const heard = samePcs ? info.name : best.name;
  return { ...base, score: Math.round(score * 100) / 100, heard, match: score >= 0.8 && heard === info.name };
}

// ---------------------------------------------------------------------------
// Microphone (browser). Never routed to the speakers.

interface Mic {
  ctx: AudioContext;
  analyser: AnalyserNode;
  stream: MediaStream;
  smooth: number[];
  hits: number;
}
let mic: Mic | null = null;
const micListeners = new Set<() => void>();
export const micState = () => (mic ? "on" : "off");
export function subscribeMic(f: () => void) {
  micListeners.add(f);
  return () => micListeners.delete(f);
}

export async function startMic(ctx: AudioContext) {
  if (mic) return mic;
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 8192;
  analyser.smoothingTimeConstant = 0;
  src.connect(analyser); // analysis only: not connected to the destination
  mic = { ctx, analyser, stream, smooth: new Array(12).fill(0), hits: 0 };
  micListeners.forEach((f) => f());
  return mic;
}

/** The mic's analyser while listening (for the visuals), else null. */
export const micAnalyser = () => mic?.analyser ?? null;

export function stopMic() {
  mic?.stream.getTracks().forEach((t) => t.stop());
  mic = null;
  micListeners.forEach((f) => f());
}

export function readPitch(instrument: Instrument = "guitar"): PitchReading {
  if (!mic) return SILENT_PITCH;
  const buf = new Float32Array(mic.analyser.fftSize);
  mic.analyser.getFloatTimeDomainData(buf);
  return detectPitch(buf.subarray(buf.length - 4096), mic.ctx.sampleRate, instrument);
}

export function readChord(target: string): ChordReading {
  if (!mic) return { listening: false, target, match: false, score: 0, heard: "", chroma: new Array(12).fill(0), level: 0 };
  const buf = new Float32Array(mic.analyser.fftSize);
  mic.analyser.getFloatTimeDomainData(buf);
  const level = rms(buf);
  const c = chroma(buf, mic.ctx.sampleRate);
  mic.smooth = mic.smooth.map((v, i) => v * 0.4 + c[i] * 0.6);
  return matchChord(mic.smooth, target, level);
}
