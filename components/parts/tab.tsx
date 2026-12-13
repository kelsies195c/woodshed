"use client";
// Tablature that plays: the model writes the tab as text (lib/tab.ts), code lays it out on paper and the
// engine plays it in 16ths with one voice per string. A cursor rides the audio clock; the notes under it
// light; click a bar to play from it, shift-click another to loop that stretch; slow it down to 50 or 75%.
import { useEffect, useMemo, useRef, useState } from "react";
import { getEngine, startAudio, VISUAL_LEAD } from "@/lib/audio/engine";
import {
  play,
  registerPlayable,
  setLive,
  stop,
  useAudioFrame,
  useEngineState,
  usePosition,
  useScreen,
  useUid,
} from "@/lib/client";
import { parseTab, tabTokens, type TabInstrument } from "@/lib/tab";
import { STRING_NAMES } from "@/lib/theory";
import { PlayIcon, StopIcon } from "./music";

const BAR = 250; // viewBox width of one bar, so a phone row (one bar) reads as large as a desktop one
const LEFT = 20; // room for string names
const LINE = 15; // gap between string lines
const TOP = 26; // room for palm-mute marks
const SPEEDS = [0.5, 0.75, 1];

export function TabView({
  tab: text,
  title,
  tempo: rawTempo,
  instrument: rawInst,
  beats: rawBeats,
}: {
  tab: string;
  title?: string;
  tempo?: number;
  instrument?: string;
  beats?: number;
}) {
  const instrument: TabInstrument =
    rawInst === "ukulele" ? "ukulele" : "guitar";
  const beats = rawBeats === 3 ? 3 : rawBeats === 6 ? 6 : 4;
  const tempo = Math.max(30, Math.min(240, Math.round(Number(rawTempo) || 90)));
  const parsed = useMemo(
    () => parseTab(text, instrument, beats),
    [text, instrument, beats],
  );
  const tokens = useMemo(
    () => tabTokens(parsed, instrument, beats),
    [parsed, instrument, beats],
  );
  const bars = parsed.bars;
  const nStr = instrument === "ukulele" ? 4 : 6;
  const names = [...STRING_NAMES[instrument]].reverse(); // high string first, like a tab
  const barLen = beats * 4;

  const id = useUid("tab");
  const st = useEngineState();
  const mine = st.playing && st.source === id;
  const pos = usePosition(mine);
  const { announce } = useScreen();
  const [speed, setSpeed] = useState(1);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const anchor = useRef<number | null>(null);

  // rows: as many bars per row as fit
  const box = useRef<HTMLDivElement>(null);
  const [perRow, setPerRow] = useState(4);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setPerRow(Math.max(1, Math.min(4, Math.floor(el.clientWidth / 230)))),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rows: number[][] = [];
  for (let i = 0; i < bars.length; i += perRow)
    rows.push(
      Array.from(
        { length: Math.min(perRow, bars.length - i) },
        (_, k) => i + k,
      ),
    );
  const barW = BAR;
  const VBW = LEFT + perRow * BAR;
  const pad = 18;
  const bx = (barInRow: number) => LEFT + barInRow * barW;
  const xOf = (barInRow: number, slot: number) =>
    bx(barInRow) + pad + (slot / barLen) * (barW - pad * 1.6);
  const lineY = (s: number) => TOP + (s - 1) * LINE; // s: 1 = top line (highest string)
  const staffBottom = lineY(nStr);
  const H = staffBottom + 34;

  const spec = (from?: number, range?: [number, number] | null) => ({
    mode: "tab" as const,
    tab: tokens,
    bars: bars.length,
    beatsPerBar: beats,
    instrument,
    countIn: 1,
    source: id,
    bpm: Math.round(tempo * speed),
    loopRange:
      range ??
      (from !== undefined
        ? ([from, bars.length - 1] as [number, number])
        : undefined),
  });
  const specRef = useRef(spec);
  specRef.current = spec;
  const label = title || "Tab";
  useEffect(() => {
    if (!bars.length) return;
    return registerPlayable({
      id,
      label,
      spec: () => specRef.current(undefined, sel),
    });
  }, [id, label, bars.length, sel]);

  const toggle = () => (mine ? stop() : play(spec(undefined, sel)));
  const setPace = (k: number) => {
    setSpeed(k);
    const bpm = Math.round(tempo * k);
    if (mine) setLive((e) => e.setBpm(bpm), { bpm });
    announce(`${Math.round(k * 100)} percent, ${bpm} beats per minute`);
  };
  const clickBar = (b: number, shift: boolean) => {
    if (shift && anchor.current !== null) {
      const r: [number, number] = [
        Math.min(anchor.current, b),
        Math.max(anchor.current, b),
      ];
      setSel(r);
      announce(`Looping bars ${r[0] + 1} to ${r[1] + 1}`);
      if (mine) setLive((e) => e.setLoopRange(r), { loopRange: r });
      else play(spec(undefined, r));
      return;
    }
    anchor.current = b;
    setSel(null);
    if (mine) getEngine()?.setLoopRange(null);
    play(spec(b));
  };

  // the cursor: one line per row, only the playing row's is shown, moved every frame on the audio clock
  const cursors = useRef<(SVGGElement | null)[]>([]);
  const rowEls = useRef<(SVGSVGElement | null)[]>([]);
  const lastRow = useRef(-1);
  useAudioFrame((now) => {
    const p = getEngine()?.position();
    if (!p) return;
    let bar = p.countIn ? (sel?.[0] ?? 0) : p.chordIdx;
    let slot = 0;
    if (!p.countIn) {
      const frac = Math.max(
        0,
        Math.min(1, (now + VISUAL_LEAD - p.time) / Math.max(1e-3, p.dur)),
      );
      slot = p.slotInBar + frac;
    }
    const row = Math.floor(bar / perRow);
    cursors.current.forEach((c, i) => {
      if (!c) return;
      if (i !== row) {
        c.style.opacity = "0";
        return;
      }
      c.style.opacity = p.countIn ? "0.45" : "1";
      c.setAttribute(
        "transform",
        `translate(${xOf(bar % perRow, slot).toFixed(1)} 0)`,
      );
    });
    if (row !== lastRow.current) {
      lastRow.current = row;
      rowEls.current[row]?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, mine);
  useEffect(() => {
    if (!mine) cursors.current.forEach((c) => c && (c.style.opacity = "0"));
  }, [mine]);

  const curBar = mine && pos && !pos.countIn ? pos.chordIdx : -1;
  const curSlot = mine && pos && !pos.countIn ? pos.slotInBar : -1;
  const counting = mine && pos?.countIn ? pos.beat + 1 : 0;

  if (parsed.errors.length && !bars.length)
    return <p className="part-error">This tab couldn't be read.</p>;
  return (
    <div className={`tab ${mine ? "is-playing" : ""}`}>
      <div className="tab-bar">
        <button
          className={`playbig ${mine ? "on" : ""}`}
          onClick={toggle}
          aria-label={mine ? "Stop" : `Play ${label}`}
          aria-keyshortcuts="Space"
        >
          {mine ? <StopIcon /> : <PlayIcon />}
        </button>
        <div className="timeline-meta">
          <span className="timeline-title">
            {title || `${bars.length} bars`}
          </span>
          <span className="timeline-sub">
            {counting
              ? `Count-in ${counting}`
              : mine
                ? `Bar ${curBar + 1} of ${bars.length}`
                : sel
                  ? `Looping bars ${sel[0] + 1}–${sel[1] + 1}`
                  : "Click a bar to play from it, shift-click another to loop"}
          </span>
        </div>
        <div className="seg tab-speed" role="radiogroup" aria-label="Speed">
          {SPEEDS.map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={speed === k}
              className={speed === k ? "on" : ""}
              onClick={() => setPace(k)}
            >
              {Math.round(k * 100)}%
            </button>
          ))}
        </div>
        <span className="tab-bpm" aria-hidden>
          {Math.round(tempo * speed)} bpm
        </span>
      </div>
      <div className="tab-paper" ref={box}>
        {rows.map((row, ri) => (
          <svg
            key={ri}
            ref={(el) => {
              rowEls.current[ri] = el;
            }}
            className="tab-row"
            viewBox={`0 0 ${VBW} ${H}`}
            role="img"
            aria-label={`Bars ${row[0] + 1} to ${row[row.length - 1] + 1}`}
          >
            {/* loop selection and the playing bar */}
            {row.map((b, k) =>
              (sel && b >= sel[0] && b <= sel[1]) || b === curBar ? (
                <rect
                  key={`hl${b}`}
                  x={bx(k) + 2}
                  y={TOP - 14}
                  width={barW - 4}
                  height={staffBottom - TOP + 28}
                  rx={6}
                  className={b === curBar ? "tab-now" : "tab-sel"}
                />
              ) : null,
            )}
            {/* string lines and names */}
            {Array.from({ length: nStr }, (_, i) => (
              <line
                key={`l${i}`}
                x1={LEFT}
                x2={VBW}
                y1={lineY(i + 1)}
                y2={lineY(i + 1)}
                className="tab-line"
              />
            ))}
            {names.map((n, i) => (
              <text
                key={`n${i}`}
                x={LEFT / 2}
                y={lineY(i + 1) + 4}
                textAnchor="middle"
                className="tab-string"
              >
                {n}
              </text>
            ))}
            {row.map((b, k) => (
              <g key={`b${b}`}>
                <line
                  x1={bx(k + 1)}
                  x2={bx(k + 1)}
                  y1={TOP}
                  y2={staffBottom}
                  className="tab-barline"
                />
                <text x={bx(k) + 4} y={TOP - 14} className="tab-num">
                  {b + 1}
                </text>
                <rect
                  x={bx(k)}
                  y={0}
                  width={barW}
                  height={H}
                  className="tab-hit"
                  onClick={(e) => clickBar(b, e.shiftKey)}
                  role="button"
                  aria-label={`Play from bar ${b + 1}`}
                />
                {bars[b].events.map((e, ei) => {
                  const x = xOf(k, e.at);
                  const on =
                    b === curBar &&
                    curSlot >= e.at &&
                    curSlot < e.at + e.len &&
                    e.notes.length > 0;
                  return (
                    <g key={ei} className={`tab-ev ${on ? "on" : ""}`}>
                      {e.notes.map((n) => (
                        <g
                          key={n.string}
                          transform={`translate(${x} ${lineY(n.string)})`}
                        >
                          <rect
                            x={-9}
                            y={-8}
                            width={18}
                            height={16}
                            rx={4}
                            className="tab-knock"
                          />
                          <text
                            y={4.5}
                            textAnchor="middle"
                            className="tab-fret"
                          >
                            {n.fret < 0 ? "x" : n.fret}
                            {n.ring ? "~" : ""}
                          </text>
                        </g>
                      ))}
                      <Stem
                        x={x}
                        len={e.len}
                        rest={!e.notes.length}
                        y={staffBottom + 8}
                      />
                    </g>
                  );
                })}
                <Beams
                  events={bars[b].events}
                  xOf={(slot) => xOf(k, slot)}
                  y={staffBottom + 8}
                />
                <PalmMutes
                  events={bars[b].events}
                  xOf={(slot) => xOf(k, slot)}
                  y={TOP - 6}
                />
              </g>
            ))}
            <g
              ref={(el) => {
                cursors.current[ri] = el;
              }}
              className="tab-cursor"
              style={{ opacity: 0 }}
            >
              <line x1={0} x2={0} y1={TOP - 12} y2={staffBottom + 12} />
            </g>
          </svg>
        ))}
      </div>
      {parsed.padded.length > 0 && (
        <p className="tab-note">Short bars end with a rest.</p>
      )}
    </div>
  );
}

/** One "PM" and a dashed line over each run of palm-muted notes (rests don't break a run). */
function PalmMutes({
  events,
  xOf,
  y,
}: {
  events: { at: number; notes: { pm: boolean }[] }[];
  xOf: (slot: number) => number;
  y: number;
}) {
  const runs: [number, number][] = [];
  let open: [number, number] | null = null;
  for (const e of events) {
    if (!e.notes.length) continue;
    if (e.notes.some((n) => n.pm)) {
      if (open) open[1] = e.at;
      else runs.push((open = [e.at, e.at]));
    } else open = null;
  }
  return (
    <>
      {runs.map(([a, b]) => (
        <g key={a} className="tab-pm">
          <text x={xOf(a) - 8} y={y + 3}>
            PM
          </text>
          {b > a && <line x1={xOf(a) + 10} x2={xOf(b) + 6} y1={y} y2={y} />}
        </g>
      ))}
    </>
  );
}

/** A rhythm stem under each event: quarter and longer get a plain stem, eighths and sixteenths get beams (Beams). */
function Stem({
  x,
  len,
  rest,
  y,
}: {
  x: number;
  len: number;
  rest: boolean;
  y: number;
}) {
  if (rest)
    return (
      <text x={x} y={y + 14} textAnchor="middle" className="tab-rest">
        {len >= 4 ? "𝄽" : "·"}
      </text>
    );
  if (len >= 16)
    return <circle cx={x} cy={y + 12} r={3.5} className="tab-whole" />;
  return (
    <line
      x1={x}
      x2={x}
      y1={y}
      y2={y + (len >= 8 ? 10 : 18)}
      className="tab-stem"
    />
  );
}

/** Beams join eighths and sixteenths inside each beat: one beam for eighths, a second for sixteenths. */
function Beams({
  events,
  xOf,
  y,
}: {
  events: { at: number; len: number; notes: unknown[] }[];
  xOf: (slot: number) => number;
  y: number;
}) {
  const out = [];
  const byBeat = new Map<number, typeof events>();
  for (const e of events) {
    if (e.len >= 4 || !e.notes.length) continue;
    const beat = Math.floor(e.at / 4);
    byBeat.set(beat, [...(byBeat.get(beat) ?? []), e]);
  }
  for (const [beat, es] of byBeat) {
    const x0 = xOf(es[0].at);
    const x1 = xOf(es[es.length - 1].at);
    if (es.length > 1)
      out.push(
        <line
          key={`b1-${beat}`}
          x1={x0}
          x2={x1}
          y1={y + 18}
          y2={y + 18}
          className="tab-beam"
        />,
      );
    else
      out.push(
        <line
          key={`f1-${beat}`}
          x1={x0}
          x2={x0 + 7}
          y1={y + 18}
          y2={y + 14}
          className="tab-beam"
        />,
      );
    es.forEach((e, i) => {
      if (e.len !== 1) return;
      const xa = xOf(e.at);
      const nb =
        es[i + 1]?.len === 1
          ? xOf(es[i + 1].at)
          : es[i - 1]?.len === 1
            ? null
            : xa + 7;
      if (nb !== null)
        out.push(
          <line
            key={`b2-${beat}-${i}`}
            x1={xa}
            x2={nb}
            y1={y + 13}
            y2={y + 13}
            className="tab-beam"
          />,
        );
    });
  }
  return <>{out}</>;
}
