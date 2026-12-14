"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { engineState, getEngine, startAudio } from "@/lib/audio/engine";
import { parsePick, parseStrum } from "@/lib/audio/scheduler";
import { emitLoop, play, primaryPlayable, registerPlayable, setLive, stop, useAudioFrame, useEngineState, usePosition, useScreen, useUid } from "@/lib/client";
import { ChordSteps } from "@/lib/drills";
import type { LogSummary } from "@/lib/practice";
import { asInstrument, chordInfo, STRING_NAMES, type Instrument } from "@/lib/theory";
import { ChordLane, progBeat } from "./lane";
import { readChord, startMic, stopMic } from "@/lib/listen";
import { PlayAlongGrader } from "@/lib/playalong";
import { browserKV, logSession } from "@/lib/practice";
import { VISUAL_LEAD } from "@/lib/audio/engine";
import { ChordChart, ChordDiagramView, ChordName, PlayIcon, spokenChord, STONE, StopIcon } from "./music";

export type ChordInput = string | { name?: string; roman?: string; beats?: number };
export function normChords(chords: unknown, beats = 4): { name: string; roman: string; beats: number }[] {
  const list = Array.isArray(chords) ? chords : (chords as any)?.chords ?? [];
  return (list as ChordInput[])
    .map((c) => (typeof c === "string" ? { name: c, roman: "", beats } : { name: c?.name ?? "", roman: c?.roman ?? "", beats: c?.beats ?? beats }))
    .map((c) => ({ ...c, name: chordInfo(c.name)?.name ?? "" }))
    .filter((c) => c.name);
}

// ---------------------------------------------------------------------------
// Progression timeline

export function ProgressionTimelineView({ chords, beats = 4, instrument: rawInstrument, diagrams = false, title, wait = false }: { chords: unknown; beats?: number; instrument?: Instrument; diagrams?: boolean; title?: string; wait?: boolean }) {
  const instrument = asInstrument(rawInstrument);
  const id = useUid("prog");
  const list = useMemo(() => normChords(chords, beats), [JSON.stringify(chords), beats]);
  const st = useEngineState();
  const mine = st.playing && st.source === id;
  const pos = usePosition(mine);
  const { announce, reducedMotion } = useScreen();
  const label = title || list.map((c) => c.name).join(" ");
  const spec = () => ({ chords: list.map((c) => ({ name: c.name, beats: c.beats })), instrument, source: id, countIn: 1 });
  const specRef = useRef(spec);
  specRef.current = spec;
  useEffect(() => {
    if (!list.length) return;
    return registerPlayable({ id, label, spec: () => specRef.current() });
  }, [id, label, list.length]);

  const cur = mine && pos && !pos.countIn ? pos.chordIdx : -1;
  const counting = mine && pos?.countIn ? pos.beat + 1 : 0;
  const lastAnnounced = useRef(-1);
  useEffect(() => {
    if (cur >= 0 && cur !== lastAnnounced.current && list[cur]) {
      lastAnnounced.current = cur;
      if (list[cur].name !== list[(cur - 1 + list.length) % list.length]?.name) announce(spokenChord(list[cur].name));
    }
  }, [cur]);

  // Playhead inside the current tile, driven by the audio clock.
  const tiles = useRef<(HTMLDivElement | null)[]>([]);
  const chordStart = useRef({ idx: -1, time: 0 });
  useAudioFrame((now) => {
    const e = getEngine();
    const p = e?.position();
    if (!p || p.countIn) return;
    if (p.chordIdx !== chordStart.current.idx || p.time < chordStart.current.time) {
      // Walk back through history to the first step of this chord.
      const h = e!.scheduler?.history ?? [];
      let t = p.time;
      for (let i = h.length - 1; i >= 0; i--) {
        if (h[i].time > p.time) continue;
        if (h[i].chordIdx !== p.chordIdx || h[i].countIn) break;
        t = h[i].time;
      }
      chordStart.current = { idx: p.chordIdx, time: t };
    }
    const c = list[p.chordIdx];
    if (!c) return;
    const frac = Math.max(0, Math.min(1, (now - chordStart.current.time) / ((c.beats * 60) / p.bpm)));
    const el = tiles.current[p.chordIdx];
    if (el) el.style.setProperty("--p", frac.toFixed(4));
  }, mine);

  const range = st.loopRange && mine ? st.loopRange : null;
  const gridH = useRef<number | undefined>(undefined);
  const toggle = async () => (mine ? stop() : play(spec()));

  // ---- play along: the instrument goes quiet (clicks stay), the mic grades each chord the lane passes
  const [along, setAlong] = useState(false);
  const [alongErr, setAlongErr] = useState("");
  const [heard, setHeard] = useState<{ name: string; level: number; match: boolean } | null>(null);
  const [, setGraded] = useState(0);
  const [lastScore, setLastScore] = useState<{ clean: number; total: number } | null>(null);
  const grader = useRef(new PlayAlongGrader());
  const best = useRef<{ clean: number; total: number } | null>(null);
  const alongStart = useRef(0);
  const lastRead = useRef(0);
  const alongStarts = useMemo(() => {
    let b = 0;
    return list.map((c) => ((b += c.beats), b - c.beats));
  }, [list]);
  const alongCache = useRef({ key: "", seq: 0 });
  const endAlong = () => {
    const g = grader.current;
    const last = g.close();
    // the best complete loop counts; a loop cut short only counts if no loop was completed
    if (last && !best.current) {
      const sc = g.score(Number(last.key.split(":")[0]));
      if (sc.total) best.current = sc;
    }
    const minutes = (performance.now() - alongStart.current) / 60000;
    if (best.current && minutes > 0.05)
      logSession(browserKV(), { minutes, bpm: engineState().bpm, title: `${title || "Play-along"}: ${best.current.clean} of ${best.current.total} clean` });
    getEngine()?.setBacking(true);
    stopMic();
    setAlong(false);
    setHeard(null);
  };
  const startAlong = async () => {
    setAlongErr("");
    try {
      const e = await startAudio();
      await startMic(e.ctx as AudioContext);
      grader.current = new PlayAlongGrader();
      best.current = null;
      setLastScore(null);
      alongStart.current = performance.now();
      e.setBacking(false);
      e.setMetronome(true);
      setAlong(true);
      if (!mine) await play(spec());
    } catch (x) {
      setAlongErr((x as Error)?.name === "NotAllowedError" ? "Microphone blocked. Allow it in the address bar, then try again." : "No microphone found.");
    }
  };
  // playback ended (stop, end of the progression, another part took over): grade, log, give the sound back
  useEffect(() => {
    if (!mine && along) endAlong();
  }, [mine]);
  const alongRef = useRef(false);
  alongRef.current = along;
  const endRef = useRef(endAlong);
  endRef.current = endAlong;
  useEffect(() => () => void (alongRef.current && endRef.current()), []);
  useAudioFrame((now) => {
    if (now - lastRead.current < 0.08) return;
    lastRead.current = now;
    const p = getEngine()?.position();
    if (!p || p.countIn) return;
    const c = list[p.chordIdx];
    if (!c) return;
    const r = readChord(c.name);
    const beat = progBeat(p, now + VISUAL_LEAD, alongStarts, alongCache.current);
    const done = grader.current.feed(p.loopIdx, p.chordIdx, Math.max(0, (beat - alongStarts[p.chordIdx]) / c.beats), r.match);
    setHeard({ name: r.level > 0.004 ? r.heard : "", level: r.level, match: r.match });
    if (!done) return;
    setGraded((n) => n + 1);
    const loopDone = Number(done.key.split(":")[0]);
    if (loopDone !== p.loopIdx) {
      const sc = grader.current.score(loopDone);
      setLastScore(sc);
      if (!best.current || sc.clean / sc.total > best.current.clean / best.current.total) best.current = sc;
      announce(`${sc.clean} of ${sc.total} chords clean`);
      emitLoop({ source: id, loop: loopDone, score: sc });
    }
  }, mine && along);
  // without the mic, a finished loop still tells a speed trainer to move on
  const loopSeen = useRef(0);
  useEffect(() => {
    if (!mine || !pos || pos.countIn) return void (loopSeen.current = 0);
    if (pos.loopIdx > loopSeen.current) {
      loopSeen.current = pos.loopIdx;
      if (!along) emitLoop({ source: id, loop: pos.loopIdx - 1, score: null });
    }
  }, [mine, pos?.loopIdx]);

  // ---- wait mode: no clock, the screen waits on each chord until the mic hears it
  const [waitOn, setWaitOn] = useState(!!wait);
  useEffect(() => setWaitOn(!!wait), [wait]);
  const [steps, setSteps] = useState<ChordSteps | null>(null);
  const [stepHeard, setStepHeard] = useState("");
  const [stepDone, setStepDone] = useState<{ seconds: number; slowest: { from: string; to: string; s: number } | null } | null>(null);
  const [, stepTick] = useState(0);
  const stepStart = useRef(0);
  const endSteps = (finished: boolean) => {
    const s = steps;
    stopMic();
    setSteps(null);
    setStepHeard("");
    if (!s || !finished) return;
    const seconds = (performance.now() - stepStart.current) / 1000;
    let slowest: { from: string; to: string; s: number } | null = null;
    s.times.forEach((t, i) => {
      if (i > 0 && (!slowest || t > slowest.s)) slowest = { from: list[i - 1].name, to: list[i].name, s: t };
    });
    setStepDone({ seconds, slowest });
    getEngine()?.success();
    logSession(browserKV(), { minutes: seconds / 60, bpm: 0, title: `${title || "Progression"} at my pace: ${list.length} chords in ${Math.round(seconds)} s` });
    announce(`All ${list.length} chords, ${Math.round(seconds)} seconds`);
  };
  const startSteps = async () => {
    setAlongErr("");
    try {
      if (mine) stop();
      const e = await startAudio();
      await startMic(e.ctx as AudioContext);
      stepStart.current = performance.now();
      setStepDone(null);
      setSteps(new ChordSteps(list.map((c) => c.name), performance.now() / 1000));
    } catch (x) {
      setAlongErr((x as Error)?.name === "NotAllowedError" ? "Microphone blocked. Allow it in the address bar, then try again." : "No microphone found.");
    }
  };
  useEffect(() => {
    if (!steps) return;
    const iv = setInterval(() => {
      const r = readChord(steps.target);
      setStepHeard(r.level > 0.004 ? r.heard : "");
      if (steps.feed(r.match, performance.now() / 1000)) {
        if (steps.idx >= list.length) return endSteps(true);
        announce(`Now ${spokenChord(steps.target)}`);
      }
      stepTick((n) => n + 1);
    }, 80);
    return () => clearInterval(iv);
  }, [steps]);
  useEffect(() => () => void (steps && stopMic()), [steps]);
  const stepIdx = steps ? steps.idx : -1;

  const preview = async (name: string) => {
    if (mine) return;
    const e = await startAudio();
    e.strumNow(name, instrument);
  };
  const unique = [...new Set(list.map((c) => c.name))];
  // up to eight bars, each bar is its own chord chart; longer forms keep compact tiles plus one chart per chord
  const charts = list.length <= 8 && instrument !== "piano";
  if (!list.length) return <div className="timeline timeline-empty">Waiting for chords…</div>;
  return (
    <div className={`timeline ${mine ? "is-playing" : ""}`}>
      <div className="timeline-bar">
        <button className={`playbig ${mine ? "on" : ""}`} onClick={toggle} aria-label={mine ? "Stop" : `Play ${label}`} aria-keyshortcuts="Space">
          {mine ? <StopIcon /> : <PlayIcon />}
        </button>
        <div className="timeline-meta">
          <span className="timeline-title">{title || `${list.length} bars`}</span>
          <span className="timeline-sub">
            {mine ? (counting ? `Count-in ${counting}` : `Bar ${cur + 1} of ${list.length}`) : "Space to play, with a one-bar count-in"}
            {along && lastScore ? ` · last loop ${lastScore.clean} of ${lastScore.total} clean` : ""}
          </span>
        </div>
        {!along && !steps && (
          <button className={`chip waitchip ${waitOn ? "on" : ""}`} aria-pressed={waitOn} onClick={() => setWaitOn(!waitOn)} title="No clock: each chord waits until the mic hears it">
            Wait for me
          </button>
        )}
        <button
          className={`btn along ${along || steps ? "on" : ""}`}
          onClick={steps ? () => endSteps(false) : along ? () => stop() : waitOn ? startSteps : startAlong}
          aria-pressed={along || !!steps}
          title={waitOn ? "Each chord waits until the mic hears it" : "The guitar goes quiet, you play, the mic grades every chord"}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
            <rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" fill="currentColor" />
            <path d="M3 8a5 5 0 0 0 10 0M8 13v2" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
          </svg>
          {steps ? "Stop" : along ? "Stop playing along" : waitOn ? "Play at my pace" : "Play along"}
        </button>
        {counting > 0 && (
          <span className="countin" aria-hidden key={counting}>
            {counting}
          </span>
        )}
      </div>
      {alongErr && (
        <p className="part-error" role="alert">
          {alongErr}
        </p>
      )}
      {steps && list[stepIdx] && (
        <div className="waitstage" aria-live="polite">
          <div className="waitstage-now">
            <span className="waitstage-label">Play</span>
            <ChordName name={list[stepIdx].name} className="waitstage-chord" />
            {instrument !== "piano" && <ChordChart chord={list[stepIdx].name} instrument={instrument as "guitar" | "ukulele"} />}
          </div>
          <div className="waitstage-side">
            <span className="waitstage-count">
              Chord {stepIdx + 1} of {list.length}
            </span>
            {list[stepIdx + 1] && (
              <span className="waitstage-next">
                Then <ChordName name={list[stepIdx + 1].name} />
              </span>
            )}
            <span className={`waitstage-heard ${stepHeard === list[stepIdx].name ? "match" : ""}`}>{stepHeard ? `Hearing ${stepHeard}` : "Waiting for you…"}</span>
          </div>
        </div>
      )}
      {stepDone && !steps && (
        <p className="waitstage-done">
          All {list.length} chords in {Math.round(stepDone.seconds)} s.
          {stepDone.slowest && stepDone.slowest.s > 1.5 ? ` Slowest change: ${stepDone.slowest.from} to ${stepDone.slowest.to}, ${stepDone.slowest.s.toFixed(1)} s.` : " Every change under 1.5 s: try it with the clock."}
        </p>
      )}
      {mine && !reducedMotion && list.length > 4 && (
        // the whole form at a glance while the lane shows only what's near: where am I in the song
        <div className="form-map" aria-hidden>
          {list.map((c, i) => (
            <span key={i} className={`${i === cur ? "now" : cur > i ? "past" : ""} ${range && (i < range[0] || i > range[1]) ? "out" : ""}`}>
              <ChordName name={c.name} />
            </span>
          ))}
        </div>
      )}
      {mine && !reducedMotion && (
        <ChordLane list={list} instrument={instrument} pos={pos} range={range} minHeight={gridH.current} along={along ? { grades: grader.current.grades, heard } : null} />
      )}
      {/* while the lane runs, the grid stays in the accessibility tree (visually hidden) */}
      <div
        className={`tiles ${charts ? "charts" : ""} ${mine && !reducedMotion ? "sr-only" : ""}`}
        style={{ ["--rows" as string]: Math.ceil(list.length / 4) }}
        role="list"
        aria-label="Progression"
        ref={(el) => {
          if (el && !(mine && !reducedMotion)) gridH.current = el.offsetHeight;
        }}
      >
        {list.map((c, i) => (
          <div
            role="listitem"
            key={i}
            ref={(el) => {
              tiles.current[i] = el;
            }}
            className={`tile ${i === cur || i === stepIdx ? "now" : ""} ${steps && i < stepIdx ? "g-clean" : ""} ${range && i >= range[0] && i <= range[1] ? "inloop" : ""} ${range && (i < range[0] || i > range[1]) ? "outloop" : ""}`}
            style={{ ["--beats" as string]: c.beats }}
          >
            <button className="tile-hit" onClick={() => preview(c.name)} aria-label={`Bar ${i + 1}, ${spokenChord(c.name)}${c.roman ? `, ${c.roman}` : ""}`} aria-current={i === cur ? "true" : undefined}>
              <span className="tile-top">
                <ChordName name={c.name} className="tile-chord" />
                {c.roman && <span className="tile-roman">{c.roman.replace(/b(?=[IV])/g, "♭")}</span>}
              </span>
              {charts && (
                <span className="tile-chart" aria-hidden>
                  <ChordChart chord={c.name} instrument={instrument as "guitar" | "ukulele"} />
                </span>
              )}
              <span className="tile-beats" aria-hidden>
                {Array.from({ length: Math.min(8, c.beats) }, (_, b) => (
                  <i key={b} className={i === cur && pos && Math.floor(((pos.slotInBar ?? 0) / Math.max(1, (getEngine()?.scheduler?.slotsPerBeat ?? 2)))) === b ? "on" : ""} />
                ))}
              </span>
              <span className="tile-head" aria-hidden />
            </button>
          </div>
        ))}
      </div>
      {diagrams && !charts && (
        <div className="timeline-diagrams">
          {unique.map((n) => (
            <ChordDiagramView key={n} chord={n} instrument={instrument} size="sm" />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Strum grid

const COUNT: Record<number, string[]> = {
  4: ["1", "2", "3", "4"],
  6: ["1", "&", "2", "&", "3", "&"],
  8: ["1", "&", "2", "&", "3", "&", "4", "&"],
  12: ["1", "trip", "let", "2", "trip", "let", "3", "trip", "let", "4", "trip", "let"],
  16: ["1", "e", "&", "a", "2", "e", "&", "a", "3", "e", "&", "a", "4", "e", "&", "a"],
};
const NEXT: Record<string, string> = { D: "U", U: "x", x: "-", "-": "D", d: "U", u: "x" };
const STRUM_LABEL: Record<string, string> = { D: "down", U: "up", d: "soft down", u: "soft up", x: "muted chuck", "-": "rest" };

export function StrumGridView({ pattern, setPattern, shuffle, setShuffle, label }: { pattern: string; setPattern: (p: string) => void; shuffle: boolean; setShuffle: (b: boolean) => void; label?: string }) {
  const cells = parseStrum(pattern) ?? "D-DU-UDU".split("");
  const st = useEngineState();
  const active = st.playing && st.mode === "strum";
  const pos = usePosition(active);
  useEffect(() => {
    const p = cells.join("");
    setLive((e) => e.setPattern(p), { tokens: cells, mode: "strum" });
  }, [cells.join("")]);
  useEffect(() => {
    setLive((e) => e.setSwing(shuffle ? 1 : 0), { swing: shuffle ? 1 : 0 });
  }, [shuffle]);
  const counts = COUNT[cells.length] ?? cells.map((_, i) => String(i + 1));
  const set = (i: number) => {
    const next = cells.slice();
    next[i] = NEXT[next[i]] ?? "D";
    setPattern(next.join(""));
  };
  return (
    <div className="strumgrid">
      <div className="part-row">
        <span className="part-label">{label || "Strum pattern"}</span>
        <button className={`chip ${shuffle ? "on" : ""}`} aria-pressed={shuffle} onClick={() => setShuffle(!shuffle)}>
          {shuffle ? "Shuffle feel" : "Straight feel"}
        </button>
      </div>
      <div className="strum-cells" role="group" aria-label="Strum pattern, click a step to change it">
        {cells.map((c, i) => {
          const now = active && pos && !pos.countIn && pos.slotInBar === i;
          return (
            <button key={i} className={`scell s-${c === "-" ? "rest" : c} ${now ? "now" : ""} ${i % (cells.length / (cells.length === 6 ? 3 : 4)) === 0 ? "onbeat" : ""}`} onClick={() => set(i)} aria-label={`Step ${i + 1}, count ${counts[i]}: ${STRUM_LABEL[c]}`}>
              <span className="scell-glyph" aria-hidden>
                {c === "D" || c === "d" ? <Arrow down /> : c === "U" || c === "u" ? <Arrow /> : c === "x" ? "×" : "·"}
              </span>
              <span className="scell-count" aria-hidden>
                {counts[i]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Arrow({ down }: { down?: boolean }) {
  return (
    <svg viewBox="0 0 20 28" width="16" height="22" aria-hidden style={{ transform: down ? "none" : "rotate(180deg)" }}>
      <path d="M10 2v20M3.5 15.5 10 23l6.5-7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Pick pattern

export function PickPatternView({ pattern, setPattern, instrument: rawInstrument }: { pattern: string; setPattern: (p: string) => void; instrument?: Instrument }) {
  const instrument = asInstrument(rawInstrument);
  const tokens = parsePick(pattern) ?? "B 3 2 1 2 3 A 3".split(" ");
  const st = useEngineState();
  const active = st.playing && st.mode === "pick";
  const pos = usePosition(active);
  useEffect(() => {
    setLive((e) => e.setPattern(tokens.join(" ")), { tokens, mode: "pick" });
  }, [tokens.join(" ")]);
  const strings = instrument === "piano" ? 4 : instrument === "ukulele" ? 4 : 6;
  const names = instrument === "piano" ? ["Top", "2nd", "3rd", "4th"] : [...STRING_NAMES[instrument]].reverse();
  const lanes = [...Array.from({ length: strings }, (_, i) => String(i + 1)), "A", "B"];
  const laneName = (l: string, i: number) => (l === "B" ? "Bass" : l === "A" ? "Alt bass" : names[i]);
  const toggle = (slot: number, lane: string) => {
    const next = tokens.slice();
    const parts = next[slot] === "-" ? [] : next[slot].split("+");
    const has = parts.includes(lane);
    const np = has ? parts.filter((x) => x !== lane) : [...parts, lane].slice(-2);
    next[slot] = np.length ? np.join("+") : "-";
    setPattern(next.join(" "));
  };
  const counts = COUNT[tokens.length] ?? tokens.map((_, i) => String(i + 1));
  return (
    <div className="pickpattern">
      <div className="part-row">
        <span className="part-label">Picking pattern</span>
        <span className="part-hint">{instrument === "piano" ? "Left hand bass, right hand chord tones" : "B = bass string of the chord"}</span>
      </div>
      <div className="pick-grid" style={{ gridTemplateColumns: `3.4rem repeat(${tokens.length}, minmax(0, 1fr))` }} role="grid" aria-label="Picking pattern">
        {lanes.map((lane, li) => (
          <div className="pick-row" role="row" key={lane} style={{ display: "contents" }}>
            <span className={`pick-lane ${lane === "B" || lane === "A" ? "bass" : ""}`} role="rowheader">
              {laneName(lane, li)}
            </span>
            {tokens.map((t, si) => {
              const on = t.split("+").includes(lane);
              const now = active && pos && !pos.countIn && pos.slotInBar === si;
              return (
                <button key={si} role="gridcell" style={{ ["--c" as string]: STONE[li] }} className={`pcell ${on ? "on" : ""} ${now ? "now" : ""} ${lane === "B" || lane === "A" ? "bass" : ""}`} aria-pressed={on} aria-label={`Step ${si + 1}, ${laneName(lane, li)}`} onClick={() => toggle(si, lane)}>
                  <span aria-hidden />
                </button>
              );
            })}
          </div>
        ))}
        <span />
        {tokens.map((_, i) => (
          <span key={`c${i}`} className="pick-count" aria-hidden>
            {counts[i]}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Metronome

export function MetronomeView({ on, setOn, beats = 4 }: { on: boolean; setOn: (b: boolean) => void; beats?: number }) {
  const st = useEngineState();
  const pos = usePosition(st.playing);
  const pushed = useRef<boolean | null>(null);
  useEffect(() => {
    // Only follow changes made elsewhere (the M key), never echo our own push.
    const cur = engineState().metronome; // the live value, not this render's snapshot
    if (pushed.current !== null && cur !== pushed.current) {
      pushed.current = cur;
      setOn(cur);
    }
  }, [st.metronome]);

  useEffect(() => {
    pushed.current = on;
    setLive((e) => e.setMetronome(on), { metronome: on });
  }, [on]);
  const beat = st.playing && pos ? pos.beat : -1;
  const solo = st.playing && st.mode === "metronome";
  const n = Math.max(2, Math.min(7, beats));
  return (
    <div className="metronome">
      <div className="part-row">
        <span className="part-label">Metronome</span>
        <label className="switch">
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} aria-keyshortcuts="M" />
          <span aria-hidden />
          {on ? "Click on" : "Click off"}
        </label>
      </div>
      <div className="pips" aria-hidden>
        {Array.from({ length: n }, (_, i) => (
          <span key={i} className={`pip ${i === 0 ? "accent" : ""} ${beat === i && (on || solo) ? "now" : ""} ${beat === i && pos?.countIn ? "count" : ""}`} />
        ))}
      </div>
      {!st.playing || solo ? (
        <button className={`btn ${solo ? "btn-stop" : ""}`} onClick={() => (solo ? stop() : play({ mode: "metronome", countIn: 0, beatsPerBar: n, source: "metronome" }))}>
          {solo ? <StopIcon /> : <PlayIcon />} {solo ? "Stop click" : "Click only"}
        </button>
      ) : (
        <span className="part-hint">Accent on 1, follows the tempo</span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tempo slider

const MARKINGS: [number, string][] = [
  [40, "Grave"], [55, "Largo"], [66, "Adagio"], [76, "Andante"], [108, "Moderato"], [120, "Allegro"], [168, "Vivace"], [200, "Presto"],
];
const marking = (b: number) => [...MARKINGS].reverse().find(([m]) => b >= m)?.[1] ?? "Grave";

export function TempoSliderView({ bpm, setBpm, min, max, rampTo, rampStep: rawStep }: { bpm: number; setBpm: (b: number) => void; min?: number | null; max?: number | null; rampTo?: number | null; rampStep?: number | null }) {
  const st = useEngineState();
  const rampStep = rawStep ?? 5;
  const lo = Math.max(30, Math.min(min ?? 40, 230));
  const hi = Math.min(240, Math.max(max ?? 200, lo + 10));
  const value = Math.max(lo, Math.min(hi, Math.round(Number(bpm) || 80)));
  const [ramp, setRamp] = useState(false);
  const pushed = useRef<number | null>(null);
  useEffect(() => {
    // Ramps and the arrow keys change the engine tempo: follow them, never echo our own push.
    const cur = engineState().bpm; // the live value, not this render's snapshot
    if (pushed.current !== null && cur !== pushed.current) {
      pushed.current = cur;
      if (cur >= lo && cur <= hi) setBpm(cur);
    }
  }, [st.bpm]);

  useEffect(() => {
    pushed.current = value;
    setLive((e) => e.setBpm(value), { bpm: value });
  }, [value]);
  useEffect(() => {
    const r = ramp && rampTo ? { step: Math.max(1, rampStep), max: Math.min(240, rampTo), every: 1 } : null;
    setLive((e) => e.setRamp(r), { ramp: r });
  }, [ramp, rampTo, rampStep]);
  const pct = ((value - lo) / (hi - lo)) * 100;
  return (
    <div className={`tempo ${st.playing ? "is-playing" : ""}`} style={{ ["--swing" as string]: `${(120 / value).toFixed(3)}s` }}>
      <div className="tempo-read">
        <svg className="tempo-pend" viewBox="0 0 40 56" aria-hidden>
          <path d="M8 54 L14 6 Q20 1 26 6 L32 54 Z" className="tempo-pend-body" />
          <g className="tempo-pend-arm">
            <line x1="20" y1="48" x2="20" y2="10" />
            <rect x="16" y={10 + ((value - lo) / (hi - lo)) * 26} width="8" height="6" rx="1.5" />
          </g>
        </svg>
        <span className="tempo-num" aria-hidden>
          {value}
        </span>
        <span className="tempo-unit" aria-hidden>
          bpm
          <em>{marking(value)}</em>
        </span>
      </div>
      <div className="tempo-ctl">
        <button className="iconbtn" onClick={() => setBpm(Math.max(lo, value - 5))} aria-label="5 bpm slower" aria-keyshortcuts="ArrowLeft">
          −
        </button>
        <input
          type="range"
          className="slider"
          min={lo}
          max={hi}
          step={1}
          value={value}
          onChange={(e) => setBpm(Number(e.target.value))}
          aria-label="Tempo"
          aria-valuetext={`${value} beats per minute, ${marking(value)}`}
          style={{ ["--pct" as string]: `${pct}%` }}
        />
        <button className="iconbtn" onClick={() => setBpm(Math.min(hi, value + 5))} aria-label="5 bpm faster" aria-keyshortcuts="ArrowRight">
          +
        </button>
      </div>
      <div className="tempo-scale" aria-hidden>
        {MARKINGS.filter(([m]) => m > lo && m < hi).map(([m, name]) => (
          <span key={name} className={marking(value) === name ? "on" : ""} style={{ left: `${((m - lo) / (hi - lo)) * 100}%` }}>
            {name}
          </span>
        ))}
      </div>
      {rampTo ? (
        <button className={`chip ramp ${ramp ? "on" : ""}`} aria-pressed={ramp} onClick={() => setRamp(!ramp)}>
          Ramp +{rampStep} each loop, up to {rampTo}
        </button>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Loop range

export function LoopRangeView({ range, setRange, chords }: { range: number[] | null; setRange: (r: number[] | null) => void; chords: unknown }) {
  const list = normChords(chords);
  const valid = Array.isArray(range) && range.length === 2 && list.length > 0;
  const [a, b] = valid ? [Math.max(0, Math.min(range![0], range![1])), Math.min(list.length - 1, Math.max(range![0], range![1]))] : [0, list.length - 1];
  const [anchor, setAnchor] = useState<number | null>(null);
  useEffect(() => {
    const r: [number, number] | null = valid ? [a, b] : null;
    setLive((e) => e.setLoopRange(r), { loopRange: r });
  }, [valid, a, b]);
  useEffect(() => () => setLive((e) => e.setLoopRange(null), { loopRange: null }), []);
  const pick = (i: number) => {
    if (anchor === null) {
      setAnchor(i);
      setRange([i, i]);
    } else {
      setRange([Math.min(anchor, i), Math.max(anchor, i)]);
      setAnchor(null);
    }
  };
  return (
    <div className="looprange">
      <div className="part-row">
        <span className="part-label">Loop</span>
        <span className="part-hint">{anchor !== null ? "Now pick the last bar" : valid ? `Bars ${a + 1}–${b + 1}` : "Whole progression"}</span>
        {valid && (
          <button className="chip" onClick={() => (setRange(null), setAnchor(null))}>
            Loop all
          </button>
        )}
      </div>
      <div className="loop-chips" role="group" aria-label="Choose bars to loop">
        {list.map((c, i) => (
          <button key={i} className={`lchip ${valid && i >= a && i <= b ? "in" : ""} ${valid && i === a ? "first" : ""} ${valid && i === b ? "last" : ""}`} aria-pressed={valid && i >= a && i <= b} aria-label={`Bar ${i + 1}, ${spokenChord(c.name)}`} onClick={() => pick(i)}>
            <ChordName name={c.name} />
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Counter and timer

export function CounterView({ label, count, setCount, target, step: rawStep }: { label: string; count: number; setCount: (n: number) => void; target?: number; step?: number }) {
  const step = rawStep ?? 1;
  const n = Math.max(0, Number(count) || 0);
  const [bump, setBump] = useState(0);
  const inc = () => {
    setCount(n + step);
    setBump((b) => b + 1);
  };
  const done = target && n >= target;
  return (
    <div className={`counter ${done ? "done" : ""}`}>
      <span className="part-label">{label}</span>
      <div className="counter-row">
        <span className="counter-num" key={bump} aria-live="polite">
          {n}
          {target ? <small>/{target}</small> : null}
        </span>
        <button className="counter-plus" onClick={inc} aria-label={`Add ${step} to ${label}`}>
          +{step}
        </button>
      </div>
      {target ? (
        <span className="meter" aria-hidden>
          <i style={{ width: `${Math.min(100, (n / target) * 100)}%` }} />
        </span>
      ) : null}
      <button className="linkbtn" onClick={() => setCount(0)} aria-label={`Reset ${label}`}>
        Reset
      </button>
    </div>
  );
}

export function TimerView({ seconds, label, withPlayback }: { seconds?: number; label?: string; withPlayback?: boolean }) {
  const total = Math.max(5, Math.min(3600, Math.round(seconds ?? 60)));
  const [left, setLeft] = useState(total);
  const [running, setRunning] = useState(false);
  const endAt = useRef(0);
  useEffect(() => setLeft(total), [total]);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const l = Math.max(0, (endAt.current - performance.now()) / 1000);
      setLeft(l);
      if (l <= 0) {
        setRunning(false);
        getEngine()?.success();
        if (withPlayback) stop();
      }
    }, 100);
    return () => clearInterval(id);
  }, [running, withPlayback]);
  const start = async () => {
    endAt.current = performance.now() + left * 1000;
    setRunning(true);
    const e = await startAudio();
    if (withPlayback && !e.state.playing) {
      const p = primaryPlayable();
      if (p) await e.play(p.spec());
    }
  };
  const pause = () => {
    setRunning(false);
    if (withPlayback) stop();
  };
  const r = 34;
  const c = 2 * Math.PI * r;
  const frac = left / total;
  const mm = Math.floor(Math.ceil(left) / 60);
  const ss = String(Math.ceil(left) % 60).padStart(2, "0");
  return (
    <div className={`timer ${left <= 0 ? "done" : ""}`}>
      <span className="part-label">{label || "Timer"}</span>
      <div className="timer-body">
        <svg viewBox="0 0 80 80" className="timer-ring" aria-hidden>
          <circle cx="40" cy="40" r={r} className="track" />
          <circle cx="40" cy="40" r={r} className="fill" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} />
        </svg>
        <span className="timer-num" role="timer" aria-live="off">
          {left <= 0 ? "Time" : `${mm}:${ss}`}
        </span>
      </div>
      <div className="timer-ctl">
        {running ? (
          <button className="btn" onClick={pause}>
            Pause
          </button>
        ) : (
          <button className="btn btn-primary" onClick={left <= 0 ? () => setLeft(total) : start}>
            {left <= 0 ? "Again" : left < total ? "Resume" : "Start"}
          </button>
        )}
        {left < total && !running && left > 0 && (
          <button className="linkbtn" onClick={() => setLeft(total)}>
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Practice log

export function PracticeLogView({ log }: { log: Partial<LogSummary> | null | undefined }) {
  const week = log?.week ?? [];
  const max = Math.max(10, ...week.map((d) => d.minutes));
  // Nothing logged yet: say how it fills instead of showing 0 / 0 / —.
  if (!log?.streakDays && !log?.minutesToday && !log?.bestBpm && !week.some((d) => d.minutes))
    return (
      <div className="plog">
        <p className="plog-empty">Nothing logged yet. Play a screen for a minute and your streak, minutes and best tempo show up here.</p>
      </div>
    );
  return (
    <div className="plog">
      <div className="plog-stats">
        <div>
          <span className="plog-num">{log?.streakDays ?? 0}</span>
          <span className="plog-cap">day streak</span>
        </div>
        <div>
          <span className="plog-num">{Math.round(log?.minutesToday ?? 0)}</span>
          <span className="plog-cap">min today</span>
        </div>
        <div>
          <span className="plog-num">{log?.bestBpm || "—"}</span>
          <span className="plog-cap">best bpm</span>
        </div>
      </div>
      <div className="plog-week" role="img" aria-label={`This week: ${week.map((d) => `${d.label} ${Math.round(d.minutes)} minutes`).join(", ")}`}>
        {week.map((d) => (
          <div key={d.day} className={`wbar ${d.today ? "today" : ""}`}>
            <span className="wbar-col">
              <i style={{ height: `${Math.max(d.minutes ? 8 : 2, (d.minutes / max) * 100)}%` }} />
            </span>
            <span className="wbar-lab">{d.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
