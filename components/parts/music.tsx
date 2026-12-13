"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { getEngine, startAudio } from "@/lib/audio/engine";
import { useAudioFrame, useEngineState, usePosition, useScreen } from "@/lib/client";
import { PianoRoll } from "./lane";
import { asInstrument, chordInfo, midiToPc, sharedFingers, STRING_NAMES, TUNINGS, voicings, type Instrument, type ScaleNote, type Voicing } from "@/lib/theory";

const QUALITY: Record<string, string> = {
  major: "major", minor: "minor", "dominant seventh": "seven", "minor seventh": "minor seven", "major seventh": "major seven",
  "suspended fourth": "sus four", "suspended second": "sus two", "half-diminished": "half diminished", diminished: "diminished",
};
export function spokenChord(name: string) {
  const i = chordInfo(name);
  if (!i) return name;
  const root = i.root.replace("#", " sharp").replace(/b$/, " flat");
  const q = QUALITY[i.quality] ?? i.quality;
  return `${root} ${q}${i.bass !== i.root ? ` over ${i.bass.replace("#", " sharp").replace(/b$/, " flat")}` : ""}`.trim();
}

/** Chord symbol typeset with real accidentals and raised extensions. */
export function ChordName({ name, className }: { name: string; className?: string }) {
  const m = /^([A-G])([#b]?)(.*?)(\/([A-G][#b]?))?$/.exec(name);
  if (!m) return <span className={className}>{name}</span>;
  const acc = (a: string) => (a === "#" ? "♯" : a === "b" ? "♭" : "");
  const [, root, a, rest, , bass] = m;
  const minor = rest.startsWith("m") && !rest.startsWith("maj") ? "m" : "";
  const ext = (minor ? rest.slice(1) : rest).replace(/b(\d)/g, "♭$1").replace(/#(\d)/g, "♯$1");
  return (
    <span className={`chordname ${className ?? ""}`}>
      {root}
      {a && <span className="acc">{acc(a)}</span>}
      {minor}
      {ext && <sup>{ext}</sup>}
      {bass && (
        <span className="slash">
          /{bass[0]}
          {acc(bass.slice(1))}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Chord diagram

export interface DiagramProps {
  chord: string;
  instrument?: Instrument;
  voicing?: number;
  lit?: boolean;
  compare?: string;
  caption?: string;
  size?: "sm" | "md" | "lg";
}

export function ChordDiagramView({ chord, instrument: rawInst, voicing = 0, lit, compare, caption, size }: DiagramProps) {
  const instrument = asInstrument(rawInst);
  const info = chordInfo(chord);
  const all = useMemo(() => (info ? voicings(info.name, instrument, 6) : []), [info?.name, instrument]);
  const v = all[Math.max(0, Math.min(all.length - 1, (voicing ?? 0) | 0))];
  const other = useMemo(() => (compare && instrument !== "piano" ? voicings(compare, instrument, 1)[0] : undefined), [compare, instrument]);
  const st = useEngineState();
  const pos = usePosition(st.playing);
  const playingNow = st.playing && pos && !pos.countIn && pos.chordName === info?.name;
  const [tap, setTap] = useState(0);
  if (!info || !v) return <div className="diagram diagram-bad">Unknown chord “{chord}”</div>;
  const shared = other ? sharedFingers(v, other) : [];
  const onTap = async () => {
    const e = await startAudio();
    e.strumNow(info.name, instrument, instrument === "piano" ? undefined : v.frets);
    setTap((t) => t + 1);
  };
  const desc = `${spokenChord(info.name)}, ${v.label.toLowerCase()}${instrument !== "piano" ? `, frets ${v.frets.map((f) => (f < 0 ? "x" : f)).join(" ")}` : ""}`;
  return (
    <figure
      className={`diagram size-${size ?? "md"} ${lit ? "is-lit" : ""} ${playingNow ? "is-playing" : ""}`}
      data-chord={info.name}
    >
      <button className="diagram-hit" onClick={onTap} aria-label={`${desc}. Play`}>
        <figcaption className="diagram-head">
          <ChordName name={info.name} />
          <span className="diagram-notes">{info.notes.join(" ")}</span>
        </figcaption>
        {instrument === "piano" ? (
          <KeysSvg lit={v.midi} root={info.root} compact />
        ) : (
          <ChordSvg v={v} instrument={instrument} rootPc={info.chroma[0]} shared={shared} key={tap} />
        )}
        {caption && caption.trim().toLowerCase() !== v.label.toLowerCase() && <span className="diagram-role">{caption}</span>}
        <span className="diagram-caption">{v.label}</span>
      </button>
      {lit && <span className="lit-ring" aria-hidden />}
    </figure>
  );
}

/** One colour per string, high string first: the stones of the flowing tab, the pick grid, the home page. */
export const STONE = ["#f4c95d", "#f08a4b", "#e5607a", "#a685ea", "#4cc0b0", "#5fa8f0"];

/** Scale degrees on the neck: the root in brass, every other degree its own colour, the same on every box. */
const DEG_COLOR = ["#e6aa45", "#e5607a", "#a685ea", "#4cc0b0", "#5fa8f0", "#9fd16b", "#f08a4b"];

/** Just the chart of a chord's first shape, for places that bring their own card. */
export function ChordChart({ chord, instrument }: { chord: string; instrument: "guitar" | "ukulele" }) {
  const info = chordInfo(chord);
  const v = useMemo(() => (info ? voicings(info.name, instrument, 1)[0] : undefined), [info?.name, instrument]);
  if (!info || !v) return null;
  return <ChordSvg v={v} instrument={instrument} rootPc={info.chroma[0]} shared={[]} />;
}

function ChordSvg({ v, instrument, rootPc, shared }: { v: Voicing; instrument: "guitar" | "ukulele"; rootPc: number; shared: number[] }) {
  const tuning = TUNINGS[instrument];
  const n = tuning.length;
  const fretted = v.frets.filter((f) => f > 0);
  const maxF = fretted.length ? Math.max(...fretted) : 0;
  const minF = fretted.length ? Math.min(...fretted) : 0;
  const base = maxF > 4 ? minF : 1;
  const rows = Math.max(4, maxF - base + 1);
  const sx = 17;
  const fy = 21;
  const left = 22;
  const top = 26;
  const w = left + sx * (n - 1) + 16;
  const h = top + fy * rows + 12;
  const x = (s: number) => left + s * sx;
  const y = (f: number) => top + (f - base + 0.5) * fy;
  return (
    <svg className="chord-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-hidden>
      {/* frets */}
      {Array.from({ length: rows + 1 }, (_, i) => (
        <line key={`f${i}`} x1={x(0)} x2={x(n - 1)} y1={top + i * fy} y2={top + i * fy} className={i === 0 && base === 1 ? "nut" : "fretline"} />
      ))}
      {/* strings, thicker for the low ones */}
      {tuning.map((_, s) => (
        <line key={`s${s}`} x1={x(s)} x2={x(s)} y1={top} y2={top + rows * fy} className="stringline" strokeWidth={instrument === "guitar" ? 1.6 - s * 0.16 : 1.1} />
      ))}
      {base > 1 && (
        <text x={left - 9} y={y(base) + 4} className="basefret" textAnchor="end">
          {base}
        </text>
      )}
      {/* open and muted markers */}
      {v.frets.map((f, s) =>
        f === 0 ? (
          <circle key={`o${s}`} cx={x(s)} cy={top - 11} r={4.2} className={(tuning[s] % 12) === rootPc ? "open root" : "open"} />
        ) : f < 0 ? (
          <g key={`x${s}`} className="muted" transform={`translate(${x(s)},${top - 11})`}>
            <line x1={-3.6} y1={-3.6} x2={3.6} y2={3.6} />
            <line x1={-3.6} y1={3.6} x2={3.6} y2={-3.6} />
          </g>
        ) : null,
      )}
      {/* barre */}
      {v.barre && (
        <rect
          x={x(v.barre.from) - 7.5}
          y={y(v.barre.fret) - 7.5}
          width={x(v.barre.to) - x(v.barre.from) + 15}
          height={15}
          rx={7.5}
          className="barre"
        />
      )}
      {/* finger dots */}
      {v.frets.map((f, s) => {
        if (f <= 0) return null;
        const isRoot = (tuning[s] + f) % 12 === rootPc;
        const onBarre = v.barre && f === v.barre.fret && s >= v.barre.from && s <= v.barre.to && v.fingers[s] === 1;
        const isShared = shared.includes(s);
        if (onBarre && !isRoot && s !== v.barre!.from && !isShared) return null;
        return (
          <g key={`d${s}`} className={`dot ${isRoot ? "root" : ""} ${isShared ? "shared" : ""}`} style={{ ["--i" as string]: s }}>
            {isShared && <circle cx={x(s)} cy={y(f)} r={10.5} className="shared-ring" />}
            <circle cx={x(s)} cy={y(f)} r={7.5} />
            {v.fingers[s] > 0 && (
              <text x={x(s)} y={y(f) + 3.4} textAnchor="middle">
                {v.fingers[s]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Keyboard

const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(m % 12);
/** Where key m sits on a keyboard from lo to hi drawn with white keys ww wide (null if off the keyboard). */
export function keyLayout(lo: number, hi: number, ww: number) {
  const whites: number[] = [];
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites.push(m);
  const keyX = (m: number) => {
    if (m < lo || m > hi) return null;
    return isBlack(m) ? { x: whites.indexOf(m - 1) * ww + ww * 0.66, w: ww * 0.66 } : { x: whites.indexOf(m) * ww, w: ww };
  };
  return { whites, keyX, width: whites.length * ww };
}

export function KeysSvg({ lit, root, compact, from, to, onKey, active }: { lit: number[]; root?: string; compact?: boolean; from?: number; to?: number; onKey?: (m: number) => void; active?: number[] }) {
  const lo = from ?? Math.min(...lit, 60) - ((Math.min(...lit, 60) % 12) === 0 ? 0 : (Math.min(...lit, 60) % 12));
  const hi = to ?? Math.max(lo + (compact ? 23 : 35), Math.max(...lit, 0));
  const ww = compact ? 11 : 22;
  const { whites } = keyLayout(lo, hi, ww);
  const wh = compact ? 52 : 110;
  const rootPc = root ? (chordInfo(root)?.chroma[0] ?? -1) : -1;
  const litSet = new Set(lit);
  const act = new Set(active ?? []);
  const xOf = (m: number) => whites.indexOf(m) * ww;
  return (
    <svg className={`keys-svg ${compact ? "compact" : ""}`} viewBox={`0 0 ${whites.length * ww} ${wh + 2}`} role={onKey ? undefined : "img"} aria-hidden={!onKey}>
      {whites.map((m) => (
        <rect
          key={m}
          x={xOf(m) + 0.5}
          y={0.5}
          width={ww - 1}
          height={wh}
          rx={compact ? 1.5 : 3}
          className={`wkey ${litSet.has(m) ? "lit" : ""} ${m % 12 === rootPc && litSet.has(m) ? "root" : ""} ${act.has(m) ? "active" : ""}`}
          onClick={onKey ? () => onKey(m) : undefined}
        />
      ))}
      {Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
        .filter(isBlack)
        .map((m) => (
          <rect
            key={m}
            x={xOf(m - 1) + ww * 0.66}
            y={0.5}
            width={ww * 0.66}
            height={wh * 0.62}
            rx={compact ? 1 : 2}
            className={`bkey ${litSet.has(m) ? "lit" : ""} ${m % 12 === rootPc && litSet.has(m) ? "root" : ""} ${act.has(m) ? "active" : ""}`}
            onClick={onKey ? () => onKey(m) : undefined}
          />
        ))}
      {!compact &&
        whites
          .filter((m) => m % 12 === 0)
          .map((m) => (
            <text key={`c${m}`} x={xOf(m) + ww / 2} y={wh - 8} textAnchor="middle" className="keylabel">
              C{Math.floor(m / 12) - 1}
            </text>
          ))}
    </svg>
  );
}

const pianoVoicing = (name: string) => voicings(name, "piano", 1)[0]?.midi.slice(1) ?? [];

export function KeyboardView({ chord, scale, follow = true, octaves = 2 }: { chord?: string; scale?: { notes?: string[]; tonic?: string; name?: string } | null; follow?: boolean; octaves?: number }) {
  const st = useEngineState();
  const pos = usePosition(st.playing && follow);
  const current = follow && st.playing && pos && !pos.countIn ? pos.chordName : "";
  const shown = current || chord || "";
  const info = shown ? chordInfo(shown) : null;
  const v = info ? voicings(info.name, "piano", 1)[0] : null;
  let lit: number[] = v ? v.midi.slice(1) : [];
  let root = info?.root;
  if (!info && scale?.notes?.length) {
    const pcs = scale.notes.map((n) => chordInfo(n)?.chroma[0] ?? -1);
    lit = [];
    for (let m = 48; m < 48 + 12 * octaves; m++) if (pcs.includes(m % 12)) lit.push(m);
    root = scale.notes[0];
  }
  const [pressed, setPressed] = useState<number[]>([]);
  const onKey = async (m: number) => {
    const e = await startAudio();
    e.notesNow([m], "piano");
    setPressed([m]);
    setTimeout(() => setPressed([]), 260);
  };
  const lo = 48;
  const hi = 48 + 12 * Math.max(1, Math.min(3, octaves));
  const layout = useMemo(() => keyLayout(lo, hi, 22), [hi]);
  const { reducedMotion } = useScreen();
  const rolling = follow && st.playing && st.mode !== "scale" && st.mode !== "metronome" && !reducedMotion;
  return (
    <div className={`keyboard ${rolling ? "is-rolling" : ""}`} aria-label={info ? `Piano, ${spokenChord(info.name)}: ${info.notes.join(", ")}` : scale?.name ? `Piano, ${scale.name}` : "Piano"}>
      {info && (
        <div className="keyboard-head">
          <ChordName name={info.name} />
          <span className="diagram-notes">{info.notes.join(" ")}</span>
          {current && <span className="live-dot" aria-hidden />}
        </div>
      )}
      {rolling && <PianoRoll keyX={layout.keyX} width={layout.width} voicing={pianoVoicing} />}
      <KeysSvg lit={lit} root={root} from={lo} to={hi} onKey={onKey} active={pressed} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fretboard

interface ScaleData {
  name?: string;
  notes?: string[];
  boxes?: ScaleNote[][];
}

const INLAYS = [3, 5, 7, 9, 15, 17];

export function FretboardView({
  scale,
  box,
  setBox,
  instrument: rawInst,
  labels: rawLabels,
  chord,
}: {
  scale?: ScaleData | null;
  box: number;
  setBox: (n: number) => void;
  instrument?: "guitar" | "ukulele";
  labels?: "degrees" | "notes" | "none";
  chord?: string;
}) {
  const instrument = rawInst === "ukulele" ? "ukulele" : "guitar";
  const labels = rawLabels ?? "degrees";
  const tuning = TUNINGS[instrument];
  const names = STRING_NAMES[instrument];
  const n = tuning.length;
  const boxes = scale?.boxes ?? [];
  const sel = box >= 1 && box <= boxes.length ? boxes[box - 1] : null;
  const chordV = chord ? voicings(chord, instrument, 1)[0] : null;
  const chordRoot = chord ? chordInfo(chord)?.chroma[0] : undefined;
  // Visible window: around the selected box, or the first 15 frets.
  // on a narrow screen the neck scrolls sideways: bring the chosen box into the middle
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || el.scrollWidth <= el.clientWidth + 4) return;
    const r = el.getBoundingClientRect();
    const xs = [...el.querySelectorAll(".ndot.sel")].map((d) => {
      const b = d.getBoundingClientRect();
      return b.left + b.width / 2 - r.left + el.scrollLeft;
    });
    if (xs.length) el.scrollTo({ left: (Math.min(...xs) + Math.max(...xs)) / 2 - el.clientWidth / 2 });
  }, [box, scale?.name]);
  const span = sel ? sel.map((x) => x.fret) : chordV ? chordV.frets.filter((f) => f >= 0) : [0, 12];
  const first = sel || chordV ? Math.max(0, Math.min(...span) - 1) : 0;
  const last = sel || chordV ? Math.max(first + 6, Math.max(...span) + 1) : 12; // the note map: the twelve frets before the octave
  // Real fret spacing (rule of 17.817), normalised to the window.
  const scaleLen = 1000;
  const fx = (f: number) => scaleLen * (1 - Math.pow(2, -f / 12));
  const x0 = fx(first);
  const x1 = fx(last);
  const W = 860;
  const left = 34;
  const X = (f: number) => left + ((fx(f) - x0) / (x1 - x0)) * (W - left - 16);
  const noteX = (f: number) => (f === 0 ? left - 16 : (X(f - 1) + X(f)) / 2);
  const rowH = instrument === "guitar" ? 30 : 36;
  const top = 18;
  const H = top + rowH * (n - 1) + 34;
  const Y = (s: number) => top + (n - 1 - s) * rowH; // high string on top, like tab

  const st = useEngineState();
  const playing = st.playing && st.mode === "scale" && st.source === "fretboard";
  const pos = usePosition(playing);
  const sounding = playing && pos && !pos.countIn ? Number(pos.token) : -1;
  const sweep = useRef<SVGLineElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  // when each note last sounded, for the fading trail behind the run
  const heat = useRef(new Map<number, number>());
  useAudioFrame((now) => {
    const p = getEngine()?.position();
    if (!p || p.countIn) return;
    const m = Number(p.token);
    heat.current.set(m, p.time);
    svg.current?.querySelectorAll<SVGGElement>(".ndot.sel").forEach((g) => {
      const t = heat.current.get(Number(g.dataset.m));
      g.style.setProperty("--heat", t === undefined ? "0" : Math.exp(-Math.max(0, now - t) / 0.7).toFixed(3));
    });
    const note = sel?.find((x) => x.midi === m);
    if (!note || !sweep.current) return;
    sweep.current.setAttribute("x1", String(noteX(note.fret)));
    sweep.current.setAttribute("x2", String(noteX(note.fret)));
    const k = Math.max(0, Math.min(1, (now - p.time) / Math.max(0.05, p.dur * 2)));
    sweep.current.style.opacity = String(0.85 * (1 - k));
  }, playing);
  useEffect(() => {
    if (playing) return;
    heat.current.clear();
    svg.current?.querySelectorAll<SVGGElement>(".ndot.sel").forEach((g) => g.style.setProperty("--heat", "0"));
  }, [playing]);
  // the note that comes next, so the eye can travel there before it sounds
  const sch = playing ? getEngine()?.scheduler : null;
  const toks = sch?.spec.tokens ?? [];
  const ci = sch ? Math.max(0, Math.round(sch.spec.countInBars)) * sch.spec.beatsPerBar * sch.slotsPerBeat : 0;
  const runIdx = pos && toks.length ? (pos.countIn ? -1 : (((pos.seq - ci) % toks.length) + toks.length) % toks.length) : -2;
  const nextMidi = runIdx === -2 ? -1 : Number(toks[(runIdx + 1) % toks.length]);
  const curDot = sel?.find((x) => x.midi === sounding);
  const nextDot = sel?.find((x) => x.midi === nextMidi);

  const playBox = async () => {
    if (!sel) return;
    const e = await startAudio();
    if (playing) return e.stop();
    const up = sel.map((x) => x.midi);
    const run = [...up, ...up.slice(0, -1).reverse().slice(0, -1)];
    await e.play({ notes: run, instrument, mode: "scale", countIn: 1, loop: true, source: "fretboard", metronome: st.metronome });
  };

  const dots: { s: number; f: number; m: number; deg: number; note: string; kind: "sel" | "other" | "chord" }[] = [];
  if (chordV) {
    chordV.frets.forEach((f, s) => f >= 0 && dots.push({ s, f, m: tuning[s] + f, deg: (tuning[s] + f) % 12 === chordRoot ? 0 : 1, note: midiToPc(tuning[s] + f), kind: "chord" }));
  } else if (!boxes.length) {
    // no scale and no chord: a map of the natural notes, each letter its own colour (where is every C?)
    const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
    tuning.forEach((open, si) => {
      for (let f = first; f <= Math.min(last, 12); f++) {
        const note = midiToPc(open + f);
        const deg = LETTERS.indexOf(note);
        if (deg >= 0) dots.push({ s: si, f, m: open + f, deg, note, kind: "sel" });
      }
    });
  } else {
    const seen = new Set<string>();
    sel?.forEach((x) => {
      seen.add(`${x.string}:${x.fret}`);
      dots.push({ s: x.string, f: x.fret, m: x.midi, deg: x.degree, note: x.note, kind: "sel" });
    });
    boxes.forEach((b) =>
      b.forEach((x) => {
        const k = `${x.string}:${x.fret}`;
        if (seen.has(k) || x.fret < first || x.fret > last) return;
        seen.add(k);
        dots.push({ s: x.string, f: x.fret, m: x.midi, deg: x.degree, note: x.note, kind: "other" });
      }),
    );
  }
  const DEG = ["R", "2", "3", "4", "5", "6", "7"];
  const degLabel = (d: number, note: string) => {
    if (labels === "none") return "";
    if (labels === "notes" || (!boxes.length && !chordV)) return note.replace("#", "♯");
    if (d === 0) return "R";
    if (!scale?.notes) return "";
    // Interval names from the scale's own spelling.
    const rootPc = chordInfo(scale.notes[0])?.chroma[0] ?? 0;
    const pc = chordInfo(scale.notes[d])?.chroma[0] ?? 0;
    const semis = (pc - rootPc + 12) % 12;
    return ["R", "♭2", "2", "♭3", "3", "4", "♭5", "5", "♭6", "6", "♭7", "7"][semis] ?? DEG[d];
  };

  return (
    <div className="fretboard">
      <div className="fretboard-bar">
        {boxes.length > 0 && (
          <div className="seg" role="radiogroup" aria-label="Scale box">
            {boxes.map((_, i) => (
              <button key={i} role="radio" aria-checked={box === i + 1} className={box === i + 1 ? "on" : ""} onClick={() => setBox(i + 1)}>
                Box {i + 1}
              </button>
            ))}
            <button role="radio" aria-checked={!sel} className={!sel ? "on" : ""} onClick={() => setBox(0)}>
              All
            </button>
          </div>
        )}
        {sel && (
          <button className={`btn ${playing ? "btn-stop" : "btn-primary"}`} onClick={playBox} aria-label={playing ? "Stop playing the box" : `Play box ${box}`}>
            {playing ? <StopIcon /> : <PlayIcon />} {playing ? "Stop" : "Play the box"}
          </button>
        )}
      </div>
      <div className="fretboard-scroll" ref={scroller}>
        <svg ref={svg} data-level className={`neck ${playing ? "is-playing" : ""}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${scale?.name ?? chord ?? "Fretboard"}${sel ? `, box ${box}, frets ${Math.min(...span)} to ${Math.max(...span)}` : ""}`}>
          <defs>
            <linearGradient id="rosewood" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="rw-a" />
              <stop offset="0.5" className="rw-b" />
              <stop offset="1" className="rw-a" />
            </linearGradient>
            <radialGradient id="pearl" cx="0.35" cy="0.35" r="0.8">
              <stop offset="0" stopColor="#fbf7ee" />
              <stop offset="0.6" stopColor="#ddd3c0" />
              <stop offset="1" stopColor="#b9c7cc" />
            </radialGradient>
          </defs>
          <rect x={first === 0 ? left : left - 4} y={top - 12} width={W - left - 12} height={rowH * (n - 1) + 24} rx={3} fill="url(#rosewood)" className="neck-wood" />
          {/* inlays */}
          {INLAYS.filter((f) => f > first && f <= last).map((f) => (
            <circle key={`in${f}`} cx={(X(f - 1) + X(f)) / 2} cy={top + (rowH * (n - 1)) / 2} r={6} fill="url(#pearl)" className="inlay" />
          ))}
          {12 > first && 12 <= last && (
            <>
              <circle cx={(X(11) + X(12)) / 2} cy={top + rowH * (n - 1) * 0.25} r={6} fill="url(#pearl)" className="inlay" />
              <circle cx={(X(11) + X(12)) / 2} cy={top + rowH * (n - 1) * 0.75} r={6} fill="url(#pearl)" className="inlay" />
            </>
          )}
          {/* frets */}
          {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((f) => (
            <line key={`fr${f}`} x1={X(f)} x2={X(f)} y1={top - 12} y2={top + rowH * (n - 1) + 12} className={f === 0 ? "neck-nut" : "neck-fret"} />
          ))}
          {/* strings */}
          {tuning.map((_, s) => (
            <line key={`st${s}`} x1={left - 6} x2={W - 12} y1={Y(s)} y2={Y(s)} className={`neck-string ${curDot?.string === s ? "ringing" : ""}`} strokeWidth={instrument === "guitar" ? 0.9 + (5 - s) * 0.32 : 1.2} />
          ))}
          {names.map((nm, s) => (
            <text key={`nm${s}`} x={4} y={Y(s) + 4} className="neck-label" textAnchor="start">
              {nm}
            </text>
          ))}
          {/* fret numbers */}
          {Array.from({ length: last - first }, (_, i) => first + i + 1).map((f) =>
            INLAYS.includes(f) || f === 12 || f === first + 1 ? (
              <text key={`fn${f}`} x={(X(f - 1) + X(f)) / 2} y={H - 4} textAnchor="middle" className="neck-fretnum">
                {f}
              </text>
            ) : null,
          )}
          {curDot && nextDot && (
            <line
              key={`link${pos?.seq}`}
              className="neck-link"
              x1={noteX(curDot.fret)}
              y1={Y(curDot.string)}
              x2={noteX(nextDot.fret)}
              y2={Y(nextDot.string)}
              style={{
                ["--dur" as string]: `${Math.max(0.12, (pos?.dur ?? 0.3) * 0.9)}s`,
                ["--len" as string]: `${Math.hypot(noteX(nextDot.fret) - noteX(curDot.fret), Y(nextDot.string) - Y(curDot.string)).toFixed(1)}px`,
              }}
            />
          )}
          <line ref={sweep} y1={top - 12} y2={top + rowH * (n - 1) + 12} className="neck-sweep" style={{ opacity: 0 }} />
          {/* notes */}
          {dots
            .sort((a, b) => (a.kind === "other" ? -1 : 1) - (b.kind === "other" ? -1 : 1))
            .map((d) => (
              <g
                key={`${d.kind}${d.s}:${d.f}`}
                className={`ndot ${d.kind} ${d.deg === 0 ? "root" : ""} ${sounding === d.m && d.kind === "sel" ? "sounding" : ""} ${nextMidi === d.m && d.kind === "sel" ? "next" : ""}`}
                data-m={d.m}
                style={d.kind === "sel" ? { ["--c" as string]: DEG_COLOR[d.deg % DEG_COLOR.length] } : undefined}
                transform={`translate(${noteX(d.f)},${Y(d.s)})`}
              >
                {d.kind === "sel" && <circle className="halo" r={17} />}
                {d.kind === "sel" && nextMidi === d.m && <circle className="ring" r={15} />}
                <circle className="dot" r={d.kind === "other" ? 7 : 12} />
                {d.kind !== "other" && (
                  <text y={3.8} textAnchor="middle">
                    {d.kind === "chord" ? "" : degLabel(d.deg, d.note)}
                  </text>
                )}
              </g>
            ))}
        </svg>
      </div>
    </div>
  );
}

export function PlayIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
    </svg>
  );
}
export function StopIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor" />
    </svg>
  );
}

export function useChanged(statementId?: string) {
  const { changed } = useScreen();
  return !!statementId && changed.has(statementId);
}
