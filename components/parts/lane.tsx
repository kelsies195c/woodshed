"use client";
// The chord lane: while a progression plays, its chords travel right to left into a fixed "now" line (the nut),
// with the strum pattern riding underneath. Driven by the audio clock: one transform per frame, React only
// re-renders when the step changes. Reduced motion keeps the static grid instead (ProgressionTimeline).
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { getEngine, VISUAL_LEAD } from "@/lib/audio/engine";
import type { Slot } from "@/lib/audio/scheduler";
import { useAudioFrame } from "@/lib/client";
import type { Instrument } from "@/lib/theory";
import { ChordDiagramView, ChordName } from "./music";

type Chord = { name: string; roman: string; beats: number };

/** Beats since the progression started (negative during the count-in), continuous between steps. */
export function progBeat(p: Slot, t: number, starts: number[], cache: { key: string; seq: number }): number {
  const e = getEngine();
  const sch = e?.scheduler;
  if (!sch) return 0;
  const spb = sch.slotsPerBeat;
  const frac = Math.max(0, Math.min(1, (t - p.time) / Math.max(1e-3, p.dur)));
  if (p.countIn) {
    const ci = Math.max(0, Math.round(sch.spec.countInBars)) * sch.spec.beatsPerBar * spb;
    return (p.seq + frac - ci) / spb;
  }
  const key = `${p.loopIdx}:${p.chordIdx}`;
  if (cache.key !== key || cache.seq > p.seq) {
    // first step of this chord: walk back through the scheduled history
    let seq = p.seq;
    const h = sch.history;
    for (let i = h.length - 1; i >= 0; i--) {
      if (h[i].seq > p.seq) continue;
      if (h[i].countIn || h[i].chordIdx !== p.chordIdx || h[i].loopIdx !== p.loopIdx) break;
      seq = h[i].seq;
    }
    cache.key = key;
    cache.seq = seq;
  }
  return (starts[p.chordIdx] ?? 0) + (p.seq - cache.seq + frac) / spb;
}

const ARROW: Record<string, string> = { D: "down", d: "down soft", U: "up", u: "up soft", x: "mute" };

export interface AlongView {
  grades: Map<string, "clean" | "missed">;
  heard: { name: string; level: number; match: boolean } | null;
}

export function ChordLane({ list: all, instrument, pos, range, minHeight, along }: { list: Chord[]; instrument: Instrument; pos: Slot | null; range: number[] | null; minHeight?: number; along?: AlongView | null }) {
  // With a loop range the lane only carries the chords that will actually come round again
  // (once playback is inside the range; until then it shows the whole progression).
  const inRange = !!range && !!pos && !pos.countIn && pos.chordIdx >= range[0] && pos.chordIdx <= range[1];
  const lo = inRange ? range![0] : 0;
  const list = useMemo(() => (inRange ? all.slice(range![0], range![1] + 1) : all), [all, inRange, range?.[0], range?.[1]]);
  const starts = useMemo(() => {
    let b = 0;
    const byIdx: number[] = all.map(() => 0);
    list.forEach((c, j) => ((byIdx[j + lo] = b), (b += c.beats)));
    return byIdx;
  }, [list, all, lo]);
  const total = Math.max(1, list.reduce((a, c) => a + c.beats, 0));
  // copy 0 is the loop that just passed, copy 1 is the one playing, the rest are what's coming
  const copies = Math.max(3, Math.ceil(16 / total) + 2);
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const pxb = useRef(64);
  const cache = useRef({ key: "", seq: 0 });
  const [hitX, setHitX] = useState(28);

  useEffect(() => {
    const el = root.current?.querySelector<HTMLElement>(".lane-view");
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      pxb.current = Math.max(40, Math.min(76, w / 10.5));
      root.current!.style.setProperty("--pxb", `${pxb.current}px`);
      setHitX(w < 420 ? 18 : 30);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useAudioFrame((now) => {
    const e = getEngine();
    const p = e?.position();
    if (!p || !track.current || !root.current || !e?.scheduler) return;
    const beat = progBeat(p, now + VISUAL_LEAD, starts, cache.current);
    const x = hitX - (beat + total) * pxb.current;
    track.current.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
    const f = beat - Math.floor(beat);
    const bpb = e.scheduler.spec.beatsPerBar;
    const down = (((Math.floor(beat) % bpb) + bpb) % bpb) === 0;
    root.current.style.setProperty("--pulse", ((1 - f) ** 3 * (down ? 1 : 0.55)).toFixed(3));
    if (p.countIn) return;
    const c = all[p.chordIdx];
    if (c) root.current.style.setProperty("--cp", Math.max(0, Math.min(1, (beat - starts[p.chordIdx]) / c.beats)).toFixed(4));
  }, true);

  const sch = getEngine()?.scheduler;
  const spb = sch?.slotsPerBeat ?? 2;
  const tokens = sch?.spec.tokens ?? [];
  const mode = sch?.spec.mode ?? "strum";
  const bpb = sch?.spec.beatsPerBar ?? 4;
  const looping = sch?.spec.loop ?? true;
  // shuffle: the off-beat eighth sounds late (2/3 of the beat at full swing), so its arrow sits there too
  const swingShift = spb % 2 === 0 ? Math.min(1, sch?.spec.swing ?? 0) / 3 : 0;
  const counting = !!pos?.countIn;
  const cur = pos && !counting ? pos.chordIdx - lo : -1; // index in the lane's list
  const beatNow = pos ? progBeat(pos, pos.time, starts, { ...cache.current }) : -99;
  const slotNow = Math.floor(beatNow * spb + 1e-6);
  const n = list.length;
  const next = cur < 0 ? 0 : (cur + 1) % n;
  const nextCopy = cur < 0 ? 1 : cur + 1 >= n ? 2 : 1;
  const lStarts = list.map((_, j) => starts[j + lo]);
  const beatsLeft = Math.max(0, Math.ceil((cur < 0 ? 0 : lStarts[cur] + list[cur].beats) - beatNow - 1e-6));
  // a change is coming only if the next card is a different chord (or the count-in is running)
  const changing = cur < 0 || list[next]?.name !== list[cur]?.name;
  const showing = list[cur < 0 ? 0 : cur];

  // the grade that landed last pops up by the nut, where the eye is
  const lastGrade = along ? [...along.grades.entries()].pop() : undefined;
  const cards = [];
  const marks = [];
  // copy 0 is a loop that already played: nothing to show before the first loop has finished.
  // Without looping the progression simply ends after copy 1.
  const first = (pos?.loopIdx ?? 0) === 0 || counting;
  const last = looping ? copies - 1 : 1;
  for (let k = first ? 1 : 0; k <= last; k++) {
    for (let j = 0; j < n; j++) {
      const c = list[j];
      const same = (j > 0 || looping) && list[(j - 1 + n) % n].name === c.name;
      const state = k === 1 && j === cur ? "now" : k === nextCopy && j === next ? "next" : k < 1 || (k === 1 && j < cur) ? "past" : "";
      // copy 1 is the loop playing now, copy 0 the one before it
      const grade = along ? along.grades.get(`${(pos?.loopIdx ?? 0) - 1 + k}:${j + lo}`) : undefined;
      cards.push(
        <div key={`c${k}-${j}`} className={`lane-card ${state} ${same ? "same" : "change"} ${grade ? `g-${grade}` : ""}`} style={{ ["--b" as string]: k * total + lStarts[j], ["--w" as string]: c.beats }} aria-hidden>
          <span className="lane-label">
            <ChordName name={c.name} className="lane-chord" />
            {c.roman && <span className="lane-roman">{c.roman.replace(/b(?=[IV])/g, "♭")}</span>}
          </span>
          {state === "now" && <span className="lane-fill" />}
          {grade === "clean" && (
            <span className="lane-grade" aria-hidden>
              <svg viewBox="0 0 16 16" width="16" height="16">
                <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          )}
          {state === "next" && changing && (
            <span className="lane-count" aria-hidden>
              {Array.from({ length: Math.min(8, Math.max(1, beatsLeft)) }, (_, b) => (
                <i key={`${b}-${beatsLeft}`} />
              ))}
            </span>
          )}
        </div>,
      );
    }
    if (mode === "block" || !tokens.length) continue;
    for (let s = 0; s < total * spb; s++) {
      const tok = tokens[s % tokens.length];
      if (!tok || tok === "-") continue;
      const abs = k * total * spb + s;
      const hit = k === 1 && s === slotNow;
      const done = k === 0 || (k === 1 && s < slotNow);
      marks.push(
        <span key={`m${abs}`} className={`lane-mark ${ARROW[tok] ?? "pick"} ${hit ? "hit" : ""} ${done ? "done" : ""}`} style={{ ["--b" as string]: (abs + (s % 2 ? swingShift : 0)) / spb }} aria-hidden>
          {instrument === "piano" ? <i className="lane-hitdot" /> : ARROW[tok] ? <Glyph tok={tok} /> : <b>{tok}</b>}
        </span>,
      );
    }
  }

  return (
    <div className={`lane ${counting ? "counting" : ""}`} ref={root} data-level style={{ ["--hit" as string]: `${hitX}px`, ["--bpb" as string]: bpb, minHeight }} aria-hidden>
      <div className="lane-now">
        <span className="lane-now-label">{counting ? "Get ready" : along ? "Your turn" : "Now"}</span>
        <div className="lane-now-diagram" key={showing?.name}>
          {showing && <ChordDiagramView chord={showing.name} instrument={instrument} size="sm" />}
        </div>
        {along && (
          <div className="lane-tally" aria-hidden>
            {list.map((c, j) => {
              const g = along.grades.get(`${pos?.loopIdx ?? 0}:${j + lo}`);
              return (
                <i key={j} className={g ?? (j === cur ? "now" : "")} title={c.name}>
                  {g === "clean" ? "✓" : g === "missed" ? "×" : ""}
                </i>
              );
            })}
          </div>
        )}
        {along && (
          <div className={`lane-hear ${along.heard?.match ? "match" : ""}`} aria-hidden>
            <span className="lane-meter">
              <i style={{ transform: `scaleX(${Math.min(1, Math.sqrt((along.heard?.level ?? 0) * 12)).toFixed(3)})` }} />
            </span>
            <span>{along.heard?.name ? `Hearing ${along.heard.name}` : "Listening…"}</span>
          </div>
        )}
      </div>
      <div className="lane-view">
        <div className="lane-track" ref={track} style={{ ["--len" as string]: copies * total }}>
          {cards}
          {!looping && <span className="lane-end" style={{ ["--b" as string]: 2 * total }}>End</span>}
          <div className="lane-marks">{marks}</div>
        </div>
        <div className="lane-nut" />
        {along && lastGrade && (
          <span key={lastGrade[0]} className={`lane-pop ${lastGrade[1]}`} aria-hidden>
            {lastGrade[1] === "clean" ? "Clean" : "Missed"}
          </span>
        )}
      </div>
    </div>
  );
}

function Glyph({ tok }: { tok: string }) {
  if (tok === "x")
    return (
      <svg viewBox="0 0 20 20" width="20" height="20">
        <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    );
  const up = tok === "U" || tok === "u";
  return (
    <svg viewBox="0 0 20 28" width="20" height="28" style={up ? { transform: "rotate(180deg)" } : undefined}>
      <path d="M10 3v19M3.5 15.5L10 22l6.5-6.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Piano roll: the chords that are coming fall onto the keys they use. Same clock as the chord lane.

export function PianoRoll({ keyX, width, voicing }: { keyX: (m: number) => { x: number; w: number } | null; width: number; voicing: (name: string) => number[] }) {
  const sch = getEngine()?.scheduler;
  const chords = sch?.spec.chords ?? [];
  const starts = useMemo(() => {
    let b = 0;
    return chords.map((c) => ((b += c.beats), b - c.beats));
  }, [chords]);
  const total = Math.max(1, chords.reduce((a, c) => a + c.beats, 0));
  const copies = Math.max(3, Math.ceil(10 / total) + 2);
  const H = 150;
  const ppb = 26; // viewBox units per beat
  const g = useRef<SVGGElement>(null);
  const cache = useRef({ key: "", seq: 0 });
  useAudioFrame((now) => {
    const p = getEngine()?.position();
    if (!p || !g.current) return;
    const beat = progBeat(p, now + VISUAL_LEAD, starts, cache.current);
    g.current.setAttribute("transform", `translate(0 ${(H + (beat + total) * ppb).toFixed(2)})`);
  }, true);
  const bars: ReactElement[] = [];
  for (let k = 0; k < copies; k++)
    chords.forEach((c, i) => {
      const b = k * total + starts[i];
      for (const m of voicing(c.name)) {
        const kx = keyX(m);
        if (!kx) continue;
        bars.push(<rect key={`${k}-${i}-${m}`} className="roll-note" x={kx.x + 1.5} width={kx.w - 3} y={-(b + c.beats) * ppb + 2} height={c.beats * ppb - 4} rx={4} />);
      }
    });
  return (
    <svg className="roll" viewBox={`0 0 ${width} ${H}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="rollfade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id="rollmask">
          <rect width={width} height={H} fill="url(#rollfade)" />
        </mask>
      </defs>
      {Array.from({ length: Math.ceil(width / 22) }, (_, i) => (
        <line key={i} x1={i * 22} x2={i * 22} y1={0} y2={H} className="roll-lane" />
      ))}
      <g mask="url(#rollmask)">
        <g ref={g}>{bars}</g>
      </g>
      <rect className="roll-edge" x={0} y={H - 3} width={width} height={3} />
    </svg>
  );
}
