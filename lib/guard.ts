// The guard: a program must use known parts, real chords, tempos 30-240, valid patterns,
// known tools, and must not carry song lyrics. Runs on the server after each answer and
// on the client before a pin or replay is shown.
import { createParser, mergeStatements } from "@openuidev/lang-core";
import { parsePick, parseStrum } from "./audio/scheduler";
import { chordInfo, isValidChord, progression, scaleInfo } from "./theory";
import { parseTab } from "./tab";

export interface GuardIssue {
  code: string;
  message: string;
  statementId?: string;
}
export interface GuardResult {
  ok: boolean;
  issues: GuardIssue[];
  title: string;
}

const TOOLS = new Set(["theory.chord", "theory.voicings", "theory.scale", "theory.progression", "mic.pitch", "mic.chord", "practice.log", "audio.play", "audio.stop", "log.session", "pin.save"]);
const CHORD_PROPS: Record<string, string[]> = { ChordDiagram: ["chord", "compare"], ChordCheck: ["chord"], Keyboard: ["chord"], Fretboard: ["chord"] };
const LIST_PROPS: Record<string, string[]> = { ProgressionTimeline: ["chords"], LoopRange: ["chords"] };

type AST = { k: string; v?: unknown; els?: AST[]; entries?: [string, AST][] };
function lit(a: AST | null | undefined): unknown {
  if (!a) return undefined;
  switch (a.k) {
    case "Str":
    case "Num":
    case "Bool":
      return a.v;
    case "Null":
      return null;
    case "Arr":
      return (a.els ?? []).map(lit);
    case "Obj":
      return Object.fromEntries((a.entries ?? []).map(([k, v]) => [k, lit(v)]));
    default:
      return undefined; // runtime value, not checkable statically
  }
}

/** Looks like lyrics: several short prose lines, or a long block of words. */
export function looksLikeLyrics(s: string): boolean {
  const lines = s.split(/\n|\s\/\s/).map((l) => l.trim()).filter(Boolean);
  const wordy = lines.filter((l) => /[a-z]{2,}\s+[a-z]{2,}\s+[a-z]{2,}/i.test(l) && !/^[A-G][#b]?(m|maj|dim|sus|add|\d|\s|\/|[A-G#b])*$/.test(l));
  return wordy.length >= 3 || s.length > 420;
}

let parserCache: { schema: unknown; parser: ReturnType<typeof createParser> } | null = null;
function parserFor(schema: unknown) {
  if (!parserCache || parserCache.schema !== schema) parserCache = { schema, parser: createParser(schema as any, "Screen") };
  return parserCache.parser;
}

export function guard(text: string, schema: unknown): GuardResult {
  const issues: GuardIssue[] = [];
  let title = "";
  let r;
  try {
    r = parserFor(schema).parse(text);
  } catch (e) {
    return { ok: false, issues: [{ code: "parse-exception", message: String(e) }], title };
  }
  if (!r.root || r.root.typeName !== "Screen") issues.push({ code: "no-root", message: "The program needs root = Screen(title, [parts])." });
  for (const e of r.meta.errors) {
    if ((e as any).severity === "warning") continue;
    const hint = (e as any).hint ? ` ${(e as any).hint}.` : "";
    const named = (e.code as string) === "excess-args" ? " Arguments are positional: write Part(a, b, null, d), never name: value." : "";
    issues.push({ code: e.code, message: `${(e as any).message ?? e.code}.${hint}${named}`, statementId: (e as any).statementId });
  }
  for (const o of r.meta.orphaned) issues.push({ code: "orphan", message: `"${o}" is defined but never used: put it in a parent's children or remove it.`, statementId: o });
  for (const u of r.meta.unresolved)
    issues.push({ code: "unresolved", message: `"${u}" is referenced but never defined. If you wrote ${u}: value inside a call, arguments are positional instead.`, statementId: u });

  const bindings = new Map<string, Set<string>>(); // $var -> pattern parts bound to it
  const used = new Map<string, { id?: string; props: any }[]>();
  const computed: string[][] = []; // chords each theory.progression gives // part name -> uses, for the filler checks
  const timelineBeats: number[] = [];
  const walk = (node: any, stmt?: string) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, stmt));
    if (node.type !== "element") return;
    const id = node.statementId ?? stmt;
    const p = node.props ?? {};
    if (node.typeName === "Screen" && typeof p.title === "string") title = p.title;
    used.set(node.typeName, [...(used.get(node.typeName) ?? []), { id, props: p }]);
    for (const k of CHORD_PROPS[node.typeName] ?? [])
      if (typeof p[k] === "string" && p[k] && !isValidChord(p[k])) issues.push({ code: "bad-chord", message: `"${p[k]}" is not a chord symbol.`, statementId: id });
    for (const k of LIST_PROPS[node.typeName] ?? [])
      if (Array.isArray(p[k]))
        for (const c of p[k]) {
          const name = typeof c === "string" ? c : c?.name;
          if (typeof name === "string" && !isValidChord(name)) issues.push({ code: "bad-chord", message: `"${name}" is not a chord symbol.`, statementId: id });
        }
    if (node.typeName === "TempoSlider")
      for (const k of ["min", "max", "rampTo"]) if (typeof p[k] === "number" && (p[k] < 30 || p[k] > 240)) issues.push({ code: "bad-tempo", message: `TempoSlider ${k} ${p[k]} is outside 30-240.`, statementId: id });
    if (node.typeName === "StrumGrid" && typeof p.pattern === "string" && !parseStrum(p.pattern)) issues.push({ code: "bad-pattern", message: `Strum pattern "${p.pattern}" must be 4/6/8/12/16 steps of D U x -.`, statementId: id });
    if (node.typeName === "Tab") {
      if (typeof p.tab !== "string") issues.push({ code: "bad-tab", message: `Tab needs the tab as a string ("6:0/8 6:3/8 | ...").`, statementId: id });
      else {
        const t = parseTab(p.tab, p.instrument === "ukulele" ? "ukulele" : "guitar", p.beats === 3 ? 3 : p.beats === 6 ? 6 : 4);
        // the first few findings are enough for a repair round
        for (const e of t.errors.slice(0, 4)) issues.push({ code: "bad-tab", message: e, statementId: id });
      }
      if (typeof p.tempo === "number" && (p.tempo < 30 || p.tempo > 240)) issues.push({ code: "bad-tempo", message: `Tab tempo ${p.tempo} is outside 30-240.`, statementId: id });
    }
    if (node.typeName === "ChangeChallenge" && Array.isArray(p.chords)) {
      const cs = p.chords.filter((c: unknown) => typeof c === "string") as string[];
      for (const c of cs) if (!isValidChord(c)) issues.push({ code: "bad-chord", message: `"${c}" is not a chord symbol.`, statementId: id });
      if (cs.length < 2 || cs.length > 4) issues.push({ code: "bad-drill", message: `ChangeChallenge needs 2 to 4 chords, got ${cs.length}.`, statementId: id });
      if (cs.some((c, i) => c === cs[(i + 1) % cs.length])) issues.push({ code: "bad-drill", message: `ChangeChallenge chords must change: neighbours (and last to first) must differ.`, statementId: id });
      if (typeof p.seconds === "number" && (p.seconds < 15 || p.seconds > 300)) issues.push({ code: "bad-drill", message: `ChangeChallenge seconds ${p.seconds} is outside 15-300.`, statementId: id });
    }
    if (node.typeName === "SpeedTrainer") {
      const { from, to, step } = p;
      if (typeof from === "number" && typeof to === "number") {
        if (from < 30 || to > 240) issues.push({ code: "bad-tempo", message: `SpeedTrainer ${from}-${to} must stay within 30-240.`, statementId: id });
        if (from >= to) issues.push({ code: "bad-drill", message: `SpeedTrainer from (${from}) must be below to (${to}).`, statementId: id });
      }
      if (typeof step === "number" && (step < 1 || step > 20)) issues.push({ code: "bad-drill", message: `SpeedTrainer step ${step} is outside 1-20.`, statementId: id });
    }
    if (node.typeName === "FretQuiz") {
      const top = p.instrument === "ukulele" ? 4 : 6;
      if (Array.isArray(p.strings) && p.strings.some((x: unknown) => typeof x !== "number" || x < 1 || x > top)) issues.push({ code: "bad-drill", message: `FretQuiz strings are counted 1-${top} (${top} = lowest).`, statementId: id });
      if (typeof p.maxFret === "number" && (p.maxFret < 3 || p.maxFret > 15)) issues.push({ code: "bad-drill", message: `FretQuiz maxFret ${p.maxFret} is outside 3-15.`, statementId: id });
    }
    if (node.typeName === "TimingMeter" && typeof p.subdivision === "number" && p.subdivision !== 1 && p.subdivision !== 2) issues.push({ code: "bad-drill", message: `TimingMeter subdivision is 1 (beats) or 2 (eighths).`, statementId: id });
    if (node.typeName === "PickPattern" && typeof p.pattern === "string" && !parsePick(p.pattern)) issues.push({ code: "bad-pattern", message: `Pick pattern "${p.pattern}" must be 4-16 steps of B A 1-6 -.`, statementId: id });
    if (Array.isArray(p.children))
      for (const c of p.children)
        if (c && c.k === "RuntimeRef")
          issues.push({ code: "query-in-layout", message: `"${c.n}" is a Query or Mutation result, not a part. Pass it to a part (ProgressionTimeline(${c.n}.chords)) instead of listing it in children.`, statementId: id });
    if (node.typeName === "ProgressionTimeline") timelineBeats.push(typeof p.beats === "number" ? p.beats : 4);
    if ((node.typeName === "StrumGrid" || node.typeName === "PickPattern") && p.pattern?.k === "StateRef") {
      const set = bindings.get(p.pattern.n) ?? new Set();
      set.add(node.typeName);
      bindings.set(p.pattern.n, set);
    }
    if (node.typeName === "Text" && typeof p.text === "string" && looksLikeLyrics(p.text)) issues.push({ code: "lyrics", message: "Text looks like song lyrics. Never write lyrics.", statementId: id });
    for (const v of Object.values(p)) if (v && typeof v === "object") walk(v, id);
  };
  walk(r.root);
  // Filler: parts that repeat a job another part on the screen already does.
  const has = (n: string) => used.has(n);
  const playable = has("ProgressionTimeline") || has("Tab");
  if (has("ChangeChallenge") || has("FretQuiz"))
    for (const n of ["Timer", "Counter"])
      for (const u of used.get(n) ?? [])
        issues.push({ code: "filler", message: `${n} repeats what ${has("ChangeChallenge") ? "ChangeChallenge" : "FretQuiz"} already does (it keeps its own clock and count). Remove the ${n}.`, statementId: u.id });
  for (const u of used.get("Timer") ?? [])
    if (u.props.withPlayback === true && !playable) issues.push({ code: "filler", message: `Timer withPlayback has nothing to play on this screen: drop withPlayback or the Timer.`, statementId: u.id });
  if ((has("ProgressionTimeline") || has("Tab")) && /Mutation\(\s*"audio\.(play|stop)"/.test(text))
    issues.push({ code: "filler", message: "The ProgressionTimeline (or Tab) already has its own play button: remove the audio.play / audio.stop Mutations and the Buttons that run them." });
  if ((used.get("ProgressionTimeline") ?? []).some((u) => u.props.diagrams === true))
    for (const u of used.get("ChordDiagram") ?? [])
      if (!u.props.compare && !u.props.voicing && !u.props.lit)
        issues.push({ code: "filler", message: `The ProgressionTimeline already draws a chart for each chord (diagrams: true): remove the separate ChordDiagram("${u.props.chord}") or set diagrams to false.`, statementId: u.id });
  if (has("FretQuiz"))
    for (const u of used.get("Fretboard") ?? [])
      if (u.props.scale == null && u.props.chord == null)
        issues.push({ code: "filler", message: "FretQuiz draws its own neck (Show me reveals a note): a Fretboard of every note beside it gives the answers away. Remove that Fretboard.", statementId: u.id });
  if ((used.get("TempoSlider")?.length ?? 0) > 1) issues.push({ code: "filler", message: "Two TempoSliders on one screen: keep one.", statementId: used.get("TempoSlider")![1].id });
  for (const u of used.get("NextSteps") ?? []) {
    const steps = Array.isArray(u.props.steps) ? u.props.steps : [];
    if (steps.length > 4 || steps.some((x: unknown) => typeof x === "string" && x.length > 40)) issues.push({ code: "bad-next", message: "NextSteps takes 2-4 short steps (under 40 characters each).", statementId: u.id });
  }
  for (const [v, parts] of bindings) {
    if (parts.size > 1) issues.push({ code: "shared-pattern", message: `StrumGrid and PickPattern both bind ${v}. Give each its own variable ($strum = "D-DU-UDU", $pick = "B 3 2 1 A 3 2 1") or use only one.`, statementId: v });
    // a strum string in a PickPattern (or the reverse) passes the state check but plays nonsense
    const val = r.stateDeclarations[v];
    if (parts.size === 1 && typeof val === "string") {
      if (parts.has("PickPattern") && !parsePick(val)) issues.push({ code: "bad-pattern", message: `PickPattern binds ${v} = "${val}", which is not a pick pattern (B A 1-6 -, e.g. "B 3 2 1 A 3 2 1"). For down/up strums use StrumGrid.`, statementId: v });
      if (parts.has("StrumGrid") && !parseStrum(val)) issues.push({ code: "bad-pattern", message: `StrumGrid binds ${v} = "${val}", which is not a strum pattern (D U x -, e.g. "D-DU-UDU"). For picking use PickPattern.`, statementId: v });
    }
  }

  // Lines that are not statements are silently skipped by the parser: the part never renders.
  {
    let buf = "";
    for (const line of text.replace(/```\w*/g, "").split("\n")) {
      const trimmed = line.trim();
      if (depth(buf) === 0 && trimmed && !trimmed.startsWith("//") && !trimmed.startsWith("#") && !/^\$?[A-Za-z_]\w*\s*=/.test(trimmed) && !/^[?:]/.test(trimmed))
        issues.push({ code: "stray-line", message: `"${trimmed.slice(0, 50)}" is not a statement, so it is dropped. Write name = Part(...) and reference it from root.` });
      buf = depth(buf) === 0 ? line : buf + "\n" + line;
    }
  }

  // Meter: a 6-step pattern is 3 beats per bar, an 8-step one 4.
  {
    const lens = Object.entries(r.stateDeclarations)
      .filter(([k, v]) => /pattern|strum|pick/i.test(k) && typeof v === "string")
      .map(([, v]) => (parseStrum(v as string) ?? parsePick(v as string))?.length ?? 0);
    const beats = timelineBeats;
    for (const L of lens)
      for (const b of beats)
        if ((L === 6 && b % 3 !== 0) || ((L === 8 || L === 16) && b % 2 !== 0 && b !== 1))
          issues.push({ code: "meter", message: `A ${L}-step pattern is ${L === 6 ? 3 : 4} beats per bar but the timeline gives each chord ${b} beats. Use ${L === 6 ? "beats 3 or 6, or an 8-step pattern" : "4 beats, or a 6-step pattern for 3/4"}.` });
  }

  // Names defined twice make the screen jump at the end of the stream.
  const heads = statementHeads(text);
  for (const [name, n] of heads) if (n > 1) issues.push({ code: "duplicate", message: `"${name}" is defined ${n} times. Define each name once.`, statementId: name });

  // State defaults: tempos and patterns.
  for (const [k, v] of Object.entries(r.stateDeclarations)) {
    if (v && typeof v === "object" && (v as any).type === "element") issues.push({ code: "state-component", message: `${k} holds a part. $variables hold values; define parts as plain statements (name = Part(...)).`, statementId: k });
    if (/bpm|tempo/i.test(k) && typeof v === "number" && (v < 30 || v > 240)) issues.push({ code: "bad-tempo", message: `${k} = ${v} is outside 30-240 bpm.`, statementId: k });
    if (/pattern|strum|pick/i.test(k) && typeof v === "string" && !parseStrum(v) && !parsePick(v)) issues.push({ code: "bad-pattern", message: `${k} = "${v}" is not a strum (D U x -) or pick (B A 1-6 -) pattern.`, statementId: k });
    if (typeof v === "string" && looksLikeLyrics(v)) issues.push({ code: "lyrics", message: "A string looks like song lyrics. Never write lyrics.", statementId: k });
  }

  // Tools and their literal arguments.
  for (const q of [...r.queryStatements, ...r.mutationStatements]) {
    const tool = lit(q.toolAST as AST);
    if (typeof tool !== "string" || !TOOLS.has(tool)) {
      issues.push({ code: "unknown-tool", message: `Unknown tool ${JSON.stringify(tool)}. Tools: ${[...TOOLS].join(", ")}.`, statementId: q.statementId });
      continue;
    }
    const args = (lit(q.argsAST as AST) ?? {}) as Record<string, unknown>;
    if (tool === "theory.progression" && Array.isArray(args.roman)) {
      const key = String(args.key ?? "C");
      if (!isValidChord(key.replace(/m$/, "")) && !isValidChord(key)) issues.push({ code: "bad-key", message: `Key "${key}" is not a key.`, statementId: q.statementId });
      // "i" is a minor tonic: in a major key the capital VI, III, VII come out as major-key chords (B, F#, C# in D)
      const rs = (args.roman as string[]).map(String);
      if (!/m$/.test(key) && rs.some((r) => /^i(?![iv])/.test(r)) && rs.some((r) => /^(III|VI|VII)(?![I])/.test(r)))
        issues.push({ code: "bad-key", message: `Roman numeral "i" is a minor tonic, but key "${key}" is major: use key "${key}m" for a minor key.`, statementId: q.statementId });
      computed.push(progression(key, rs).map((c) => c.name));
      progression(key, args.roman as string[]).forEach((c, i) => {
        if (!c.name) issues.push({ code: "bad-roman", message: `Roman numeral "${(args.roman as string[])[i]}" does not give a chord.`, statementId: q.statementId });
      });
    }
    if ((tool === "theory.chord" || tool === "theory.voicings") && typeof args.name === "string" && !isValidChord(args.name)) issues.push({ code: "bad-chord", message: `"${args.name}" is not a chord symbol.`, statementId: q.statementId });
    if (tool === "mic.chord" && typeof args.target === "string" && !isValidChord(args.target)) issues.push({ code: "bad-chord", message: `"${args.target}" is not a chord symbol.`, statementId: q.statementId });
    if (tool === "theory.scale" && typeof args.tonic === "string" && !scaleInfo(args.tonic, String(args.type ?? "major"))) issues.push({ code: "bad-scale", message: `Unknown scale "${args.tonic} ${args.type}".`, statementId: q.statementId });
    if (tool === "audio.play" && typeof args.bpm === "number" && (args.bpm < 30 || args.bpm > 240)) issues.push({ code: "bad-tempo", message: `audio.play bpm ${args.bpm} is outside 30-240.`, statementId: q.statementId });
  }
  // A timeline titled with chord names must name the chords the code computed ("Bm F#m G D" over D, vi III IV I
  // plays F#, not F#m): the title is what the student reads, the chords are what they hear.
  const same = (a: string, b: string) => chordInfo(a)?.chroma.join() === chordInfo(b)?.chroma.join();
  for (const u of used.get("ProgressionTimeline") ?? []) {
    const names = typeof u.props.title === "string" ? u.props.title.split(/[\s,→–-]+/).filter(Boolean) : [];
    if (names.length < 2 || !names.every((n: string) => isValidChord(n)) || !computed.length) continue;
    if (!computed.some((c) => c.length >= names.length && names.every((n: string, i: number) => same(n, c[i]))))
      issues.push({ code: "bad-title", message: `The timeline title "${u.props.title}" names other chords than the progression gives (${computed.map((c) => c.join(" ")).join(" / ")}). Title it with the computed chords, or fix the key and numerals.`, statementId: u.id });
  }
  // De-duplicate.
  const seen = new Set<string>();
  const unique = issues.filter((i) => {
    const k = `${i.code}|${i.statementId}|${i.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { ok: unique.length === 0, issues: unique, title };
}

/** Merge a follow-up patch into the current program (spec section 7). */
export function applyEdit(current: string, patch: string): string {
  const merged = mergeStatements(current, patch, "root");
  // The merge drops statements nothing reaches. A follow-up that adds a part ("add a solo") but forgets to
  // put it in root would vanish silently, so the new top parts are appended to the screen instead.
  const kept = statementMap(merged);
  const dropped = [...statementMap(patch)].filter(([k]) => !kept.has(k));
  if (!dropped.length) return merged;
  const tops = dropped
    .map(([k]) => k)
    .filter((k) => !k.startsWith("$") && k !== "root" && !dropped.some(([o, body]) => o !== k && new RegExp(`\\b${k}\\b`).test(body.slice(body.indexOf("=") + 1))));
  const adopted = adoptOrphans([merged, ...dropped.map(([, body]) => body)].join("\n"), tops.map((k) => ({ code: "orphan", message: "", statementId: k })));
  return adopted ? mergeStatements(adopted, "", "root") : merged;
}

/** Top-level statements of a program, name -> full text. */
function statementMap(t: string): Map<string, string> {
  const m = new Map<string, string>();
  let cur = "";
  let buf: string[] = [];
  const flush = () => cur && m.set(cur, buf.join("\n").trim());
  for (const line of t.split("\n")) {
    const head = /^\s*(\$?[A-Za-z_][\w]*)\s*=(?!=)/.exec(line);
    if (head && depth(buf.join("\n")) === 0) {
      flush();
      cur = head[1];
      buf = [line];
    } else buf.push(line);
  }
  flush();
  return m;
}

function statementHeads(t: string): Map<string, number> {
  const out = new Map<string, number>();
  let buf = "";
  for (const line of t.split("\n")) {
    const head = /^\s*(\$?[A-Za-z_][\w]*)\s*=(?!=)/.exec(line);
    if (head && depth(buf) === 0) {
      out.set(head[1], (out.get(head[1]) ?? 0) + 1);
      buf = line;
    } else buf += "\n" + line;
  }
  return out;
}

/** Statement names whose text differs between two programs (for the "Changed" spotlight). */
export function changedStatements(before: string, after: string): string[] {
  const a = statementMap(before);
  const b = statementMap(after);
  const changed = new Set([...b.keys()].filter((k) => a.get(k) !== b.get(k)));
  // A new state default (say $bpm) changes every part bound to it, so those light up too.
  for (const v of [...changed].filter((k) => k.startsWith("$"))) {
    const re = new RegExp(`\\${v}\\b`);
    for (const [k, body] of b) if (!k.startsWith("$") && k !== "root" && re.test(body.slice(body.indexOf("=") + 1))) changed.add(k);
  }
  return [...changed];
}
function depth(s: string) {
  let d = 0;
  let q: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if ("([{".includes(c)) d++;
    else if (")]}".includes(c)) d--;
  }
  return d;
}

/** The safe screen shown when generation and repair both fail. */
export function fallbackProgram(question: string): string {
  const q = question.replace(/["\\\n]/g, " ").slice(0, 60);
  return `root = Screen("Practice room", [note, play, feel, tune], "Couldn't build a screen for “${q}”. Here is a warm-up while you rephrase.", ["Warm-up"])
note = Text("Try naming chords, a key or a song, like “Am F C G in 3/4” or “12-bar blues in E”.", "muted")
play = ProgressionTimeline(["G", "Em", "C", "D"], 4, "guitar", true, "G Em C D warm-up")
$bpm = 72
$pattern = "D-DU-UDU"
feel = Stack([StrumGrid($pattern), TempoSlider($bpm, 50, 140), Metronome(true, 4)], "row")
pitch = Query("mic.pitch", {instrument: "guitar"}, {}, 0.1)
tune = Card([Tuner(pitch, "guitar")], "Tune up")`;
}

/**
 * Code-side repair before spending a model call: statements the model defined but forgot to
 * place (orphans) are appended to the root's children. Returns null when it can't help.
 */
export function adoptOrphans(text: string, issues: GuardIssue[]): string | null {
  // Also takes names the root lists but never defines (the model renamed a block): they are dropped from the root.
  if (!issues.some((i) => i.code === "orphan") || issues.some((i) => (i.code !== "orphan" && i.code !== "unresolved") || !i.statementId)) return null;
  const missing = issues.filter((i) => i.code === "unresolved").map((i) => i.statementId!);
  const orphans = issues.filter((i) => i.code === "orphan");
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /^\s*root\s*=\s*Screen\(/.test(l));
  if (at < 0) return null;
  const line = lines[at];
  const open = line.indexOf("[");
  if (open < 0) return null;
  let d = 0;
  let q: string | null = null;
  for (let i = open; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === "\\") i++;
      else if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'") q = c;
    else if (c === "[" || c === "(" || c === "{") d++;
    else if (c === "]" || c === ")" || c === "}") {
      d--;
      if (d === 0) {
        const kept = line.slice(open + 1, i).split(",").map((x) => x.trim()).filter((x) => x && !missing.includes(x));
        // an undefined name used anywhere but the root's children list can't be fixed by dropping it
        if (missing.length && line.slice(open + 1, i).split(",").map((x) => x.trim()).filter((x) => missing.includes(x)).length !== missing.length) return null;
        if (missing.some((m) => lines.some((l, k) => k !== at && new RegExp(`\\b${m}\\b`).test(l)))) return null;
        lines[at] = line.slice(0, open + 1) + [...kept, ...orphans.map((o) => o.statementId!)].join(", ") + line.slice(i);
        return lines.join("\n");
      }
    }
  }
  return null;
}
