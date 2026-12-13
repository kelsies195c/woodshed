"use client";
// Drills that listen: one-minute changes, a speed trainer, a fretboard quiz, a backing band and a timing meter.
import { useEffect, useMemo, useRef, useState } from "react";
import { engineState, getEngine, startAudio } from "@/lib/audio/engine";
import {
  onLoop,
  primaryPlayable,
  setLive,
  useAudioFrame,
  useEngineState,
  usePosition,
  useScreen,
} from "@/lib/client";
import {
  BAND_STYLES,
  bandHits,
  ChordSteps,
  findOnset,
  GROOVES,
  gradeOnset,
  median,
  nextTempo,
  ON_TIME_MS,
  perMinute,
  quizHit,
  quizItem,
  type BandStyle,
  type QuizItem,
  type TimingHit,
} from "@/lib/drills";
import { demoOn, micAnalyser, readChord, readPitch } from "@/lib/listen";
import { browserKV, logSession } from "@/lib/practice";
import {
  asInstrument,
  chordInfo,
  STRING_NAMES,
  TUNINGS,
  type Instrument,
} from "@/lib/theory";
import { useMic } from "./listen";
import { ChordChart, ChordName, spokenChord, STONE } from "./music";

const READ_MS = 80;
const best = {
  get: (k: string) =>
    Number(
      (typeof localStorage !== "undefined" &&
        localStorage.getItem(`woodshed.best.${k}`)) ||
        0,
    ),
  set: (k: string, v: number) =>
    typeof localStorage !== "undefined" &&
    localStorage.setItem(`woodshed.best.${k}`, String(v)),
};

/** Read the mic every READ_MS while active (no music is playing, so no audio frame to ride on). */
function useEvery(fn: () => void, active: boolean) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => ref.current(), READ_MS);
    return () => clearInterval(id);
  }, [active]);
}

// ---------------------------------------------------------------------------
// One-minute changes

export function ChangeChallengeView({
  chords,
  seconds: secs,
  instrument: rawInst,
}: {
  chords: string[];
  seconds?: number | null;
  instrument?: Instrument | null;
}) {
  // props arrive as null while an answer streams in, so no destructuring defaults
  const instrument = asInstrument(rawInst);
  const seconds = secs ?? 60;
  const list = useMemo(
    () =>
      (Array.isArray(chords) ? chords : [])
        .map((c) => chordInfo(String(c))?.name ?? "")
        .filter(Boolean)
        .slice(0, 4),
    [JSON.stringify(chords)],
  );
  const total = Math.max(10, Math.min(300, Math.round(seconds)));
  const key = `changes.${list.join("-")}.${total}`;
  const mic = useMic();
  const { announce } = useScreen();
  const [run, setRun] = useState<{ steps: ChordSteps; endAt: number } | null>(
    null,
  );
  const [, tick] = useState(0);
  const [heard, setHeard] = useState("");
  const [result, setResult] = useState<{
    count: number;
    best: number;
    isBest: boolean;
  } | null>(null);
  const [pulse, setPulse] = useState(0);
  const record = useMemo(() => best.get(key), [key, result]);
  const left = run
    ? Math.max(0, (run.endAt - performance.now()) / 1000)
    : total;

  const finish = (r: NonNullable<typeof run>) => {
    const prev = best.get(key);
    const isBest = r.steps.count > prev;
    if (isBest) best.set(key, r.steps.count);
    setResult({
      count: r.steps.count,
      best: Math.max(prev, r.steps.count),
      isBest,
    });
    if (r.steps.count)
      logSession(browserKV(), {
        minutes:
          (total - Math.max(0, (r.endAt - performance.now()) / 1000)) / 60,
        bpm: 0,
        title: `Changes ${list.join("–")}: ${r.steps.count} in ${total} s`,
      });
    getEngine()?.success();
    announce(`${r.steps.count} clean changes${isBest ? ", a new best" : ""}`);
    setRun(null);
  };
  useEvery(() => {
    if (!run) return;
    const now = performance.now();
    if (now >= run.endAt) return finish(run);
    const r = readChord(run.steps.target);
    setHeard(r.level > 0.004 ? r.heard : "");
    if (run.steps.feed(r.match, now / 1000)) setPulse((p) => p + 1);
    tick((n) => n + 1);
  }, !!run && mic.on);

  const start = async () => {
    if (!mic.on) await mic.start();
    setResult(null);
    setRun({
      steps: new ChordSteps(list, performance.now() / 1000),
      endAt: performance.now() + total * 1000,
    });
  };
  if (list.length < 2)
    return (
      <div className="drill drill-empty">
        Needs two chords to switch between.
      </div>
    );
  const steps = run?.steps;
  const cur = steps ? steps.idx % list.length : -1;
  const count = steps?.count ?? result?.count ?? 0;
  return (
    <div className={`drill changes ${run ? "is-on" : ""}`}>
      <div className="drill-head">
        <div>
          <span className="drill-title">
            {list.map((c, i) => (
              <span key={i}>
                {i > 0 && <i className="drill-arrow"> ⇄ </i>}
                <ChordName name={c} />
              </span>
            ))}
          </span>
          <span className="drill-sub">
            Switch as many times as you can in {total} seconds. The mic counts a
            change when the chord rings clean.
          </span>
        </div>
        <span className="drill-best" title="Your best for these chords">
          Best <b>{record || "–"}</b>
        </span>
      </div>
      <div className="changes-stage">
        <div className="changes-charts">
          {list.map((c, i) => (
            <div
              key={c + i}
              className={`changes-card ${i === cur ? "now" : ""} ${steps && i === (cur + 1) % list.length ? "next" : ""}`}
              style={{ ["--c" as string]: STONE[i % STONE.length] }}
            >
              <ChordName name={c} className="changes-name" />
              {instrument !== "piano" && (
                <ChordChart
                  chord={c}
                  instrument={instrument as "guitar" | "ukulele"}
                />
              )}
            </div>
          ))}
        </div>
        <div className="changes-score" aria-live="off">
          <svg viewBox="0 0 120 120" className="changes-ring" aria-hidden>
            <circle cx="60" cy="60" r="52" className="ring-bg" />
            <circle
              cx="60"
              cy="60"
              r="52"
              className="ring-fg"
              style={{ strokeDashoffset: `${(1 - left / total) * 326.7}` }}
            />
          </svg>
          <b key={pulse} className="changes-count">
            {count}
          </b>
          <span className="changes-left">
            {run
              ? `${Math.ceil(left)} s`
              : result
                ? `${perMinute(result.count, total)} per min`
                : `${total} s`}
          </span>
        </div>
      </div>
      <div className="drill-foot">
        {run ? (
          <>
            <span className="drill-heard">
              Play <b>{spokenChord(steps!.target)}</b>
              {heard ? <> · hearing {heard}</> : null}
            </span>
            <button className="btn" onClick={() => finish(run)}>
              Stop
            </button>
          </>
        ) : (
          <>
            <span className="drill-heard">
              {result
                ? result.isBest
                  ? `New best: ${result.count} changes`
                  : `${result.count} changes. Best ${result.best}.`
                : "Headphones help: the mic should hear only you."}
            </span>
            <button className="btn btn-primary" onClick={start}>
              {result ? "Go again" : `Start ${total} seconds`}
            </button>
          </>
        )}
      </div>
      {mic.err && (
        <p className="part-error" role="alert">
          {mic.err}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Speed trainer

export function SpeedTrainerView({
  bpm,
  setBpm,
  from: f0,
  to: t0,
  step: s0,
}: {
  bpm: number;
  setBpm: (b: number) => void;
  from?: number | null;
  to?: number | null;
  step?: number | null;
}) {
  const from = Number(f0 ?? 60);
  const to = Number(t0 ?? from + 30);
  const step = Number(s0 ?? 4);
  const lo = Math.max(30, Math.min(from, to));
  const hi = Math.min(240, Math.max(from, to));
  const s = Math.max(1, Math.min(20, Math.round(step)));
  const [on, setOn] = useState(true);
  const [history, setHistory] = useState<
    { bpm: number; score: { clean: number; total: number } | null }[]
  >([]);
  const { announce } = useScreen();
  const value = Math.max(lo, Math.min(hi, Math.round(Number(bpm) || lo)));
  const reached = useRef(false);
  const apply = (b: number) => {
    setBpm(b);
    setLive((e) => e.setBpm(b), { bpm: b });
  };
  // the trainer owns the tempo: it works with or without a TempoSlider on the screen
  useEffect(() => setLive((e) => e.setBpm(value), { bpm: value }), [value]);
  const live = useRef({ value, on });
  live.current = { value, on };
  useEffect(
    () =>
      onLoop((ev) => {
        if (!live.current.on) return;
        const cur = engineState().bpm || live.current.value;
        const next = nextTempo(cur, lo, hi, s, ev.score);
        setHistory((h) => [...h.slice(-11), { bpm: cur, score: ev.score }]);
        if (next !== cur) {
          apply(next);
          announce(
            next > cur ? `Faster: ${next} bpm` : `Easing off to ${next} bpm`,
          );
        }
        if (next >= hi && !reached.current) {
          reached.current = true;
          getEngine()?.success();
          logSession(browserKV(), {
            minutes: 0,
            bpm: next,
            title: `Speed trainer: reached ${next} bpm`,
          });
        }
      }),
    [lo, hi, s],
  );
  const steps = Math.max(1, Math.round((hi - lo) / s));
  const pct = ((value - lo) / Math.max(1, hi - lo)) * 100;
  const listening = history.some((h) => h.score);
  return (
    <div className={`drill trainer ${value >= hi ? "done" : ""}`}>
      <div className="drill-head">
        <div>
          <span className="drill-title">
            {lo} → {hi} bpm
          </span>
          <span className="drill-sub">
            {listening
              ? `Up ${s} after a clean loop, down ${s} after a rough one.`
              : `Up ${s} bpm each loop. With Play along on, it only climbs when the loop was clean.`}
          </span>
        </div>
        <button
          className={`chip ${on ? "on" : ""}`}
          aria-pressed={on}
          onClick={() => setOn(!on)}
        >
          {on ? "Training" : "Paused"}
        </button>
      </div>
      <div className="trainer-track" style={{ ["--pct" as string]: `${pct}%` }}>
        {Array.from({ length: steps + 1 }, (_, i) => (
          <i
            key={i}
            className={lo + i * s <= value ? "on" : ""}
            style={{ left: `${(i / steps) * 100}%` }}
          />
        ))}
        <b className="trainer-now" aria-hidden>
          {value}
        </b>
      </div>
      <div className="trainer-log" aria-label="Recent loops">
        {history.map((h, i) => (
          <span
            key={i}
            className={
              !h.score
                ? "plain"
                : h.score.total && h.score.clean / h.score.total >= 0.8
                  ? "clean"
                  : "rough"
            }
            style={{
              height: `${20 + ((h.bpm - lo) / Math.max(1, hi - lo)) * 30}px`,
            }}
            title={`${h.bpm} bpm${h.score ? `, ${h.score.clean} of ${h.score.total} clean` : ""}`}
          />
        ))}
        {!history.length && <em>Press play: every loop shows up here.</em>}
      </div>
      <div className="drill-foot">
        <span className="drill-heard">
          {value >= hi
            ? `Target reached: ${hi} bpm`
            : `Next: ${Math.min(hi, value + s)} bpm`}
        </span>
        <button
          className="btn"
          onClick={() => {
            reached.current = false;
            setHistory([]);
            apply(lo);
          }}
        >
          Back to {lo}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fretboard quiz

const ROUND = 10;
export function FretQuizView({
  strings,
  maxFret: mf,
  naturals: nat,
  instrument: rawInst,
}: {
  strings?: number[] | null;
  maxFret?: number | null;
  naturals?: boolean | null;
  instrument?: Instrument | null;
}) {
  const maxFret = mf ?? 12;
  const naturals = nat !== false;
  const inst = rawInst === "ukulele" ? "ukulele" : "guitar";
  const n = TUNINGS[inst].length;
  const pool = useMemo(() => {
    const p = (Array.isArray(strings) ? strings : [])
      .map(Number)
      .filter((x) => x >= 1 && x <= n);
    return p.length ? p : inst === "guitar" ? [6, 5] : [3, 2];
  }, [JSON.stringify(strings), n]);
  const top = Math.max(3, Math.min(15, Math.round(maxFret)));
  const key = `quiz.${inst}.${pool.join("")}.${top}.${naturals ? "n" : "c"}`;
  const mic = useMic();
  const { announce } = useScreen();
  const [item, setItem] = useState<QuizItem | null>(null);
  const [found, setFound] = useState<
    { item: QuizItem; ms: number; shown: boolean }[]
  >([]);
  const [shown, setShown] = useState(false);
  const [heard, setHeard] = useState("");
  const run = useRef(0);
  const askedAt = useRef(0);
  const [done, setDone] = useState<{
    avg: number;
    best: number;
    isBest: boolean;
  } | null>(null);
  const ask = (prev: QuizItem | null) => {
    setItem(quizItem(inst, pool, top, naturals, Math.random, prev));
    setShown(false);
    askedAt.current = performance.now();
    run.current = 0;
  };
  const advance = (it: QuizItem, wasShown: boolean) => {
    const ms = performance.now() - askedAt.current;
    const next = [...found, { item: it, ms, shown: wasShown }];
    setFound(next);
    if (next.length >= ROUND) {
      const fair = next.filter((f) => !f.shown);
      const avg = fair.length
        ? fair.reduce((a, f) => a + f.ms, 0) / fair.length / 1000
        : 0;
      const prev = best.get(key);
      const isBest = fair.length === ROUND && (!prev || avg < prev);
      if (isBest) best.set(key, Math.round(avg * 10) / 10);
      setDone({ avg, best: isBest ? avg : prev, isBest });
      logSession(browserKV(), {
        minutes: next.reduce((a, f) => a + f.ms, 0) / 60000,
        bpm: 0,
        title: `Fretboard notes: ${fair.length} of ${ROUND}, ${avg.toFixed(1)} s each`,
      });
      getEngine()?.success();
      setItem(null);
      return;
    }
    ask(it);
  };
  useEvery(() => {
    if (!item) return;
    const p = readPitch(inst, item.midis[0]);
    setHeard(p.note ? `${p.note}${p.octave}` : "");
    run.current = p.hz && quizHit(item, p.hz) ? run.current + 1 : 0;
    if (run.current >= 3) {
      announce(`${item.note} found`);
      advance(item, shown);
    }
  }, !!item && mic.on);
  const start = async () => {
    if (!mic.on) await mic.start();
    setFound([]);
    setDone(null);
    ask(null);
  };
  const hear = async () => {
    if (!item) return;
    const e = await startAudio();
    e.notesNow([item.midis[0]], inst);
  };
  // the board: frets 0..top, the asked string lit, found notes stay as stones
  const W = 640;
  const H = 34 + n * 22;
  const X = (f: number) => 54 + (f / (top + 0.5)) * (W - 70);
  const Y = (si: number) => 18 + (n - 1 - si) * 22;
  const last = found[found.length - 1];
  const prevBest = best.get(key);
  return (
    <div className={`drill quiz ${item ? "is-on" : ""}`}>
      <div className="drill-head">
        <div>
          <span className="drill-title">
            {item ? (
              <>
                Find <b className="quiz-note">{item.note}</b> on the{" "}
                {STRING_NAMES[inst][item.string]} string
              </>
            ) : (
              "Fretboard notes"
            )}
          </span>
          <span className="drill-sub">
            {item
              ? `Note ${found.length + 1} of ${ROUND}. Play it, the mic checks the exact fret.`
              : `${ROUND} notes on the ${pool.map((s) => STRING_NAMES[inst][n - s]).join(" and ")} string${pool.length > 1 ? "s" : ""}, frets 0 to ${top}.`}
          </span>
        </div>
        <span className="drill-best" title="Your best average time">
          Best <b>{prevBest ? `${prevBest} s` : "–"}</b>
        </span>
      </div>
      <div className="quiz-scroll">
        <svg
          className="quiz-board"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={
            item
              ? `Find ${item.note} on the ${STRING_NAMES[inst][item.string]} string`
              : "Fretboard"
          }
        >
          <rect
            x={X(0)}
            y={6}
            width={W - X(0) - 10}
            height={H - 22}
            rx={4}
            className="quiz-wood"
          />
          {Array.from({ length: top + 1 }, (_, f) => (
            <g key={f}>
              <line
                x1={X(f) + (f ? 0 : 0)}
                x2={X(f)}
                y1={6}
                y2={H - 16}
                className={f ? "quiz-fret" : "quiz-nut"}
              />
              {[3, 5, 7, 9, 12, 15].includes(f) && (
                <text
                  x={(X(f - 1) + X(f)) / 2}
                  y={H - 3}
                  textAnchor="middle"
                  className="quiz-fretnum"
                >
                  {f}
                </text>
              )}
            </g>
          ))}
          {TUNINGS[inst].map((_, si) => (
            <g key={si}>
              <line
                x1={X(0)}
                x2={W - 10}
                y1={Y(si)}
                y2={Y(si)}
                className={`quiz-string ${item?.string === si ? "ask" : ""} ${pool.includes(n - si) ? "in" : "out"}`}
                strokeWidth={
                  inst === "guitar" ? 0.8 + si * -0.1 + (n - si) * 0.3 : 1.2
                }
              />
              <text
                x={10}
                y={Y(si) + 4}
                className={`quiz-sname ${item?.string === si ? "ask" : ""} ${pool.includes(n - si) ? "in" : "out"}`}
              >
                {STRING_NAMES[inst][si]}
              </text>
            </g>
          ))}
          {found.slice(-4).map((f, i) =>
            f.item.frets.map((fr) => (
              <g
                key={`${i}-${fr}`}
                className="quiz-dot old"
                transform={`translate(${fr ? (X(fr - 1) + X(fr)) / 2 : X(0) - 12} ${Y(f.item.string)})`}
              >
                <circle r={9} />
                <text y={3.5} textAnchor="middle">
                  {f.item.note}
                </text>
              </g>
            )),
          )}
          {item &&
            shown &&
            item.frets.map((fr) => (
              <g
                key={fr}
                className="quiz-dot hint"
                transform={`translate(${fr ? (X(fr - 1) + X(fr)) / 2 : X(0) - 12} ${Y(item.string)})`}
                style={{ ["--c" as string]: STONE[0] }}
              >
                <circle r={10} />
                <text y={3.5} textAnchor="middle">
                  {item.note}
                </text>
              </g>
            ))}
        </svg>
      </div>
      <div className="quiz-progress" aria-hidden>
        {Array.from({ length: ROUND }, (_, i) => (
          <i
            key={i}
            className={
              i < found.length
                ? found[i].shown
                  ? "shown"
                  : "ok"
                : i === found.length && item
                  ? "now"
                  : ""
            }
          />
        ))}
      </div>
      <div className="drill-foot">
        {item ? (
          <>
            <span className="drill-heard">
              {heard
                ? `Hearing ${heard}`
                : last
                  ? `${last.item.note} in ${(last.ms / 1000).toFixed(1)} s`
                  : "Listening…"}
            </span>
            <span className="drill-btns">
              <button className="btn" onClick={hear}>
                Hear it
              </button>
              <button
                className="btn"
                onClick={() => setShown(true)}
                disabled={shown}
              >
                Show me
              </button>
              <button className="btn" onClick={() => advance(item, true)}>
                Skip
              </button>
            </span>
          </>
        ) : (
          <>
            <span className="drill-heard">
              {done
                ? done.isBest
                  ? `New best: ${done.avg.toFixed(1)} s a note`
                  : `${done.avg.toFixed(1)} s a note${done.best ? `. Best ${done.best} s.` : "."}`
                : "Tune first: the mic checks the exact pitch."}
            </span>
            <button className="btn btn-primary" onClick={start}>
              {done ? "Go again" : "Start"}
            </button>
          </>
        )}
      </div>
      {mic.err && (
        <p className="part-error" role="alert">
          {mic.err}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Backing band

const STYLE_NAME: Record<BandStyle, string> = {
  rock: "Rock",
  shuffle: "Blues shuffle",
  ballad: "Ballad",
  waltz: "Waltz",
  folk: "Folk",
};
export function BandView({
  style: rawStyle = "rock",
  drums: d0 = true,
  bass: b0 = true,
}: {
  style?: string;
  drums?: boolean;
  bass?: boolean;
}) {
  const [style, setStyle] = useState<BandStyle>(
    BAND_STYLES.includes(rawStyle as BandStyle)
      ? (rawStyle as BandStyle)
      : "rock",
  );
  useEffect(() => {
    if (BAND_STYLES.includes(rawStyle as BandStyle))
      setStyle(rawStyle as BandStyle);
  }, [rawStyle]);
  const [drums, setDrums] = useState(d0 !== false);
  const [bass, setBass] = useState(b0 !== false);
  useEffect(() => {
    const b = drums || bass ? { style, drums, bass } : null;
    setLive((e) => e.setBand(b), { band: b });
  }, [style, drums, bass]);
  useEffect(() => () => setLive((e) => e.setBand(null), { band: null }), []);
  const st = useEngineState();
  const pos = usePosition(st.playing);
  const sch = getEngine()?.scheduler;
  const hit =
    pos && !pos.countIn && sch
      ? bandHits(style, pos.slotInBar, sch.slotsPerBar, sch.spec.beatsPerBar)
      : null;
  // the lit column holds until the next eighth
  const lastEighth = useRef(-1);
  if (hit) lastEighth.current = hit.eighth;
  if (!st.playing) lastEighth.current = -1;
  const g = GROOVES[style];
  const rows: [string, number[], boolean][] = [
    ["Hat", g.hat, drums],
    ["Snare", g.snare, drums],
    ["Kick", g.kick, drums],
    ["Bass", g.bass.map(([e]) => e), bass],
  ];
  return (
    <div className={`drill band ${st.playing ? "is-playing" : ""}`}>
      <div className="drill-head">
        <div>
          <span className="drill-title">Band: {STYLE_NAME[style]}</span>
          <span className="drill-sub">
            Drums and bass follow the chords and the tempo. It keeps playing
            when you play along.
          </span>
        </div>
        <span className="drill-btns">
          <button
            className={`chip ${drums ? "on" : ""}`}
            aria-pressed={drums}
            onClick={() => setDrums(!drums)}
          >
            Drums
          </button>
          <button
            className={`chip ${bass ? "on" : ""}`}
            aria-pressed={bass}
            onClick={() => setBass(!bass)}
          >
            Bass
          </button>
        </span>
      </div>
      <div
        className="band-grid"
        style={{ ["--cols" as string]: g.eighths }}
        role="img"
        aria-label={`${STYLE_NAME[style]} groove`}
      >
        {rows.map(([name, on, live], r) => (
          <div key={name} className={`band-row ${live ? "" : "muted"}`}>
            <span className="band-name">{name}</span>
            {Array.from({ length: g.eighths }, (_, e) => (
              <i
                key={e}
                className={`${on.includes(e) ? "hit" : ""} ${lastEighth.current === e ? "now" : ""}`}
                style={{ ["--c" as string]: STONE[(r + 1) % STONE.length] }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="band-styles" role="group" aria-label="Style">
        {BAND_STYLES.map((s) => (
          <button
            key={s}
            className={`chip ${s === style ? "on" : ""}`}
            aria-pressed={s === style}
            onClick={() => setStyle(s)}
          >
            {STYLE_NAME[s]}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Timing meter

const LAT_KEY = "woodshed.latency";
export function TimingMeterView({ subdivision = 1 }: { subdivision?: number }) {
  const sub = subdivision === 2 ? 2 : 1;
  const mic = useMic();
  const st = useEngineState();
  const [on, setOn] = useState(false);
  const [hits, setHits] = useState<TimingHit[]>([]);
  const [streak, setStreak] = useState({ now: 0, best: 0 });
  const [calib, setCalib] = useState<number[] | null>(null);
  const [latency, setLatency] = useState<number | null>(null);
  useEffect(() => {
    const v =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(LAT_KEY)
        : null;
    if (v) setLatency(Number(v));
  }, []);
  const scan = useRef({ last: 0, lastOnset: 0 });
  const active = on && mic.on && st.playing;
  useAudioFrame(() => {
    const e = getEngine();
    const an = micAnalyser();
    const sch = e?.scheduler;
    if (!e || !an || !sch) return;
    const ctx = e.ctx as AudioContext;
    const now = ctx.currentTime;
    const buf = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(buf);
    const sr = ctx.sampleRate;
    const fresh = Math.min(
      buf.length - 1,
      Math.round((now - (scan.current.last || now - 0.05)) * sr),
    );
    scan.current.last = now;
    const from = buf.length - fresh;
    const idx = findOnset(buf, from, sr);
    if (idx < 0) return;
    const onset = now - (buf.length - idx) / sr;
    const beat = 60 / sch.spec.bpm / sub;
    // a strum is six strings over ~100 ms: only its first edge counts
    if (
      onset - scan.current.lastOnset <
      Math.max(0.12, Math.min(0.3, beat * 0.6))
    )
      return;
    scan.current.lastOnset = onset;
    const per = sch.slotsPerBeat / sub;
    const grid = sch.history
      .filter((h) =>
        Number.isInteger(per) ? h.slotInBar % per === 0 : h.beatStart,
      )
      .map((h) => h.time);
    if (calib) {
      const raw = gradeOnset(onset, grid, 0, beat * 0.5);
      if (!raw) return;
      const next = [...calib, raw.ms];
      if (next.length >= 8) {
        // the median offset of eight strums on the click is the round trip speakers -> mic (plus your habit)
        const lat = Math.max(-0.2, Math.min(0.4, median(next) / 1000));
        setLatency(lat);
        localStorage.setItem(LAT_KEY, String(lat));
        setCalib(null);
        e.success();
      } else setCalib(next);
      return;
    }
    // the demo player plays straight into the listener: no speakers, no room, no latency
    const lat = demoOn() ? 0 : (latency ?? ctx.baseLatency + (ctx.outputLatency || 0) + 0.02);
    const h = gradeOnset(onset, grid, lat, beat * 0.45);
    if (!h) return;
    setHits((x) => [...x.slice(-23), h]);
    setStreak((s) => {
      const now2 = h.label === "on" ? s.now + 1 : 0;
      return { now: now2, best: Math.max(s.best, now2) };
    });
  }, active);
  const start = async () => {
    if (!mic.on) await mic.start();
    const e = await startAudio();
    setHits([]);
    setStreak({ now: 0, best: 0 });
    setOn(true);
    if (!e.state.playing) {
      const p = primaryPlayable();
      await e.play(p ? p.spec() : { mode: "metronome", metronome: true });
    }
  };
  // the guitar goes quiet so the mic hears your strums, not the speakers
  useEffect(() => {
    if (!on) return;
    const e = getEngine();
    e?.setBacking(false);
    e?.setMetronome(true);
    if (e) e.demoMutes = demoOn();
    return () => {
      e?.setBacking(true);
      if (e) e.demoMutes = false;
    };
  }, [on]);
  useEffect(() => {
    if (on && !st.playing) setOn(false);
  }, [st.playing]);
  const last = hits[hits.length - 1];
  const onPct = hits.length
    ? Math.round(
        (hits.filter((h) => h.label === "on").length / hits.length) * 100,
      )
    : 0;
  const avg = hits.length
    ? Math.round(hits.reduce((a, h) => a + h.ms, 0) / hits.length)
    : 0;
  const X = (ms: number) => 50 + Math.max(-150, Math.min(150, ms)) / 3;
  return (
    <div className={`drill timing ${active ? "is-on" : ""}`}>
      <div className="drill-head">
        <div>
          <span className="drill-title">Timing</span>
          <span className="drill-sub">
            Strum muted strings{" "}
            {sub === 2 ? "on every eighth" : "on every beat"} with the click.
            Each hit lands early, on time or late.
          </span>
        </div>
        <span className="drill-best">
          Streak <b>{streak.now}</b>
          <em>best {streak.best}</em>
        </span>
      </div>
      <div className="timing-ruler" aria-hidden>
        <span
          className="timing-zone"
          style={{
            left: `${X(-ON_TIME_MS)}%`,
            width: `${X(ON_TIME_MS) - X(-ON_TIME_MS)}%`,
          }}
        />
        <span className="timing-mid" />
        <span className="timing-tag l">early</span>
        <span className="timing-tag r">late</span>
        {hits.map((h, i) => (
          <i
            key={hits.length - i + ":" + i}
            data-ms={h.ms}
            className={`timing-dot ${h.label} ${i === hits.length - 1 ? "last" : ""}`}
            style={{
              left: `${X(h.ms)}%`,
              opacity: 0.25 + (0.75 * (i + 1)) / hits.length,
            }}
          />
        ))}
      </div>
      <div className="timing-read" aria-live="polite">
        {calib ? (
          <b>Calibrating: strum with the click ({calib.length} of 8)</b>
        ) : last ? (
          <b className={last.label}>
            {last.label === "on"
              ? `On time (${last.ms > 0 ? "+" : ""}${last.ms} ms)`
              : `${Math.abs(last.ms)} ms ${last.label}`}
          </b>
        ) : (
          <b>{active ? "Listening…" : "Ready"}</b>
        )}
        {hits.length > 3 && (
          <span>
            {onPct}% on time ·{" "}
            {Math.abs(avg) <= 10
              ? "steady"
              : avg < 0
                ? `rushing ${-avg} ms`
                : `dragging ${avg} ms`}
          </span>
        )}
      </div>
      <div className="drill-foot">
        <span className="drill-heard">
          {latency !== null
            ? `Mic delay ${Math.round(latency * 1000)} ms`
            : "Not calibrated: uses the browser's latency guess."}
        </span>
        <span className="drill-btns">
          {active && (
            <button
              className="btn"
              onClick={() => setCalib([])}
              disabled={!!calib}
            >
              Calibrate
            </button>
          )}
          {active ? (
            <button className="btn" onClick={() => setOn(false)}>
              Stop
            </button>
          ) : (
            <button className="btn btn-primary" onClick={start}>
              Check my timing
            </button>
          )}
        </span>
      </div>
      {mic.err && (
        <p className="part-error" role="alert">
          {mic.err}
        </p>
      )}
    </div>
  );
}
