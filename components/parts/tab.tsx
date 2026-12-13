"use client";
// Tablature that plays: the model writes the tab as text (lib/tab.ts), code lays it out on paper and the
// engine plays it in 16ths with one voice per string. A cursor rides the audio clock; the notes under it
// light; click a bar to play from it, shift-click another to loop that stretch; slow it down to 50 or 75%.
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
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
import { TabFlow } from "./tabflow";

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
  // the range the engine is looping, so the flowing view can lay out exactly that stretch
  const [run, setRun] = useState<[number, number] | null>(null);
  const [view, setView] = useState<"flow" | "sheet">("flow");
  const [startBar, setStartBar] = useState(0);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      setView("sheet");
  }, []);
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

  // while nothing plays, the transport shows this tab's tempo (not the last screen's)
  useEffect(() => {
    if (!getEngine()?.state.playing) setLive((e) => e.setBpm(Math.round(tempo * speed)), { bpm: Math.round(tempo * speed) });
  }, [tempo]);
  const go = (r: [number, number]) => {
    setRun(r);
    setStartBar(r[0]);
    play(spec(undefined, r));
  };
  const toggle = () => (mine ? stop() : go(sel ?? [startBar, bars.length - 1]));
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
      go(r);
      return;
    }
    anchor.current = b;
    setSel(null);
    go([b, bars.length - 1]);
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
        <div className="seg tab-view" role="radiogroup" aria-label="View">
          {(["flow", "sheet"] as const).map((v) => (
            <button
              key={v}
              role="radio"
              aria-checked={view === v}
              className={view === v ? "on" : ""}
              onClick={() => setView(v)}
            >
              {v === "flow" ? "Flow" : "Sheet"}
            </button>
          ))}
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
      <div className="tab-map" role="group" aria-label="Bars">
        {bars.map((_, b) => (
          <button
            key={b}
            className={`${b === curBar ? "now" : mine && curBar > b ? "past" : ""} ${sel && b >= sel[0] && b <= sel[1] ? "sel" : ""}`}
            onClick={(e) => clickBar(b, e.shiftKey)}
            aria-label={`Bar ${b + 1}`}
            title={`Bar ${b + 1}`}
          />
        ))}
      </div>
      <div className="tab-stage">
        {counting > 0 && (
          <div className="tab-count" key={counting} aria-hidden>
            {counting}
          </div>
        )}
        {view === "flow" && (
          <TabFlow
            bars={bars}
            barLen={barLen}
            beats={beats}
            nStr={nStr}
            names={names}
            mine={mine}
            range={run}
            curBar={curBar}
            curSlot={curSlot}
            start={sel?.[0] ?? startBar}
            onBar={clickBar}
          />
        )}
        <div className="tab-paper" ref={box} hidden={view !== "sheet"}>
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
              <defs>
                <linearGradient id={`${id}-band`} x1="0" x2="1">
                  <stop offset="0" stopColor="var(--brass)" stopOpacity="0" />
                  <stop
                    offset="1"
                    stopColor="var(--brass)"
                    stopOpacity="0.32"
                  />
                </linearGradient>
              </defs>
              {/* string lines and names */}
              {Array.from({ length: nStr }, (_, i) => (
                <line
                  key={`l${i}`}
                  x1={LEFT}
                  x2={bx(row.length)}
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
                  <text
                    x={bx(k) + 4}
                    y={TOP - 14}
                    className={`tab-num ${b === curBar ? "now" : ""}`}
                  >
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
                    const done = b === curBar && curSlot >= e.at + e.len;
                    return (
                      <g
                        key={ei}
                        className={`tab-ev ${on ? "on" : ""} ${done ? "done" : ""}`}
                      >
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
                      </g>
                    );
                  })}
                  <Rhythm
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
              {/* loop selection and the playing bar, multiplied over the notes so it tints them too */}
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
              <g
                ref={(el) => {
                  cursors.current[ri] = el;
                }}
                className="tab-cursor"
                style={{ opacity: 0 }}
              >
                <rect
                  x={-26}
                  y={TOP - 12}
                  width={26}
                  height={staffBottom - TOP + 24}
                  className="tab-cursor-band"
                  fill={`url(#${id}-band)`}
                />
                <line x1={0} x2={0} y1={TOP - 12} y2={staffBottom + 12} />
                <circle cx={0} cy={TOP - 12} r={3.5} />
              </g>
            </svg>
          ))}
        </div>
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

/**
 * Rhythm under the staff, the way tab books print it: every note gets a stem of the same length; eighths
 * and sixteenths inside one beat share a beam (two beams for sixteenths), a lone one gets a flag; halves
 * get a short stem, wholes none; dotted values get a dot; rests get a small mark of their own.
 */
function Rhythm({
  events,
  xOf,
  y,
}: {
  events: { at: number; len: number; notes: unknown[] }[];
  xOf: (slot: number) => number;
  y: number;
}) {
  const out: ReactElement[] = [];
  const foot = y + 20;
  const base = (len: number) => (len % 3 === 0 ? (len / 3) * 2 : len); // undotted value
  const byBeat = new Map<number, typeof events>();
  events.forEach((e, i) => {
    const x = xOf(e.at);
    const v = base(e.len);
    if (!e.notes.length) {
      out.push(<Rest key={`r${i}`} x={x} y={y + 10} len={v} />);
      return;
    }
    if (v < 16)
      out.push(
        <line
          key={`s${i}`}
          x1={x}
          x2={x}
          y1={y}
          y2={v >= 8 ? y + 10 : foot}
          className="tab-stem"
        />,
      );
    if (v !== e.len)
      out.push(
        <circle
          key={`d${i}`}
          cx={x + 5}
          cy={v >= 8 ? y + 9 : foot - 2}
          r={1.6}
          className="tab-dot"
        />,
      );
    if (v < 4) {
      const beat = Math.floor(e.at / 4);
      byBeat.set(beat, [...(byBeat.get(beat) ?? []), e]);
    }
  });
  for (const [beat, es] of byBeat) {
    if (es.length === 1) {
      const x = xOf(es[0].at);
      out.push(
        <path
          key={`f${beat}`}
          d={`M${x} ${foot} q7 -3 6 -10`}
          className="tab-flag"
        />,
      );
      if (base(es[0].len) === 1)
        out.push(
          <path
            key={`f2${beat}`}
            d={`M${x} ${foot - 5} q7 -3 6 -10`}
            className="tab-flag"
          />,
        );
      continue;
    }
    out.push(
      <line
        key={`b${beat}`}
        x1={xOf(es[0].at)}
        x2={xOf(es[es.length - 1].at)}
        y1={foot}
        y2={foot}
        className="tab-beam"
      />,
    );
    es.forEach((e, i) => {
      if (base(e.len) !== 1) return;
      const x = xOf(e.at);
      const next = es[i + 1] && base(es[i + 1].len) === 1;
      const prev = es[i - 1] && base(es[i - 1].len) === 1;
      if (next)
        out.push(
          <line
            key={`bb${beat}-${i}`}
            x1={x}
            x2={xOf(es[i + 1].at)}
            y1={foot - 5}
            y2={foot - 5}
            className="tab-beam"
          />,
        );
      else if (!prev)
        out.push(
          <line
            key={`bb${beat}-${i}`}
            x1={x}
            x2={x + (i ? -6 : 6)}
            y1={foot - 5}
            y2={foot - 5}
            className="tab-beam"
          />,
        );
    });
  }
  return <>{out}</>;
}

/** Small rest marks: a bar for half and whole, a zigzag for a quarter, a hook for eighths and sixteenths. */
function Rest({ x, y, len }: { x: number; y: number; len: number }) {
  if (len >= 8)
    return (
      <rect
        x={x - 4}
        y={len >= 16 ? y - 3 : y}
        width={8}
        height={3}
        className="tab-rest"
      />
    );
  if (len >= 4)
    return (
      <path
        d={`M${x - 1} ${y - 8} l3 4 l-3 3 l3 4 l-3 1`}
        className="tab-rest-line"
      />
    );
  return (
    <g className="tab-rest-line">
      <circle cx={x - 2} cy={y - 4} r={1.4} className="tab-rest" />
      <path d={`M${x - 2} ${y - 3} q3 1 4 -2 l-3 9`} />
    </g>
  );
}
