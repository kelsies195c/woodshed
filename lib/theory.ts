// Music theory: everything here is computed, never invented by the model.
// Chord spelling, scales and roman numerals come from tonal (MIT); voicings come
// from a playable-shape search over the instrument's strings.
import { Chord, Note, Progression, Scale } from "tonal";

export type Instrument = "guitar" | "ukulele" | "piano";
export const INSTRUMENTS: Instrument[] = ["guitar", "ukulele", "piano"];

/** Open-string MIDI notes, lowest string first (as you look at a chord chart). */
export const TUNINGS: Record<"guitar" | "ukulele", number[]> = {
  guitar: [40, 45, 50, 55, 59, 64], // E2 A2 D3 G3 B3 E4
  ukulele: [67, 60, 64, 69], // G4 C4 E4 A4 (re-entrant)
};
export const STRING_NAMES: Record<"guitar" | "ukulele", string[]> = {
  guitar: ["E", "A", "D", "G", "B", "e"],
  ukulele: ["G", "C", "E", "A"],
};

export interface Barre {
  fret: number;
  from: number; // string index (low)
  to: number; // string index (high)
}

export interface Voicing {
  instrument: Instrument;
  /** Fret per string, low string first. -1 = muted, 0 = open. Piano: empty. */
  frets: number[];
  /** Finger per string (1 index .. 4 pinky, 0 none). */
  fingers: number[];
  barre?: Barre;
  /** MIDI notes that sound, low to high. */
  midi: number[];
  label: string;
  /** 1 easy .. 5 hard. */
  difficulty: number;
}

export interface ChordInfo {
  name: string;
  root: string;
  bass: string;
  quality: string;
  notes: string[];
  chroma: number[]; // pitch classes in the chord
}

const pc = (n: string) => Note.chroma(n) as number;

/** Normalise model/user spellings: "Amin" -> "Am", "Cmaj" -> "C", unicode accidentals. */
export function normalizeChordName(raw: string): string {
  let s = String(raw ?? "")
    .trim()
    .replace(/♯/g, "#")
    .replace(/♭/g, "b")
    .replace(/Δ/g, "maj7")
    .replace(/ø7?/g, "m7b5")
    .replace(/°/g, "dim");
  s = s.replace(/^([A-Ga-g])/, (m) => m.toUpperCase());
  s = s.replace(/^([A-G][#b]?)(min|minor|mi)(?![a-z])/, "$1m");
  s = s.replace(/^([A-G][#b]?)(maj|major)$/, "$1");
  return s;
}

const infoCache = new Map<string, ChordInfo | null>();
export function chordInfo(raw: string): ChordInfo | null {
  const name = normalizeChordName(raw);
  if (infoCache.has(name)) return infoCache.get(name)!;
  const c = Chord.get(name);
  let res: ChordInfo | null = null;
  if (!c.empty && c.tonic && c.notes.length >= 2) {
    const root = c.tonic;
    const bass = c.bass || root;
    res = {
      name,
      root,
      bass,
      quality: c.type || "major",
      notes: c.notes,
      chroma: [...new Set(c.notes.map(pc))],
    };
  }
  infoCache.set(name, res);
  return res;
}

export const isValidChord = (name: string) => chordInfo(name) !== null;

// ---------------------------------------------------------------------------
// Voicing search (fretted instruments)

const MAX_FRET = 12;
const SPAN = 3; // highest fret - lowest fretted fret <= 3, i.e. a four-fret window

/** Assign fingers to a fret shape: a barre on the lowest fret if needed, then fret order. */
export function assignFingers(frets: number[]): { fingers: number[]; barre?: Barre } | null {
  const fretted = frets.map((f, s) => ({ f, s })).filter((x) => x.f > 0);
  const fingers = frets.map(() => 0);
  if (fretted.length === 0) return { fingers };
  const min = Math.min(...fretted.map((x) => x.f));
  const topSounding = Math.max(...frets.map((f, s) => (f >= 0 ? s : -1)));
  const minStrings = fretted.filter((x) => x.f === min).map((x) => x.s);
  // A small barre when the lowest fret covers the top strings (mini F, Dm7, ukulele Bb).
  // The covered strings must be neighbours: ukulele G (0232) is fingered 1-3-2, not barred.
  const contiguous = minStrings.length >= 2 && Math.max(...minStrings) - Math.min(...minStrings) + 1 === minStrings.length;
  const miniBarre = contiguous && minStrings.includes(topSounding) && fretted.length >= 3;
  if (fretted.length <= 4 && !miniBarre) {
    fretted
      .sort((a, b) => a.f - b.f || a.s - b.s)
      .forEach((x, i) => (fingers[x.s] = i + 1));
    // A finger can't sit lower than a lower-numbered finger's fret: fine by sort.
    return { fingers };
  }
  // Barre with the index finger on the lowest fret.
  const atMin = fretted.filter((x) => x.f === min).map((x) => x.s);
  const from = Math.min(...atMin);
  const to = Math.max(...frets.map((f, s) => (f > 0 ? s : -1)));
  for (let s = from; s <= to; s++) if (frets[s] < min) return null; // open/muted string under a barre
  const rest = fretted.filter((x) => x.f > min).sort((a, b) => a.f - b.f || a.s - b.s);
  if (rest.length > 3) return null;
  for (let s = from; s <= to; s++) if (frets[s] === min) fingers[s] = 1;
  rest.forEach((x, i) => (fingers[x.s] = i + 2));
  return { fingers, barre: atMin.length >= 2 ? { fret: min, from, to } : undefined };
}

function shapeKey(frets: number[]) {
  return frets.map((f) => (f < 0 ? "x" : f.toString(36))).join("");
}

/** Preferred well-known shapes, so the familiar chord comes first. */
const COMMON: Record<string, string[]> = {
  C: ["x32010"], A: ["x02220"], G: ["320003", "320033"], E: ["022100"], D: ["xx0232"],
  Am: ["x02210"], Em: ["022000"], Dm: ["xx0231"], F: ["133211", "xx3211"],
  A7: ["x02020"], B7: ["x21202"], C7: ["x32310"], D7: ["xx0212"], E7: ["020100"], G7: ["320001"],
  Am7: ["x02010"], Em7: ["022030"], Dm7: ["xx0211"], Cmaj7: ["x32000"], Fmaj7: ["xx3210"],
  Dsus4: ["xx0233"], Dsus2: ["xx0230"], Asus4: ["x02230"], Asus2: ["x02200"], Cadd9: ["x32033"],
  Bm: ["x24432"], "F#m": ["244222"], Bb: ["x13331"],
};
const COMMON_UKE: Record<string, string[]> = {
  C: ["0003"], G: ["0232"], F: ["2010"], Am: ["2000"], D: ["2220"], Em: ["0432"], A: ["2100"],
  E7: ["1202"], G7: ["0212"], C7: ["0001"], A7: ["0100"], Dm: ["2210"], Bb: ["3211"], E: ["4442"],
};

/** Shapes usually taught with a fingering the rule does not pick (G with ring, middle, pinky). */
const FINGER_OVERRIDE: Record<string, number[]> = {
  "320003": [3, 2, 0, 0, 0, 4],
  "320033": [2, 1, 0, 0, 3, 4],
};

const voicingCache = new Map<string, Voicing[]>();

export const asInstrument = (v: unknown): Instrument => (v === "ukulele" || v === "piano" ? v : "guitar");

export function voicings(rawName: string, inst: Instrument | null = "guitar", max = 6): Voicing[] {
  const instrument = asInstrument(inst);
  const info = chordInfo(rawName);
  if (!info) return [];
  const key = `${info.name}|${instrument}`;
  if (!voicingCache.has(key)) {
    voicingCache.set(key, instrument === "piano" ? pianoVoicings(info) : fretVoicings(info, instrument));
  }
  return voicingCache.get(key)!.slice(0, max);
}

export function bestVoicing(name: string, instrument: Instrument = "guitar"): Voicing | null {
  return voicings(name, instrument, 1)[0] ?? null;
}

function fretVoicings(info: ChordInfo, instrument: "guitar" | "ukulele"): Voicing[] {
  const tuning = TUNINGS[instrument];
  const n = tuning.length;
  const tones = new Set(info.chroma);
  const rootPc = pc(info.root);
  const bassPc = pc(info.bass);
  const fifthPc = (rootPc + 7) % 12;
  // Tones that must sound: all of them, but the fifth may be dropped from 4+ note chords.
  const required = info.chroma.filter((t) => !(info.chroma.length >= 4 && t === fifthPc && t !== bassPc));
  const minStrings = instrument === "guitar" ? 4 : 4;
  const common = (instrument === "guitar" ? COMMON : COMMON_UKE)[info.name] ?? [];
  const found = new Map<string, Voicing>();

  for (let w = 0; w <= MAX_FRET - SPAN; w++) {
    const options: number[][] = tuning.map((open) => {
      const o: number[] = [];
      if (instrument === "guitar") o.push(-1);
      if (tones.has(open % 12)) o.push(0);
      for (let f = Math.max(1, w); f <= w + SPAN; f++) if (tones.has((open + f) % 12)) o.push(f);
      return o;
    });
    const cur: number[] = new Array(n);
    const walk = (s: number) => {
      if (s === n) return consider(cur.slice());
      for (const f of options[s]) {
        cur[s] = f;
        walk(s + 1);
      }
    };
    const consider = (frets: number[]) => {
      const fretted = frets.filter((f) => f > 0);
      if (fretted.length && Math.max(...fretted) - Math.min(...fretted) > SPAN) return;
      // Only fully use this window if some note sits at its lowest fret (avoid duplicates).
      if (w > 0 && fretted.length && Math.min(...fretted) !== w) return;
      if (w > 0 && fretted.length === 0) return;
      const sounding = frets.map((f, s) => (f >= 0 ? s : -1)).filter((s) => s >= 0);
      if (sounding.length < minStrings) return;
      // No muted string between sounding strings.
      if (sounding[sounding.length - 1] - sounding[0] + 1 !== sounding.length) return;
      const midi = sounding.map((s) => tuning[s] + frets[s]);
      const pcs = new Set(midi.map((m) => m % 12));
      if (!required.every((t) => pcs.has(t))) return;
      if (instrument === "guitar") {
        const low = Math.min(...midi);
        if (low % 12 !== bassPc) return;
      }
      const k = shapeKey(frets);
      const fing = instrument === "guitar" && FINGER_OVERRIDE[k] ? { fingers: FINGER_OVERRIDE[k] } : assignFingers(frets);
      if (!fing) return;
      if (found.has(k)) return;
      found.set(k, {
        instrument,
        frets,
        fingers: fing.fingers,
        barre: fing.barre,
        midi: [...midi].sort((a, b) => a - b),
        label: "",
        difficulty: 0,
      });
    };
    walk(0);
  }

  const scored = [...found.values()].map((v) => {
    const fretted = v.frets.filter((f) => f > 0);
    const minF = fretted.length ? Math.min(...fretted) : 0;
    const maxF = fretted.length ? Math.max(...fretted) : 0;
    const fingersUsed = Math.max(0, ...v.fingers);
    const barreLen = v.barre ? v.barre.to - v.barre.from + 1 : 0;
    const sounding = v.frets.filter((f) => f >= 0).length;
    const isCommon = common.indexOf(shapeKey(v.frets));
    let cost = minF * 0.6 + (maxF - minF) * 1.2 + fingersUsed * 0.8 + barreLen * 0.5 - sounding * 0.7;
    // Doubled roots sound fuller.
    cost -= v.midi.filter((m) => m % 12 === rootPc).length * 0.4;
    if (isCommon >= 0) cost -= 20 - isCommon * 3;
    if (v.frets.some((f) => f === 0) && maxF > 4) cost += 1.5;
    const difficulty = Math.max(1, Math.min(5, Math.round(1 + barreLen / 2 + (maxF - minF) / 2 + (minF > 5 ? 1 : 0))));
    return { v: { ...v, difficulty, label: describe(v, instrument) }, cost };
  });
  scored.sort((a, b) => a.cost - b.cost);
  // Keep variety: drop shapes that differ from a better one by a single string.
  const out: Voicing[] = [];
  for (const { v } of scored) {
    const similar = out.some((o) => o.frets.filter((f, i) => f !== v.frets[i]).length <= 1);
    if (!similar) out.push(v);
    if (out.length >= 10) break;
  }
  return out;
}

function describe(v: Voicing, instrument: "guitar" | "ukulele"): string {
  const fretted = v.frets.filter((f) => f > 0);
  const minF = fretted.length ? Math.min(...fretted) : 0;
  const hasOpen = v.frets.some((f) => f === 0);
  const barreLen = v.barre ? v.barre.to - v.barre.from + 1 : 0;
  const sounding = v.frets.filter((f) => f >= 0).length;
  const n = TUNINGS[instrument].length;
  if (barreLen >= (instrument === "ukulele" ? 4 : 5)) return `Full barre, fret ${minF}`;
  if (barreLen >= 2) return minF <= 3 && sounding <= 4 ? "Mini barre" : `Barre at fret ${minF}`;
  if (hasOpen && minF <= 4) return sounding < n ? `Open, ${sounding} strings` : "Open";
  if (minF <= 3) return `${sounding}-string shape`;
  return `Up the neck, fret ${minF}`;
}

function pianoVoicings(info: ChordInfo): Voicing[] {
  const base = Note.midi(info.root + "3")!;
  const pcsUp = info.notes.map((n) => {
    let m = Note.midi(Note.pitchClass(n) + "3")!;
    while (m < base) m += 12;
    return m;
  });
  const sorted = [...new Set(pcsUp)].sort((a, b) => a - b);
  const bass = (Note.midi(info.bass + "2") as number);
  const inversions: Voicing[] = [];
  const labels = ["Root position", "First inversion", "Second inversion", "Third inversion"];
  let cur = sorted.slice();
  for (let i = 0; i < Math.min(sorted.length, 3); i++) {
    inversions.push({
      instrument: "piano",
      frets: [],
      fingers: [],
      midi: [bass, ...cur],
      label: labels[i],
      difficulty: 1 + i,
    });
    cur = [...cur.slice(1), cur[0] + 12];
  }
  return inversions;
}

// ---------------------------------------------------------------------------
// Progressions and scales

const ROMAN_RE = /^(b|#)?(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(.*)$/;

/** Turn roman numerals into chord names in a key. Minor keys ("Am") use natural-minor numerals. */
export function progression(key: string, romans: string[]): { roman: string; name: string }[] {
  const minor = /m$/.test(key) && !/maj/.test(key);
  const tonic = normalizeChordName(key).replace(/m$/, "");
  return romans.map((r0) => {
    const r = String(r0).trim().replace(/ø7?/g, "m7b5").replace(/°/g, "dim");
    const m = ROMAN_RE.exec(r);
    if (!m) return { roman: r0, name: "" };
    let [, acc = "", numeral, suffix] = m;
    // In a minor key, iii/VI/VII sit a semitone lower than in major.
    if (minor && !acc && /^(III|VI|VII|iii|vi|vii)$/.test(numeral)) acc = "b";
    const lower = numeral === numeral.toLowerCase();
    const fixed = acc + numeral.toUpperCase() + (lower && !/^(dim|m7b5|m)/.test(suffix) ? "m" : "") + suffix;
    const [name] = Progression.fromRomanNumerals(tonic, [fixed]);
    return { roman: r0, name: name && isValidChord(name) ? normalizeChordName(name) : "" };
  });
}

/** Parse pasted chords like "Am F C G" or "| Am | F | C G |". */
export function parseChordList(text: string): string[] {
  return String(text)
    .split(/[\s|,]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .filter((t) => isValidChord(t))
    .map(normalizeChordName);
}

export interface ScaleNote {
  string: number;
  fret: number;
  midi: number;
  degree: number; // 0 = root
  note: string;
}

export function scaleInfo(tonic: string, type: string) {
  const s = Scale.get(`${normalizeChordName(tonic).replace(/m$/, "")} ${type}`);
  if (s.empty) return null;
  return { name: s.name, notes: s.notes, chroma: s.notes.map(pc), type: s.type };
}

/**
 * Fretboard boxes ("positions"): walk the scale upward from each scale tone on the
 * lowest string, two notes per string for pentatonics, three for seven-note scales.
 */
export function scaleBoxes(tonic: string, type: string, instrument: "guitar" | "ukulele" = "guitar"): ScaleNote[][] {
  const info = scaleInfo(tonic, type);
  if (!info) return [];
  const tuning = TUNINGS[instrument];
  const per = info.chroma.length <= 6 ? 2 : 3;
  const rootPc = info.chroma[0];
  // Ascending scale MIDI notes across the range.
  const all: number[] = [];
  for (let m = tuning[0]; m <= tuning[0] + 40; m++) if (info.chroma.includes(m % 12)) all.push(m);
  // Start box 1 at the root on the lowest string (fret >= 1 for a movable box).
  let firstRootFret = (rootPc - (tuning[0] % 12) + 12) % 12;
  if (firstRootFret === 0) firstRootFret = 12;
  if (firstRootFret > 9) firstRootFret -= 12;
  const startIdx = all.findIndex((m) => m === tuning[0] + firstRootFret);
  const boxes: ScaleNote[][] = [];
  const count = info.chroma.length;
  for (let b = 0; b < Math.min(5, count); b++) {
    let idx = startIdx + b;
    if (idx < 0) continue;
    // Keep every box low on the neck: box 5 of A minor starts at fret 3, not 15.
    if (all[idx] - tuning[0] >= 12 && idx - count >= 0) idx -= count;
    const box: ScaleNote[] = [];
    let ok = true;
    for (let s = 0; s < tuning.length && ok; s++) {
      for (let k = 0; k < per; k++) {
        const m = all[idx++];
        if (m === undefined) {
          ok = false;
          break;
        }
        const fret = m - tuning[s];
        if (fret < 0 || fret > 17) {
          ok = false;
          break;
        }
        box.push({ string: s, fret, midi: m, degree: info.chroma.indexOf(m % 12), note: Note.pitchClass(Note.fromMidiSharps(m)) });
      }
      // The next string starts on the following scale tone: if it is reachable lower on the next
      // string, the walk already handles it because we index the ascending list.
    }
    if (ok) boxes.push(box);
  }
  return boxes;
}

export const midiToName = (m: number) => Note.fromMidiSharps(m);
export const midiToPc = (m: number) => Note.pitchClass(Note.fromMidiSharps(m));

/**
 * Guide fingers between two shapes, as string indexes of shape a: the same finger stays on the
 * same fret, either on the same string or sliding one string over (C to G: ring and middle).
 */
export function sharedFingers(a: Voicing, b: Voicing): number[] {
  return a.frets
    .map((f, s) => {
      if (f <= 0 || !a.fingers[s]) return -1;
      for (let t = Math.max(0, s - 1); t <= Math.min(b.frets.length - 1, s + 1); t++)
        if (b.frets[t] === f && b.fingers[t] === a.fingers[s]) return s;
      return -1;
    })
    .filter((s) => s >= 0);
}
