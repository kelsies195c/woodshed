"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { startAudio } from "@/lib/audio/engine";
import { useScreen } from "@/lib/client";
import { demoOn, micState, startMic, stopMic, subscribeMic, type ChordReading, type PitchReading } from "@/lib/listen";
import { asInstrument, chordInfo, type Instrument, STRING_NAMES, TUNINGS } from "@/lib/theory";
import { ChordDiagramView, spokenChord, STONE } from "./music";

export function useMic() {
  const state = useSyncExternalStore(subscribeMic, micState, () => "off");
  const demo = useSyncExternalStore(subscribeMic, demoOn, () => false);
  const [err, setErr] = useState("");
  const start = async () => {
    setErr("");
    try {
      const e = await startAudio();
      await startMic(e.ctx as AudioContext);
    } catch (x) {
      setErr(
        (x as Error)?.name === "NotAllowedError"
          ? "Microphone blocked. Allow it in the address bar, or turn on the demo player above the screen."
          : "No microphone found. Turn on the demo player above the screen to try it without one.",
      );
    }
  };
  return { on: state === "on", start, stop: stopMic, err, demo };
}

export function MicButton({ mic }: { mic: ReturnType<typeof useMic> }) {
  return (
    <>
      <button className={`btn ${mic.on ? "" : "btn-primary"} micbtn`} onClick={mic.on ? mic.stop : mic.start} aria-pressed={mic.on}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
          <rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" fill="currentColor" />
          <path d="M3 8a5 5 0 0 0 10 0M8 13v2" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
        </svg>
        {mic.on ? "Stop listening" : mic.demo ? "Start the demo player" : "Start listening"}
      </button>
      {mic.err && (
        <p className="part-error" role="alert">
          {mic.err}
        </p>
      )}
    </>
  );
}

export function TunerView({ pitch, instrument: rawInstrument }: { pitch: Partial<PitchReading> | null; instrument?: Instrument }) {
  const instrument = asInstrument(rawInstrument);
  const mic = useMic();
  const inst = instrument === "piano" ? "guitar" : instrument;
  const p = mic.on ? pitch : null;
  const has = !!p?.note;
  const cents = has ? (p!.stringCents ?? 0) : 0;
  const inTune = has && Math.abs(cents) <= 5;
  const angle = Math.max(-50, Math.min(50, cents)) * 1.1;
  const names = STRING_NAMES[inst];
  const strings = TUNINGS[inst].map((m, i) => ({ m, label: names[i], full: ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][m % 12] + (Math.floor(m / 12) - 1) }));
  return (
    <div className={`tuner ${inTune ? "intune" : ""}`}>
      <div className="tuner-dial" aria-hidden>
        <svg viewBox="0 0 200 112">
          {Array.from({ length: 21 }, (_, i) => {
            const a = ((i - 10) * 5 * 1.1 * Math.PI) / 180;
            const r1 = i % 5 === 0 ? 74 : 80;
            return <line key={i} x1={100 + Math.sin(a) * r1} y1={104 - Math.cos(a) * r1} x2={100 + Math.sin(a) * 88} y2={104 - Math.cos(a) * 88} className={i === 10 ? "tick center" : "tick"} />;
          })}
          <path d="M 94.6 17.3 A 88 88 0 0 1 105.4 17.3" className="zone" />
          <text x="22" y="108" className="tuner-side">♭</text>
          <text x="178" y="108" className="tuner-side" textAnchor="end">♯</text>
          <g style={{ transform: `rotate(${angle}deg)`, transformOrigin: "100px 104px" }} className="needle">
            <line x1="100" y1="104" x2="100" y2="26" />
            <circle cx="100" cy="104" r="5" />
          </g>
        </svg>
      </div>
      <div className="tuner-read" aria-live="polite">
        <span className="tuner-note">{has ? p!.note!.replace("#", "♯") : "–"}</span>
        <span className="tuner-sub">
          {!mic.on ? "Tap start, then pluck one string" : has ? (inTune ? `${p!.string} in tune` : `${Math.abs(cents)} cents ${cents < 0 ? "flat, tighten" : "sharp, loosen"} · ${p!.hz} Hz`) : "Listening… pluck a string"}
        </span>
      </div>
      <div className="tuner-strings" aria-label="Strings">
        {strings.map((s, i) => (
          <span key={i} style={{ ["--c" as string]: STONE[strings.length - 1 - i] }} className={`tstr ${has && p!.string === s.full ? (inTune ? "ok" : "near") : ""}`}>
            {s.label}
          </span>
        ))}
      </div>
      <MicButton mic={mic} />
    </div>
  );
}

const PCS = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

export function ChordCheckView({ chord, check, instrument: rawInstrument, target = 0 }: { chord: string; check: Partial<ChordReading> | null; instrument?: Instrument; target?: number }) {
  const instrument = asInstrument(rawInstrument);
  const mic = useMic();
  const info = chordInfo(chord);
  const { announce } = useScreen();
  const live = mic.on ? check : null;
  const match = !!live?.match && live?.target === info?.name;
  const [lit, setLit] = useState(false);
  const [hits, setHits] = useState(0);
  const was = useRef(false);
  const litTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (match && !was.current) {
      setLit(true);
      setHits((h) => h + 1);
      startAudio().then((e) => e.success());
      announce(`Heard ${spokenChord(info!.name)}. Clean.`);
      clearTimeout(litTimer.current);
    }
    if (!match && was.current) litTimer.current = setTimeout(() => setLit(false), 900);
    was.current = match;
  }, [match]);
  const raw = live?.chroma ?? new Array(12).fill(0);
  const peak = Math.max(1e-6, ...raw);
  const c = raw.map((v) => (live?.level && live.level > 0.004 ? v / peak : 0)); // loudest pitch class = full wedge
  const tones = new Set(info?.chroma ?? []);
  if (!info) return <div className="diagram diagram-bad">Unknown chord “{chord}”</div>;
  return (
    <div className={`chordcheck ${lit ? "is-lit" : ""}`}>
      <ChordDiagramView chord={info.name} instrument={instrument} lit={lit} size="md" />
      <div className="cc-side">
        <svg viewBox="0 0 120 120" className="chroma-wheel" role="img" aria-label={`Pitch wheel. Chord tones: ${info.notes.join(", ")}`}>
          {PCS.map((n, i) => {
            const a0 = ((i - 0.45) / 12) * Math.PI * 2 - Math.PI / 2;
            const a1 = ((i + 0.45) / 12) * Math.PI * 2 - Math.PI / 2;
            const r0 = 30;
            const wedge = (r1: number) =>
              `M ${60 + Math.cos(a0) * r0} ${60 + Math.sin(a0) * r0} L ${60 + Math.cos(a0) * r1} ${60 + Math.sin(a0) * r1} A ${r1} ${r1} 0 0 1 ${60 + Math.cos(a1) * r1} ${60 + Math.sin(a1) * r1} L ${60 + Math.cos(a1) * r0} ${60 + Math.sin(a1) * r0} A ${r0} ${r0} 0 0 0 ${60 + Math.cos(a0) * r0} ${60 + Math.sin(a0) * r0} Z`;
            const am = (i / 12) * Math.PI * 2 - Math.PI / 2;
            return (
              <g key={i} className={`wedge ${tones.has(i) ? "tone" : ""}`}>
                <path className="wedge-track" d={wedge(57)} />
                <path className="wedge-fill" d={wedge(31 + 26 * Math.min(1, c[i] ?? 0))} />
                <text x={60 + Math.cos(am) * 21} y={60 + Math.sin(am) * 21 + 3} textAnchor="middle">
                  {n}
                </text>
              </g>
            );
          })}
        </svg>
        <p className="cc-status" aria-live="polite">
          {!mic.on ? `Play ${info.name} and the diagram lights up when it rings clean.` : match ? `${info.name}, clean` : live?.heard ? `Hearing ${live.heard}` : "Listening…"}
        </p>
        <p className="cc-hits">
          Clean {hits}
          {target ? ` / ${target}` : ""}
        </p>
        <MicButton mic={mic} />
      </div>
    </div>
  );
}
