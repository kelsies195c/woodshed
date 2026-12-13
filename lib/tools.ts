// The Query/Mutation tools a screen can call. All run in the browser; none calls the model.
import { getEngine, startAudio, type PlaySpec } from "./audio/engine";
import { readChord, readPitch, SILENT_PITCH } from "./listen";
import { browserKV, logSession, savePin, summarize, type KV } from "./practice";
import { chordInfo, parseChordList, progression, scaleBoxes, scaleInfo, voicings, type Instrument } from "./theory";

export const TOOL_SPECS = [
  { name: "theory.chord", description: "Spell a chord and its most common shape. Args {name, instrument}. Returns {name, valid, notes[], root, shape{frets[], fingers[], label}}" },
  { name: "theory.voicings", description: "Playable shapes for a chord, easiest familiar first. Args {name, instrument, max}. Returns {chord, list[{index, chord, label, difficulty, frets[]}]}. Show them with @Each(v.list, \"o\", ChordDiagram(o.chord, \"guitar\", o.index, false, null, o.label))" },
  { name: "theory.scale", description: "A scale and its fretboard boxes. Match the key: major keys take major pentatonic or major, minor keys minor pentatonic, blues or natural minor. Args {tonic, type ('minor pentatonic', 'major', 'blues', 'dorian'...), instrument}. Returns {name, notes[], boxes[[{string, fret, midi, degree, note}]]}" },
  { name: "theory.progression", description: "Chords for roman numerals in a key, or pasted chord names. Args {key, roman[]} or {chords: 'Am F C G'}. Returns {key, chords[{name, roman}], names[]}" },
  { name: "mic.pitch", description: "Live microphone pitch for a tuner. Args {instrument}. Use a refresh of 0.1. Returns {listening, hz, note, octave, cents, string, stringCents}" },
  { name: "mic.chord", description: "Does the microphone hear the target chord? Args {target}. Use a refresh of 0.25. Returns {listening, target, match, score, heard, chroma[12]}" },
  { name: "practice.log", description: "The practice log. Returns {streakDays, minutesToday, minutesWeek, bestBpm, sessions, week[{label, minutes, today}]}" },
  { name: "audio.play", description: "Mutation. Play chords with a pattern: {chords[] | progression.chords, instrument, pattern, bpm, beats, swing (0-1), countIn, loop}. Toggles: running it while it plays stops it." },
  { name: "audio.stop", description: "Mutation. Stop playback." },
  { name: "log.session", description: "Mutation. Log practice: {title, bpm, minutes?}. Minutes default to time actually played on this screen." },
  { name: "pin.save", description: "Mutation. Pin this screen to My practice: {title}." },
];

export interface ToolHost {
  kv?: KV;
  /** Current program text and state, for pins. */
  snapshot: () => { program: string; state: Record<string, unknown>; title: string };
  /** Minutes actually played on this screen (for log.session). */
  practicedMinutes: () => number;
  onPinned?: (title: string) => void;
  onLogged?: () => void;
}

const inst = (v: unknown): Instrument => (v === "ukulele" || v === "piano" ? v : "guitar");
const asList = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : (x as any)?.name)).filter(Boolean) : typeof v === "string" ? parseChordList(v) : [];

export function createTools(host: ToolHost) {
  const kv = host.kv ?? browserKV();
  let lastPlayKey = "";
  return {
    "theory.chord": async (a: any) => {
      const info = chordInfo(a?.name);
      const v = info ? voicings(info.name, inst(a?.instrument), 1)[0] : null;
      return {
        name: info?.name ?? String(a?.name ?? ""),
        valid: !!info,
        notes: info?.notes ?? [],
        root: info?.root ?? "",
        shape: v ? { frets: v.frets, fingers: v.fingers, label: v.label } : null,
      };
    },
    "theory.voicings": async (a: any) => {
      const info = chordInfo(a?.name);
      const list = info ? voicings(info.name, inst(a?.instrument), Math.min(6, Number(a?.max) || 4)) : [];
      return { chord: info?.name ?? "", list: list.map((v, index) => ({ index, chord: info!.name, name: info!.name, label: v.label, difficulty: v.difficulty, frets: v.frets })) };
    },
    "theory.scale": async (a: any) => {
      const s = scaleInfo(String(a?.tonic ?? "A"), String(a?.type ?? "minor pentatonic"));
      if (!s) return { name: "", notes: [], boxes: [] };
      const i = inst(a?.instrument);
      return { name: s.name, notes: s.notes, tonic: s.notes[0], boxes: i === "piano" ? [] : scaleBoxes(s.notes[0], s.type, i) };
    },
    "theory.progression": async (a: any) => {
      let chords: { name: string; roman: string }[];
      if (a?.chords) chords = asList(a.chords).map((name) => ({ name, roman: "" }));
      else chords = progression(String(a?.key ?? "C"), Array.isArray(a?.roman) ? a.roman : String(a?.roman ?? "").split(/[\s,|-]+/).filter(Boolean)).filter((c) => c.name);
      return { key: a?.key ?? "", chords, names: chords.map((c) => c.name) };
    },
    "mic.pitch": async (a: any) => readPitch(inst(a?.instrument)) ?? SILENT_PITCH,
    "mic.chord": async (a: any) => readChord(String(a?.target ?? ""), true),
    "practice.log": async () => summarize(kv),
    "audio.play": async (a: any) => {
      const spec: PlaySpec = {
        chords: asList(a?.chords ?? a?.progression),
        instrument: inst(a?.instrument),
        pattern: a?.pattern,
        bpm: a?.bpm,
        beats: a?.beats,
        swing: a?.swing,
        countIn: a?.countIn,
        loop: a?.loop,
        source: a?.source ?? "button",
        notes: Array.isArray(a?.notes) ? a.notes.map(Number) : undefined,
      };
      const key = JSON.stringify([spec.chords, spec.pattern, spec.notes]);
      const e = getEngine();
      if (e?.state.playing && key === lastPlayKey) {
        e.stop();
        return { playing: false };
      }
      lastPlayKey = key;
      const eng = await startAudio();
      await eng.play(spec);
      return { playing: true };
    },
    "audio.stop": async () => {
      getEngine()?.stop();
      return { playing: false };
    },
    "log.session": async (a: any) => {
      const minutes = a?.minutes != null ? Number(a.minutes) : host.practicedMinutes();
      const s = logSession(kv, { title: a?.title ?? host.snapshot().title, bpm: a?.bpm ?? getEngine()?.state.bpm ?? 0, minutes });
      host.onLogged?.();
      return { logged: true, minutes: s.minutes, ...summarize(kv) };
    },
    "pin.save": async (a: any) => {
      const snap = host.snapshot();
      const p = savePin(kv, { title: String(a?.title ?? snap.title), program: snap.program, state: snap.state });
      host.onPinned?.(p.title);
      return { pinned: true, id: p.id, title: p.title };
    },
  };
}
