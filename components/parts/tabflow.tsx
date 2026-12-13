"use client";
// The flowing view of a tab: real strings on a dark neck, each note a coloured stone with its fret number,
// a tail as long as the note rings, all sliding into a fixed "now" line on the audio clock. When a stone
// reaches the line it flashes and its string shakes. The track holds the playing range twice so a loop
// wraps without a jump (the same trick as the chord lane).
import { useEffect, useRef, useState, type ReactElement } from "react";
import { getEngine, VISUAL_LEAD } from "@/lib/audio/engine";
import { useAudioFrame } from "@/lib/client";
import type { TabBar } from "@/lib/tab";

// one colour per string, high to low; strings stay the same colour everywhere so the eye learns them
const COLORS = [
  "#f4c95d",
  "#f08a4b",
  "#e5607a",
  "#a685ea",
  "#4cc0b0",
  "#5fa8f0",
];
const UKE = ["#f4c95d", "#f08a4b", "#e5607a", "#4cc0b0"];

export function TabFlow({
  bars,
  barLen,
  beats,
  nStr,
  names,
  mine,
  range,
  curBar,
  curSlot,
  start,
  onBar,
}: {
  bars: TabBar[];
  barLen: number;
  beats: number;
  nStr: number;
  names: string[]; // high string first
  mine: boolean;
  range: [number, number] | null;
  curBar: number;
  curSlot: number;
  start: number; // bar shown at the line while stopped
  onBar: (bar: number, shift: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<SVGGElement>(null);
  const [W, setW] = useState(900);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const phone = W < 520;
  // a short laptop screen gets a tighter staff so the tab, its controls and the next steps fit without scrolling
  const short = !phone && typeof window !== "undefined" && window.innerHeight < 760;
  const GAP = phone ? 30 : short ? 25 : 34; // between strings
  const TOP = short ? 32 : 46;
  const H = TOP + GAP * (nStr - 1) + (short ? 36 : 46);
  const NAMES = phone ? 26 : 34; // the string-name column
  const nowX = NAMES + Math.max(44, W * (phone ? 0.16 : 0.2));
  const ppb = Math.max(phone ? 92 : 104, Math.min(160, W / 7.5)); // px per beat
  const ps = ppb / 4; // px per 16th
  const R = phone ? 12 : 14; // stone radius
  const colors = nStr === 4 ? UKE : COLORS;
  const y = (s: number) => TOP + (s - 1) * GAP; // s: 1 = highest string

  const [lo, hi] = mine && range ? range : [0, bars.length - 1];
  const span = hi - lo + 1;
  const copies = mine ? 2 : 1;
  const xAt = (copy: number, bar: number, slot: number) =>
    ((copy * span + (bar - lo)) * barLen + slot) * ps;
  const rest = (-(start - lo) * barLen + 2) * ps; // stopped: the start bar sits just right of the line

  useAudioFrame((now) => {
    const p = getEngine()?.position();
    const g = track.current;
    if (!p || !g) return;
    const frac = Math.max(
      0,
      Math.min(1, (now + VISUAL_LEAD - p.time) / Math.max(1e-3, p.dur)),
    );
    const pos = p.countIn
      ? -(barLen - (p.slotInBar + frac))
      : (p.chordIdx - lo) * barLen + p.slotInBar + frac;
    g.setAttribute("transform", `translate(${(nowX - pos * ps).toFixed(1)} 0)`);
  }, mine);
  useEffect(() => {
    if (!mine)
      track.current?.setAttribute(
        "transform",
        `translate(${(nowX + rest).toFixed(1)} 0)`,
      );
  }, [mine, nowX, rest]);

  // what sounds right now: those stones flash, their strings shake
  const sounding = new Set<number>();
  const hits: { s: number; key: string }[] = [];
  if (mine && curBar >= 0)
    for (const e of bars[curBar]?.events ?? [])
      if (
        curSlot >= e.at &&
        curSlot < e.at + Math.max(e.len, e.notes.some((n) => n.ring) ? 8 : 0)
      )
        for (const n of e.notes) {
          sounding.add(n.string);
          if (curSlot === e.at)
            hits.push({ s: n.string, key: `${curBar}-${e.at}-${n.string}` });
        }

  const stones: ReactElement[] = [];
  const marks: ReactElement[] = [];
  for (let c = 0; c < copies; c++)
    for (let b = lo; b <= hi; b++) {
      const bx = xAt(c, b, 0);
      marks.push(
        <g key={`m${c}-${b}`}>
          <line
            x1={bx}
            x2={bx}
            y1={TOP - 16}
            y2={y(nStr) + 16}
            className="flow-bar"
          />
          <text x={bx + 6} y={TOP - 22} className="flow-num">
            {b + 1}
          </text>
          {Array.from({ length: beats - 1 }, (_, k) => (
            <circle
              key={k}
              cx={bx + (k + 1) * 4 * ps}
              cy={TOP - 26}
              r={2}
              className="flow-beat"
            />
          ))}
          <rect
            x={bx}
            y={0}
            width={barLen * ps}
            height={H}
            className="flow-hit"
            onClick={(ev) => onBar(b, ev.shiftKey)}
          />
        </g>,
      );
      let pmBefore = false; // label only the first stone of a palm-muted run
      bars[b].events.forEach((e, ei) => {
        if (!e.notes.length) return;
        const pmHere = e.notes.some((n) => n.pm);
        const pmLabel = pmHere && !pmBefore;
        pmBefore = pmHere;
        const x = xAt(c, b, e.at);
        const live = mine && c === 0 && b === curBar;
        const on = live && curSlot >= e.at && curSlot < e.at + e.len;
        const done =
          mine && c === 0 && (b < curBar || (live && curSlot >= e.at + e.len));
        const ring = e.notes.some((n) => n.ring);
        const tail = Math.max(
          0,
          (ring ? Math.max(e.len, 8) : e.len) * ps - R - 4,
        );
        const ys = e.notes.map((n) => y(n.string));
        stones.push(
          <g
            key={`e${c}-${b}-${ei}`}
            className={`flow-ev ${on ? "on" : ""} ${done ? "done" : ""}`}
          >
            {e.notes.length > 1 && (
              <line
                x1={x}
                x2={x}
                y1={Math.min(...ys)}
                y2={Math.max(...ys)}
                className="flow-chord"
              />
            )}
            {e.notes.map((n) => {
              const col = colors[n.string - 1];
              const yy = y(n.string);
              return (
                <g key={n.string} style={{ ["--c" as string]: col }}>
                  {tail > 2 && (
                    <rect
                      x={x}
                      y={yy - 4}
                      width={tail + R}
                      height={8}
                      rx={4}
                      className={`flow-tail ${n.pm ? "pm" : ""} ${n.ring ? "ring" : ""}`}
                    />
                  )}
                  <circle
                    cx={x}
                    cy={yy}
                    r={R}
                    className={`flow-stone ${n.fret < 0 ? "dead" : ""} ${n.pm ? "pm" : ""}`}
                  />
                  <text
                    x={x}
                    y={yy + (phone ? 4.5 : 5)}
                    textAnchor="middle"
                    className="flow-fret"
                  >
                    {n.fret < 0 ? "×" : n.fret}
                  </text>
                </g>
              );
            })}
            {pmLabel && (
              <text
                x={x}
                y={Math.max(...ys) + R + 13}
                textAnchor="middle"
                className="flow-pm"
              >
                PM
              </text>
            )}
          </g>,
        );
      });
    }

  return (
    <div
      className={`flow ${mine ? "is-playing" : ""}`}
      ref={box}
      style={{ height: H }}
    >
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
        <defs>
          <linearGradient id="flow-now" x1="0" x2="1">
            <stop offset="0" stopColor="#f4c95d" stopOpacity="0" />
            <stop offset="1" stopColor="#f4c95d" stopOpacity="0.22" />
          </linearGradient>
          <linearGradient id="flow-fade" x1="0" x2="1">
            <stop offset="0" stopColor="#000" stopOpacity="0.55" />
            <stop offset="1" stopColor="#000" stopOpacity="0" />
          </linearGradient>
        </defs>
        {/* strings: thicker toward the low end, a wound look on the bottom three of a guitar */}
        {Array.from({ length: nStr }, (_, i) => {
          const s = i + 1;
          const w = nStr === 4 ? 1.4 + i * 0.35 : 1 + i * 0.45;
          return (
            <line
              key={s}
              x1={NAMES}
              x2={W}
              y1={y(s)}
              y2={y(s)}
              strokeWidth={w}
              className={`flow-string ${nStr === 6 && s >= 4 ? "wound" : ""} ${sounding.has(s) ? "ringing" : ""}`}
              style={{ ["--c" as string]: colors[i] }}
            />
          );
        })}
        <g ref={track}>
          {marks}
          {stones}
        </g>
        {/* what has passed sinks into the dark; the line itself glows */}
        <rect
          x={NAMES}
          y={0}
          width={nowX - NAMES}
          height={H}
          fill="url(#flow-fade)"
          pointerEvents="none"
        />
        <rect
          x={nowX - 46}
          y={TOP - 30}
          width={46}
          height={y(nStr) - TOP + 60}
          fill="url(#flow-now)"
          pointerEvents="none"
        />
        <line
          x1={nowX}
          x2={nowX}
          y1={TOP - 30}
          y2={y(nStr) + 30}
          className="flow-now"
        />
        {hits.map((h) => (
          <circle
            key={h.key}
            cx={nowX}
            cy={y(h.s)}
            r={R}
            className="flow-burst"
            style={{ ["--c" as string]: colors[h.s - 1] }}
          />
        ))}
        {/* the nut: string names on a dark block */}
        <rect x={0} y={0} width={NAMES} height={H} className="flow-nut" />
        {names.map((n, i) => (
          <text
            key={i}
            x={NAMES / 2}
            y={y(i + 1) + 4}
            textAnchor="middle"
            className="flow-name"
            style={{ ["--c" as string]: colors[i] }}
          >
            {n}
          </text>
        ))}
      </svg>
    </div>
  );
}
