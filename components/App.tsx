"use client";
import { Renderer } from "@openuidev/react-lang";
import { createParser } from "@openuidev/lang-core";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import schema from "@/prompt/schema.json";
import {
  encodeWav,
  getEngine,
  renderOffline,
  startAudio,
  engineState,
} from "@/lib/audio/engine";
import {
  primaryPlayable,
  ScreenContext,
  setLive,
  stop,
  useEngineState,
  usePosition,
  usePrimaryPlayable,
} from "@/lib/client";
import { applyEdit, changedStatements, guard } from "@/lib/guard";
import { library } from "@/lib/library";
import {
  browserKV,
  changeRecords,
  listPins,
  readLast,
  saveLast,
  type LastScreen,
  memoryKV,
  logSession,
  practiceVersion,
  removePin,
  savePin,
  subscribePractice,
  summarize,
  touchPin,
  type Pin,
} from "@/lib/practice";
import { REPLAYS, type Replay, type ReplayChunk } from "@/lib/replays";
import { demoOn, setDemo, subscribeMic } from "@/lib/listen";
import { createTools } from "@/lib/tools";
import { decodeShare, encodeShare, MAX_SHARE } from "@/lib/share";
import { onScope, startMeter } from "@/lib/meter";
import { PracticeLogView } from "./parts/practice";
import { PlayIcon, StopIcon } from "./parts/music";
import { ProgramView } from "./ProgramView";

type SourceKind = "none" | "live" | "replay" | "pin" | "fallback" | "shared";
interface Source {
  kind: SourceKind;
  note: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Cut a streaming patch at its last complete top-level statement, without root. */
function completePatch(patch: string): string {
  const lines = patch.split("\n");
  let depth = 0;
  let q: string | null = null;
  let lastSafe = 0;
  let pos = 0;
  for (let li = 0; li < lines.length - 1; li++) {
    for (const ch of lines[li]) {
      if (q) {
        if (ch === q) q = null;
      } else if (ch === '"' || ch === "'") q = ch;
      else if ("([{".includes(ch)) depth++;
      else if (")]}".includes(ch)) depth--;
    }
    pos += lines[li].length + 1;
    if (depth === 0 && !q) lastSafe = pos;
  }
  return patch
    .slice(0, lastSafe)
    .split("\n")
    .filter((l) => !/^\s*root\s*=/.test(l))
    .join("\n");
}

const stateParser = createParser(schema as any, "Screen");
function patchDefaults(patch: string): Record<string, unknown> {
  try {
    return stateParser.parse(patch).stateDeclarations ?? {};
  } catch {
    return {};
  }
}

const noopSubscribe = () => () => {};
const emptyKV = memoryKV();

export default function App() {
  const [program, setProgram] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [screenKey, setScreenKey] = useState(0);
  const [initialState, setInitialState] = useState<Record<string, unknown>>({});
  const [question, setQuestion] = useState("");
  const [followups, setFollowups] = useState<string[]>([]);
  const [source, setSource] = useState<Source>({ kind: "none", note: "" });
  const [calls, setCalls] = useState(0);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [editId, setEditId] = useState(0);
  useEffect(() => {
    // After a follow-up, bring the first changed block into view.
    if (!editId) return;
    const t = setTimeout(
      () =>
        document.querySelector(".part.changed")?.scrollIntoView({
          block: "center",
          behavior: reducedMotion ? "auto" : "smooth",
        }),
      120,
    );
    return () => clearTimeout(t);
  }, [editId]);
  const [notice, setNotice] = useState("");
  const [showProgram, setShowProgram] = useState(false);
  // While the model writes, the program opens beside the screen so you watch each line become a part.
  // It folds away a moment after the stream ends (unless you opened it yourself). Phones keep the full screen.
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    if (streaming) {
      if (window.matchMedia("(min-width: 861px)").matches) setWriting(true);
      return;
    }
    const t = setTimeout(() => setWriting(false), 2200);
    return () => clearTimeout(t);
  }, [streaming]);
  const [tab, setTab] = useState<"screen" | "practice">("screen");
  // desktop: "My practice" is a drawer behind a topbar button, so the screen gets the full width
  const [railOpen, setRailOpen] = useState(false);
  const [input, setInput] = useState("");
  const [replay, setReplay] = useState<Replay | null>(null);
  const [toast, setToast] = useState("");
  const [announce, setAnnounce] = useState("");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [quiet, setQuiet] = useState(false); // suppress entrance motion on edit remounts
  const stateRef = useRef<Record<string, unknown>>({});
  const runRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const practicedMs = useRef(0);
  const programRef = useRef("");
  programRef.current = program;
  const kv = useMemo(() => browserKV(), []);
  const st = useEngineState();
  const primary = usePrimaryPlayable();

  useEffect(() => startMeter(), []);
  useEffect(() => {
    // Test and film hook: replay an engine event log offline into a WAV (no speakers involved).
    (window as any).__wsOffline = {
      renderOffline,
      encodeWav,
      log: () => getEngine()?.log ?? [],
    };
  }, []);
  useEffect(() => {
    setTheme(
      (document.documentElement.dataset.theme as "dark" | "light") || "dark",
    );
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const f = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", f);
    (window as any).__wsCalls = (window as any).__wsCalls ?? [];
    return () => mq.removeEventListener("change", f);
  }, []);

  const title = useMemo(() => {
    const m = /root\s*=\s*Screen\(\s*"([^"]*)"/.exec(program);
    return m?.[1] ?? "";
  }, [program]);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? "" : t)), 2600);
  };

  // Practice time: seconds the engine actually plays on this screen.
  useEffect(() => {
    const id = setInterval(() => {
      if (getEngine()?.state.playing) practicedMs.current += 1000;
    }, 1000);
    return () => clearInterval(id);
  }, []);
  const autoLog = useCallback(() => {
    const min = practicedMs.current / 60000;
    if (min >= 0.5 && programRef.current)
      logSession(kv, {
        title: titleRef.current || "Practice",
        bpm: getEngine()?.state.bpm ?? 0,
        minutes: min,
      });
    practicedMs.current = 0;
  }, [kv]);
  const titleRef = useRef("");
  titleRef.current = title;
  useEffect(() => {
    const f = () => autoLog();
    window.addEventListener("pagehide", f);
    return () => window.removeEventListener("pagehide", f);
  }, [autoLog]);

  const tools = useMemo(
    () =>
      createTools({
        kv,
        snapshot: () => ({
          program: programRef.current,
          state: stateRef.current,
          title: titleRef.current,
        }),
        practicedMinutes: () => {
          const m = practicedMs.current / 60000;
          practicedMs.current = 0;
          return Math.round(m * 10) / 10;
        },
        onPinned: (t) => flash(`Pinned “${t}” to My practice`),
        onLogged: () => flash("Logged to your practice"),
      }),
    [kv],
  );

  const resetScreen = (src: Source) => {
    autoLog();
    stop();
    setLive((e) => e.setLoopRange(null), { loopRange: null });
    setProgram("");
    setChanged(new Set());
    setInitialState({});
    stateRef.current = {};
    setScreenKey((k) => k + 1);
    setSource(src);
    setNotice("");
    setQuiet(false);
    setShowProgram(false);
    setTab("screen");
  };

  /** Finish a follow-up: merge, spotlight the changed blocks, and apply new state defaults. */
  const finishEdit = (base: string, patch: string) => {
    const merged = applyEdit(base, patch);
    const g = guard(merged, schema);
    if (!g.ok) {
      setProgram(base);
      setNotice(
        "That change didn't pass the checks, so the screen stays as it was.",
      );
      return;
    }
    const ch = new Set(changedStatements(base, merged));
    const defaults = patchDefaults(patch);
    setProgram(merged);
    setChanged(ch);
    setEditId((n) => n + 1);
    if (Object.keys(defaults).length) {
      // A follow-up like "make it faster" means: use the new value now.
      setQuiet(true);
      // Keep the state ref in step too: pins taken right after the edit must carry the new values.
      stateRef.current = { ...stateRef.current, ...defaults };
      setInitialState(stateRef.current);
      setScreenKey((k) => k + 1);
      for (const [k, v] of Object.entries(defaults))
        if (/bpm|tempo/i.test(k) && typeof v === "number")
          getEngine()?.setBpm(v);
    }
    setAnnounce(`Updated ${ch.size} part${ch.size === 1 ? "" : "s"}.`);
  };

  // ---------------------------------------------------------------- live model

  const ask = async (q: string, mode: "new" | "edit") => {
    const text = q.trim();
    if (!text || streaming) return;
    const run = ++runRef.current;
    const base = mode === "edit" ? programRef.current : "";
    if (mode === "new") {
      resetScreen({ kind: "live", note: "Live model, real speed" });
      setQuestion(text);
      setFollowups([]);
      setReplay(null);
    } else {
      setFollowups((f) => [...f, text]);
      setChanged(new Set());
    }
    setInput("");
    setStreaming(true);
    setNotice("");
    let res: Response;
    try {
      res = await fetch("/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: text, current: base || undefined }),
      });
    } catch {
      setStreaming(false);
      setNotice(
        "Couldn't reach the server. The recorded screens below still play.",
      );
      return;
    }
    if (!res.ok || !res.body) {
      const j = await res.json().catch(() => ({}));
      setStreaming(false);
      setNotice(
        j.message ??
          "The model is unavailable. The recorded screens still play.",
      );
      if (mode === "new") setSource({ kind: "none", note: "" });
      return;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let patch = "";
    let replaced: string | null = null;
    for (;;) {
      const { done, value } = await reader.read();
      if (done || run !== runRef.current) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.t === "call") {
          setCalls((c) => c + 1);
          (window as any).__wsCalls.push({
            at: performance.now(),
            purpose: ev.purpose,
          });
          if (ev.purpose === "repair") {
            setNotice("Fixing a detail the checks caught…");
            patch = "";
          }
        } else if (ev.t === "d") {
          patch += ev.d;
          setProgram(
            mode === "new" ? patch : applyEdit(base, completePatch(patch)),
          );
        } else if (ev.t === "replace") {
          replaced = ev.text;
          setProgram(ev.text);
          if (ev.fallback)
            setNotice(
              mode === "edit"
                ? "That change didn't work out, so the screen stays as it was."
                : "This one didn't come out right, so here's a warm-up screen.",
            );
          if (mode === "new" && ev.fallback)
            setSource({ kind: "fallback", note: "Safe fallback screen" });
        } else if (ev.t === "end") {
          if (!ev.fallback)
            setNotice(ev.repaired ? "Fixed after one repair round." : "");
        } else if (ev.t === "error") {
          setNotice(
            "The model stumbled. " +
              (mode === "edit"
                ? "The screen stays as it was."
                : "Here's a warm-up screen."),
          );
        }
      }
    }
    if (run !== runRef.current) return;
    if (mode === "edit" && replaced === null) finishEdit(base, patch);
    if (mode === "edit" && replaced !== null) setProgram(base);
    setStreaming(false);
  };

  // ---------------------------------------------------------------- replays

  const streamChunks = async (
    chunks: ReplayChunk[],
    run: number,
    onText: (t: string) => void,
  ) => {
    const t0 = performance.now();
    let text = "";
    for (const c of chunks) {
      const wait = c.t - (performance.now() - t0);
      if (wait > 4) await sleep(wait);
      if (run !== runRef.current) return null;
      text += c.d;
      onText(text);
    }
    return text;
  };

  const playReplay = async (r: Replay) => {
    if (streaming) return;
    const run = ++runRef.current;
    resetScreen({
      kind: "replay",
      note: `Recorded answer from ${r.model}, real timing`,
    });
    setQuestion(r.question);
    setFollowups([]);
    setReplay(r);
    setStreaming(true);
    const text = await streamChunks(r.chunks, run, setProgram);
    if (text === null) return;
    if (r.final) setProgram(r.final);
    setStreaming(false);
  };

  const playReplayFollowup = async (q: string) => {
    const step = replay?.followups?.find((f) => f.question === q);
    if (!step || streaming) return;
    const run = ++runRef.current;
    const base = programRef.current;
    setFollowups((f) => [...f, q]);
    setChanged(new Set());
    setStreaming(true);
    const patch = await streamChunks(step.chunks, run, (t) =>
      setProgram(applyEdit(base, completePatch(t))),
    );
    if (patch === null) return;
    finishEdit(base, patch);
    setStreaming(false);
  };

  // ---------------------------------------------------------------- pins

  const pins = useSyncExternalStore(
    subscribePractice,
    practiceVersion,
    () => 0,
  );
  // Local storage is only read after hydration, so the server and first client render agree.
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const pinList = useMemo(
    () => (hydrated ? listPins(kv) : []),
    [pins, kv, hydrated],
  );
  const summary = useMemo(
    () => summarize(hydrated ? kv : emptyKV),
    [pins, kv, hydrated],
  );
  const pinned = pinList.find((p) => p.program === program);
  const demo = useSyncExternalStore(subscribeMic, demoOn, () => false);
  const listens = /\b(ChordCheck|ChangeChallenge|FretQuiz|TimingMeter|ProgressionTimeline)\(/.test(program);
  // the screen you were on, kept so the home page can reopen it tomorrow
  useEffect(() => {
    if (!streaming && program)
      saveLast(kv, {
        title: title || question,
        program,
        state: stateRef.current,
      });
  }, [streaming, program, title, question, kv]);
  const resume = useMemo(
    () =>
      hydrated && !program
        ? { last: readLast(kv), records: changeRecords(kv as any).slice(0, 2) }
        : { last: null, records: [] },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hydrated, program, pins, kv],
  );

  const pinNow = () => {
    if (!program || streaming) return;
    savePin(kv, {
      title: title || question || "Practice",
      program,
      state: stateRef.current,
    });
    flash(`Pinned “${title || question}” to My practice`);
  };
  const openPin = (p: Pin | LastScreen) => {
    setRailOpen(false);
    runRef.current++;
    resetScreen({
      kind: "pin",
      note:
        "id" in p
          ? "Pinned screen, opened without a model call"
          : "Your last screen, opened without a model call",
    });
    if ("id" in p) touchPin(kv, p.id);
    setQuestion(p.title);
    setFollowups([]);
    setReplay(null);
    setStreaming(false);
    setInitialState(p.state ?? {});
    stateRef.current = p.state ?? {};
    setProgram(p.program);
  };

  // ---------------------------------------------------------------- share links
  const shareNow = async () => {
    if (!program || streaming) return;
    const code = await encodeShare({
      title: title || question || "Practice",
      program,
      state: stateRef.current,
    });
    if (code.length > MAX_SHARE)
      return flash("This screen is too big for a link. Pin it instead.");
    const url = `${location.origin}${location.pathname}#s=${code}`;
    (window as any).__wsLastShare = url;
    try {
      await navigator.clipboard.writeText(url);
      flash(
        "Link copied. It opens this screen, with your tempo and pattern, without a model call.",
      );
    } catch {
      history.replaceState(null, "", `#s=${code}`);
      flash("Link is in the address bar. Copy it from there.");
    }
  };
  useEffect(() => {
    const m = /^#s=([A-Za-z0-9_-]+)$/.exec(location.hash);
    if (!m) return;
    (async () => {
      const sh = await decodeShare(m[1]);
      // a link is input from anyone: the program passes the same checks as a model answer, or it doesn't open
      if (!sh || !guard(sh.program, schema as any).ok)
        return flash("That link doesn't hold a screen Woodshed can open.");
      runRef.current++;
      resetScreen({
        kind: "shared",
        note: "Shared screen, opened without a model call",
      });
      setQuestion(sh.title);
      setFollowups([]);
      setReplay(null);
      setStreaming(false);
      setInitialState(sh.state);
      stateRef.current = sh.state;
      setProgram(sh.program);
    })();
  }, []);

  // ---------------------------------------------------------------- keyboard

  const togglePlay = useCallback(async () => {
    const e = getEngine();
    if (e?.state.playing) return stop();
    const p = primaryPlayable();
    if (!p) return;
    const eng = await startAudio();
    await eng.play(p.spec());
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement;
      const typing =
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable);
      if (ev.key === "Escape") setRailOpen(false);
      if (ev.key === "/" && !typing) {
        ev.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (typing || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (
        ev.key === " " &&
        t.tagName !== "BUTTON" &&
        t.getAttribute("role") !== "radio"
      ) {
        ev.preventDefault();
        togglePlay();
      } else if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
        if (t.tagName === "INPUT") return;
        ev.preventDefault();
        const d = ev.key === "ArrowLeft" ? -2 : 2;
        const cur = engineState().bpm; // the screen's tempo, even before audio starts
        setLive((e) => e.setBpm(cur + d), { bpm: cur + d });
      } else if (ev.key === "m" || ev.key === "M") {
        const on = !engineState().metronome;
        setLive((e) => e.setMetronome(on), { metronome: on });
        setAnnounce(on ? "Metronome on" : "Metronome off");
      } else if (ev.key === "l" || ev.key === "L") {
        const e = getEngine();
        if (!e) return;
        if (e.state.loopRange) {
          e.setLoopRange(null);
          setAnnounce("Looping everything");
        } else {
          const p = e.position();
          if (p && p.chordIdx >= 0) {
            e.setLoopRange([p.chordIdx, p.chordIdx]);
            setAnnounce(`Looping bar ${p.chordIdx + 1}`);
          }
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("woodshed.theme", next);
    } catch {}
  };

  /** A follow-up, typed or tapped: a recorded one replays, anything else goes to the model. */
  const followUp = (q: string) => {
    const replayFollow = replay?.followups?.find(
      (f) => f.question.toLowerCase() === q.trim().toLowerCase(),
    );
    if (replayFollow) {
      setInput("");
      return playReplayFollowup(replayFollow.question);
    }
    ask(q, program ? "edit" : "new");
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    followUp(input);
  };

  const screenCtx = useMemo(
    () => ({ changed, editId, reducedMotion, announce: setAnnounce }),
    [changed, editId, reducedMotion],
  );
  const hasScreen = !!program;
  const pendingReplayFollowups = (replay?.followups ?? []).filter(
    (f) => !followups.includes(f.question),
  );

  return (
    <div
      className={`app ${hasScreen ? "has-screen" : "is-empty"} ${quiet ? "quiet" : ""} tab-${tab}`}
    >
      <header className="topbar">
        <button
          className="brand"
          onClick={() =>
            !streaming &&
            (resetScreen({ kind: "none", note: "" }),
            setQuestion(""),
            setReplay(null))
          }
          aria-label="Woodshed, start over"
        >
          <Logo />
          <span>Woodshed</span>
        </button>
        <form className="ask" onSubmit={submit} role="search">
          <label htmlFor="ask" className="sr-only">
            {hasScreen ? "Change this screen" : "Ask how to play something"}
          </label>
          <input
            id="ask"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              hasScreen
                ? "Change it: make it faster, switch to ukulele…"
                : "Ask how to play it: “12-bar blues in A”"
            }
            autoComplete="off"
            aria-keyshortcuts="/"
            disabled={streaming}
          />
          {hasScreen && (
            <button
              type="button"
              className="ask-new"
              disabled={streaming || !input.trim()}
              onClick={() => ask(input, "new")}
              title="Ask as a new screen"
            >
              New screen
            </button>
          )}
          <button
            type="submit"
            className="ask-go"
            disabled={streaming || !input.trim()}
            aria-label={hasScreen ? "Change this screen" : "Build the screen"}
          >
            {streaming ? (
              <span className="spinner" aria-hidden />
            ) : (
              <ArrowIcon />
            )}
          </button>
        </form>
        <div className="topbar-right">
          <label className="vol" title="Master volume">
            <VolIcon />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={st.volume}
              onChange={(e) =>
                setLive((x) => x.setVolume(Number(e.target.value)), {
                  volume: Number(e.target.value),
                })
              }
              aria-label="Master volume"
              className="slider slim"
              style={{ ["--pct" as string]: `${Math.round(st.volume * 100)}%` }}
            />
          </label>
          <button
            className={`btn railbtn ${railOpen ? "on" : ""}`}
            onClick={() => (setShowProgram(false), setRailOpen((o) => !o))}
            aria-expanded={railOpen}
            aria-controls="rail"
          >
            My practice
            {summary.streakDays > 0 ? (
              <b
                className="railbtn-badge"
                title={`${summary.streakDays} day streak`}
              >
                {summary.streakDays}d
              </b>
            ) : pinList.length ? (
              <b className="railbtn-badge" title={`${pinList.length} pinned`}>
                {pinList.length}
              </b>
            ) : null}
          </button>
          <button
            className="iconbtn theme"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          >
            {theme === "dark" ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
      </header>

      <nav className="tabs" aria-label="View">
        <button
          className={tab === "screen" ? "on" : ""}
          onClick={() => setTab("screen")}
          aria-pressed={tab === "screen"}
        >
          Screen
        </button>
        <button
          className={tab === "practice" ? "on" : ""}
          onClick={() => setTab("practice")}
          aria-pressed={tab === "practice"}
        >
          My practice{pinList.length ? ` · ${pinList.length}` : ""}
        </button>
      </nav>

      <main className="main">
        <div className="stage" id="stage">
          {!hasScreen && !streaming ? (
            <Empty
              resume={resume}
              pins={pinList}
              summary={summary}
              onOpen={openPin}
              onReplay={playReplay}
              onAsk={(q) => ask(q, "new")}
              notice={notice}
            />
          ) : (
            <>
              <div className="screenbar">
                <div className="asked">
                  <span className="asked-q">“{question}”</span>
                  {followups.map((f, i) => (
                    <span className="asked-f" key={i}>
                      then “{f}”
                    </span>
                  ))}
                </div>
                <div className="screenbar-actions">
                  {listens && (
                    <button
                      className={`btn demobtn ${demo ? "on" : ""}`}
                      onClick={() => setDemo(!demo)}
                      aria-pressed={demo}
                      title="No instrument? The demo player plays into the listener so you can see the grading"
                    >
                      <GuitarIcon /> {demo ? "Demo player on" : "No guitar? Demo"}
                    </button>
                  )}
                  <button
                    className={`btn ${pinned ? "is-done" : ""}`}
                    onClick={pinNow}
                    disabled={streaming || !program}
                    aria-label={
                      pinned ? "Pinned to My practice" : "Pin to My practice"
                    }
                  >
                    <PinIcon /> {pinned ? "Pinned" : "Pin"}
                  </button>
                  <button
                    className="btn"
                    onClick={shareNow}
                    disabled={streaming || !program}
                    aria-label="Copy a link to this screen"
                  >
                    <ShareIcon /> Share
                  </button>
                  <button
                    className={`btn ${showProgram ? "on" : ""}`}
                    onClick={() => (
                      setRailOpen(false),
                      setShowProgram((s) => !s)
                    )}
                    aria-pressed={showProgram}
                    aria-controls="program"
                  >
                    <CodeIcon /> Program
                  </button>
                </div>
              </div>
              {notice && (
                <p className="notice" role="status">
                  {notice}
                </p>
              )}
              {demo && listens && (
                <p className="notice demo-note" role="status">
                  Demo player on: the listener hears Woodshed play your part
                  with its recorded guitar samples instead of the mic, so you
                  can see the grading without an instrument. Start listening or
                  Play along to hear it.
                </p>
              )}
              <ScreenContext.Provider value={screenCtx}>
                <div
                  className={`screen-wrap ${streaming ? "is-streaming" : ""}`}
                >
                  <Renderer.Root
                    key={screenKey}
                    response={program}
                    library={library}
                    isStreaming={streaming}
                    toolProvider={tools as any}
                    initialState={initialState}
                    onStateUpdate={(s: Record<string, unknown>) => {
                      stateRef.current = s;
                      if (!streaming)
                        saveLast(kv, {
                          title: title || question,
                          program,
                          state: s,
                        });
                    }}
                    onAction={(ev: {
                      type?: string;
                      humanFriendlyMessage?: string;
                    }) => {
                      // NextSteps (and any Button without an action) send a follow-up: tap, don't type
                      if (
                        ev.type === "continue_conversation" &&
                        ev.humanFriendlyMessage
                      )
                        followUp(ev.humanFriendlyMessage);
                    }}
                  >
                    <Renderer.Content />
                  </Renderer.Root>
                </div>
              </ScreenContext.Provider>
              {!streaming &&
                pendingReplayFollowups.length > 0 &&
                !/\bNextSteps\(/.test(program) && (
                  <div className="followups">
                    <span>Try a follow-up</span>
                    {pendingReplayFollowups.map((f) => (
                      <button
                        key={f.question}
                        className="chip"
                        onClick={() => playReplayFollowup(f.question)}
                      >
                        {f.question}
                      </button>
                    ))}
                  </div>
                )}
            </>
          )}
        </div>
        {railOpen && (
          <button
            className="rail-scrim"
            aria-label="Close My practice"
            onClick={() => setRailOpen(false)}
          />
        )}
        <aside
          className={`rail ${railOpen ? "open" : ""}`}
          id="rail"
          aria-label="My practice"
        >
          <div className="rail-head">
            <h2 className="rail-title">My practice</h2>
            <button
              className="iconbtn rail-x"
              onClick={() => setRailOpen(false)}
              aria-label="Close My practice"
            >
              ×
            </button>
          </div>
          <PracticeLogView log={summary} />
          <button
            className="btn rail-log"
            disabled={!hasScreen}
            onClick={() => tools["log.session"]({})}
            title={
              hasScreen
                ? "Adds this screen's time and tempo to your week"
                : "Open a practice screen first"
            }
          >
            {hasScreen ? "Log this session" : "Open a screen to log practice"}
          </button>
          <h3 className="rail-sub">Pinned screens</h3>
          {pinList.length === 0 ? (
            <p className="rail-empty">
              Pin a screen and it reopens here instantly, with your tempo and
              pattern.
            </p>
          ) : (
            <ul className="pins">
              {pinList.map((p) => (
                <li
                  key={p.id}
                  className={p.program === program ? "current" : ""}
                >
                  <button className="pin-open" onClick={() => openPin(p)}>
                    <span className="pin-title">{p.title}</span>
                    <span className="pin-meta">{ago(p.openedAt)}</span>
                  </button>
                  <button
                    className="pin-x"
                    onClick={() => removePin(kv, p.id)}
                    aria-label={`Remove ${p.title}`}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        {(showProgram || writing) && hasScreen && (
          <ProgramView
            id="program"
            program={program}
            changed={changed}
            onClose={() => (setShowProgram(false), setWriting(false))}
            streaming={streaming}
          />
        )}
      </main>

      <Transport
        primaryLabel={primary?.label ?? ""}
        onToggle={togglePlay}
        calls={calls}
        source={source}
      />
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

/** A live oscilloscope of what the instrument (or, playing along, the mic) is sounding right now. */
function Scope() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    const W = (c.width = 200);
    const H = (c.height = 60);
    const color = getComputedStyle(c).color;
    const off = onScope((wave, level) => {
      g.clearRect(0, 0, W, H);
      g.lineWidth = 2.5;
      g.strokeStyle = color;
      g.globalAlpha = 0.35 + level * 0.65;
      g.shadowColor = color;
      g.shadowBlur = 6 + level * 14;
      g.beginPath();
      const step = wave.length / W;
      // auto-gain, so a quiet instrument still draws a readable wave
      let peak = 0.02;
      for (let i = 0; i < wave.length; i += 4)
        peak = Math.max(peak, Math.abs(wave[i]));
      const gain = Math.min(20, 0.9 / peak);
      for (let x = 0; x < W; x++) {
        const v = wave[Math.floor(x * step)] * gain;
        const y = H / 2 - Math.max(-1, Math.min(1, v)) * (H / 2 - 4);
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    });
    return () => void off();
  }, []);
  return <canvas ref={ref} className="tp-scope" aria-hidden />;
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <path
        d="M6.5 9.5l3-3M7 4.5l1.3-1.3a2.5 2.5 0 0 1 3.5 3.5L10.5 8M9 11.5l-1.3 1.3a2.5 2.5 0 0 1-3.5-3.5L5.5 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Transport({
  primaryLabel,
  onToggle,
  calls,
  source,
}: {
  primaryLabel: string;
  onToggle: () => void;
  calls: number;
  source: Source;
}) {
  const st = useEngineState();
  const pos = usePosition(st.playing);
  const beat = st.playing && pos ? pos.beat : -1;
  return (
    <footer className="transport" aria-label="Transport">
      <button
        className={`tp-play ${st.playing ? "on" : ""}`}
        onClick={onToggle}
        disabled={!primaryLabel && !st.playing}
        aria-label={st.playing ? "Stop" : `Play ${primaryLabel}`}
        aria-keyshortcuts="Space"
      >
        {st.playing ? <StopIcon /> : <PlayIcon />}
      </button>
      <Scope />
      <div className="tp-now">
        <span className="tp-label">
          {st.playing
            ? pos?.countIn
              ? "Count-in"
              : pos?.chordName || "Playing"
            : primaryLabel || "Nothing to play yet"}
        </span>
        <span className="tp-beats" aria-hidden>
          {[0, 1, 2, 3].map((b) => (
            <i key={b} className={b === beat ? "on" : ""} />
          ))}
        </span>
      </div>
      <div className="tp-group">
        <button
          className="iconbtn"
          onClick={() =>
            setLive((e) => e.setBpm(st.bpm - 2), { bpm: st.bpm - 2 })
          }
          aria-label="Slower"
          aria-keyshortcuts="ArrowLeft"
        >
          −
        </button>
        <span className="tp-bpm">
          <b>{st.bpm}</b> bpm
        </span>
        <button
          className="iconbtn"
          onClick={() =>
            setLive((e) => e.setBpm(st.bpm + 2), { bpm: st.bpm + 2 })
          }
          aria-label="Faster"
          aria-keyshortcuts="ArrowRight"
        >
          +
        </button>
      </div>
      <button
        className={`chip ${st.metronome ? "on" : ""}`}
        aria-pressed={st.metronome}
        onClick={() =>
          setLive((e) => e.setMetronome(!st.metronome), {
            metronome: !st.metronome,
          })
        }
        aria-keyshortcuts="M"
      >
        Click
      </button>
      <button
        className={`chip tp-loop ${st.loopRange ? "on" : ""}`}
        aria-pressed={!!st.loopRange}
        aria-keyshortcuts="L"
        onClick={() => {
          const e = getEngine();
          if (!e) return;
          if (e.state.loopRange) e.setLoopRange(null);
          else {
            const p = e.position();
            if (p && p.chordIdx >= 0) e.setLoopRange([p.chordIdx, p.chordIdx]);
          }
        }}
      >
        {st.loopRange
          ? `Loop bar ${st.loopRange[0] + 1}${st.loopRange[1] !== st.loopRange[0] ? `–${st.loopRange[1] + 1}` : ""}`
          : "Loop bar"}
      </button>
      <div className="tp-keys" aria-hidden>
        <kbd>Space</kbd> play <kbd>←</kbd>
        <kbd>→</kbd> tempo <kbd>L</kbd> loop <kbd>M</kbd> click <kbd>/</kbd> ask
      </div>
      <div className="tp-meta">
        {source.note && (
          <span className={`tp-source src-${source.kind}`} title={source.note}>
            {/* the short form ("Recorded answer", "Pinned screen"); the full note is the tooltip */}
            {source.note.split(/,| from /)[0]}
          </span>
        )}
        <span
          className="tp-calls"
          title="Requests sent to the model in this session"
          data-calls={calls}
        >
          Model calls <b>{calls}</b>
        </span>
      </div>
    </footer>
  );
}

function Empty({
  resume,
  pins,
  summary,
  onOpen,
  onReplay,
  onAsk,
  notice,
}: {
  resume: {
    last: LastScreen | null;
    records: ReturnType<typeof changeRecords>;
  };
  pins: Pin[];
  summary: ReturnType<typeof summarize>;
  onOpen: (p: Pin | LastScreen) => void;
  onReplay: (r: Replay) => void;
  onAsk: (q: string) => void;
  notice: string;
}) {
  const [paste, setPaste] = useState("");
  return (
    <section className="empty">
      <div className="hero">
        <div className="hero-text">
          <h1 className="empty-title">What are you working on?</h1>
          <p className="empty-sub">
            Ask how to play it in plain words. Woodshed builds the practice
            screen, and it plays: loop it, slow it down, check your chords with
            the mic.
          </p>
        </div>
        <HeroStrings />
      </div>
      <Resume {...resume} pins={pins} summary={summary} onOpen={onOpen} />
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      <h2 className="presets-title">
        Or open one of these, they play right away
      </h2>
      <ul className="presets" aria-label="Recorded screens">
        {REPLAYS.map((r) => {
          const look = PRESET_LOOK[r.id] ?? { stones: [], kind: "" };
          return (
            <li key={r.id}>
              <button className="preset" onClick={() => onReplay(r)}>
                <span className="preset-neck" aria-hidden>
                  {[0, 1, 2, 3].map((i) => (
                    <i key={i} className="preset-string" />
                  ))}
                  <span className="preset-stones">
                    {look.stones.map((c, i) => (
                      <b
                        key={i}
                        style={{
                          ["--c" as string]:
                            look.color ?? STONE[i % STONE.length],
                        }}
                      >
                        {c}
                      </b>
                    ))}
                  </span>
                </span>
                <span className="preset-q">{r.question}</span>
                <span className="preset-meta">{look.kind}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <form
        className="paste"
        onSubmit={(e) => {
          e.preventDefault();
          if (paste.trim())
            onAsk(`Practice screen for these chords: ${paste.trim()}`);
        }}
      >
        <label htmlFor="paste">
          Have a song? Paste its chords, never the lyrics.
        </label>
        <div className="paste-row">
          <input
            id="paste"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder="Am F C G"
            autoComplete="off"
          />
          <button className="btn btn-primary" disabled={!paste.trim()}>
            Build it
          </button>
        </div>
      </form>
    </section>
  );
}

// the stone colours of the flowing tab, so the home page already looks like the instrument
const STONE = [
  "#f4c95d",
  "#f08a4b",
  "#e5607a",
  "#a685ea",
  "#4cc0b0",
  "#5fa8f0",
];
const PRESET_LOOK: Record<
  string,
  { stones: string[]; kind: string; color?: string }
> = {
  "play-along": {
    stones: ["G", "C", "D"],
    kind: "Play along, graded from the mic",
  },
  riff: {
    stones: ["0", "0", "0", "0"],
    kind: "Playable tab, palm-muted gallop",
    color: STONE[5],
  },
  blues: { stones: ["A7", "D7", "E7"], kind: "Shuffle strum, 12 bars" },
  "switch-c-g": {
    stones: ["C", "G"],
    kind: "One-minute changes, counted by the mic",
  },
  "speed-blues": {
    stones: ["70", "80", "90", "100"],
    kind: "Band and a speed trainer",
    color: STONE[4],
  },
  "fret-notes": {
    stones: ["E", "A", "C", "G"],
    kind: "Fretboard quiz, answered by playing",
  },
  timing: {
    stones: ["1", "2", "3", "4"],
    kind: "Timing meter, early or late in ms",
    color: STONE[3],
  },
  pentatonic: {
    stones: ["A", "C", "D", "E", "G"],
    kind: "Scale boxes on the neck",
  },
  "easier-f": { stones: ["F", "C", "G", "Am"], kind: "Easier chord shapes" },
  "sad-d": { stones: ["D", "Bm", "G", "A"], kind: "Fingerpicking pattern" },
  "rising-sun": {
    stones: ["Am", "C", "D", "F", "E7"],
    kind: "Picked progression",
  },
};

/** Decoration for the empty page: six strings with notes drifting into a glowing line. */
function HeroStrings() {
  const notes = [
    [5, 0, "0"],
    [4, 1, "2"],
    [3, 2, "2"],
    [2, 3, "1"],
    [6, 4, "3"],
    [1, 5, "0"],
    [4, 6, "3"],
    [3, 7, "0"],
    [5, 8, "2"],
    [2, 9, "3"],
    [6, 10, "0"],
    [1, 11, "2"],
  ] as const;
  return (
    <div className="hero-art" aria-hidden>
      <svg viewBox="0 0 420 230" preserveAspectRatio="xMidYMid slice">
        {[1, 2, 3, 4, 5, 6].map((s) => (
          <line
            key={s}
            x1="0"
            x2="420"
            y1={20 + s * 30}
            y2={20 + s * 30}
            className="hero-string"
            strokeWidth={0.8 + s * 0.35}
          />
        ))}
        <g className="hero-track">
          {[0, 1].map((copy) =>
            notes.map(([s, k, f], i) => (
              <g
                key={`${copy}-${i}`}
                transform={`translate(${130 + copy * 600 + k * 50} ${20 + s * 30})`}
                style={{ ["--c" as string]: STONE[s - 1] }}
              >
                <rect
                  x="0"
                  y="-3.5"
                  width={36}
                  height="7"
                  rx="3.5"
                  className="hero-tail"
                />
                <circle r="12" className="hero-stone" />
                <text y="4.5" textAnchor="middle" className="hero-fret">
                  {f}
                </text>
              </g>
            )),
          )}
        </g>
        <line x1="92" x2="92" y1="22" y2="208" className="hero-now" />
      </svg>
    </div>
  );
}

/** Pick up where you left off: the last screen, your numbers and pinned screens. Hidden on a first visit. */
function Resume({
  last,
  records,
  pins,
  summary,
  onOpen,
}: {
  last: LastScreen | null;
  records: ReturnType<typeof changeRecords>;
  pins: Pin[];
  summary: ReturnType<typeof summarize>;
  onOpen: (p: Pin | LastScreen) => void;
}) {
  const others = pins.filter((p) => p.program !== last?.program).slice(0, 3);
  if (!last && !others.length && !summary.sessions) return null;
  const bpm = Number(last?.state?.$bpm) || 0;
  return (
    <section className="resume" aria-label="Pick up where you left off">
      {last && (
        <button className="resume-last" onClick={() => onOpen(last)}>
          <span className="resume-kicker">Pick up where you left off</span>
          <span className="resume-title">{last.title}</span>
          <span className="resume-meta">
            {ago(last.at)}
            {bpm ? `, at ${bpm} bpm` : ""}
          </span>
          <span className="resume-go" aria-hidden>
            <ArrowIcon />
          </span>
        </button>
      )}
      <div className="resume-side">
        {!summary.sessions && !records.length ? (
          <p className="resume-hint">
            Log a session on any screen and your streak and best tempo show up
            here.
          </p>
        ) : (
          <dl className="resume-stats">
            <div>
              <dt>day streak</dt>
              <dd>{summary.streakDays}</dd>
            </div>
            <div>
              <dt>min today</dt>
              <dd>{summary.minutesToday}</dd>
            </div>
            <div>
              <dt>best bpm</dt>
              <dd>{summary.bestBpm || "–"}</dd>
            </div>
            {records.map((r) => (
              <div key={r.chords.join("-") + r.seconds}>
                <dt>
                  {r.chords.join(" ⇄ ")} in {r.seconds} s
                </dt>
                <dd>{r.count}</dd>
              </div>
            ))}
          </dl>
        )}
        {others.length > 0 && (
          <ul className="resume-pins" aria-label="Pinned screens">
            {others.map((p) => (
              <li key={p.id}>
                <button className="chip" onClick={() => onOpen(p)}>
                  {p.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ago(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

function GuitarIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <path
        d="M10.5 5.5 14 2M12.5 1.5l2 2M9.2 6.8a2.6 2.6 0 0 0-3.6-.4c-.6.5-.7 1.3-1.5 1.6-1 .3-2.4.4-2.6 1.9-.3 2 1.9 4.2 3.9 3.9 1.5-.2 1.6-1.6 1.9-2.6.3-.8 1.1-.9 1.6-1.5a2.6 2.6 0 0 0 .3-2.9Z"
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="6.6" cy="9.4" r="1" fill="currentColor" />
    </svg>
  );
}

function Logo() {
  return (
    <svg
      viewBox="0 0 32 32"
      width="26"
      height="26"
      aria-hidden
      className="logo"
    >
      <rect x="3" y="5" width="26" height="22" rx="4" className="logo-board" />
      {[9, 15, 21].map((x) => (
        <line key={x} x1={x} y1="5" x2={x} y2="27" className="logo-fret" />
      ))}
      {[11, 16, 21].map((y) => (
        <line key={y} x1="3" y1={y} x2="29" y2={y} className="logo-string" />
      ))}
      <circle cx="18" cy="16" r="3.2" className="logo-dot" />
    </svg>
  );
}
const ArrowIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
    <path
      d="M3 8h9M8.5 4l4 4-4 4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const PinIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
    <path
      d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6zM8 8.5V14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
  </svg>
);
const CodeIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
    <path
      d="M5.5 4 2 8l3.5 4M10.5 4 14 8l-3.5 4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const VolIcon = () => (
  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
    <path d="M2.5 6h2.5L8.5 3v10L5 10H2.5z" fill="currentColor" />
    <path
      d="M11 5.5a3.5 3.5 0 0 1 0 5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
);
const SunIcon = () => (
  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
    <circle cx="8" cy="8" r="3" fill="currentColor" />
    <path
      d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6 13 13M3 13l1.4-1.4M11.6 4.4 13 3"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
);
const MoonIcon = () => (
  <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
    <path
      d="M12.5 10.5A5.5 5.5 0 0 1 5.5 3.5a5.5 5.5 0 1 0 7 7z"
      fill="currentColor"
    />
  </svg>
);
