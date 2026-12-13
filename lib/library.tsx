"use client";
// The Woodshed part library: small generic music parts the model composes into screens.
import {
  createLibrary,
  defineComponent,
  reactive,
  useIsStreaming,
  useStateField,
  useTriggerAction,
  action,
} from "@openuidev/react-lang";
import { createContext, useContext, useState, type ReactNode } from "react";
import { z } from "zod/v4";
import { ChordCheckView, TunerView } from "@/components/parts/listen";
import { TabView } from "@/components/parts/tab";
import {
  BandView,
  ChangeChallengeView,
  FretQuizView,
  SpeedTrainerView,
  TimingMeterView,
} from "@/components/parts/drills";
import {
  ChordDiagramView,
  FretboardView,
  KeyboardView,
} from "@/components/parts/music";
import {
  CounterView,
  LoopRangeView,
  MetronomeView,
  PickPatternView,
  PracticeLogView,
  ProgressionTimelineView,
  StrumGridView,
  TempoSliderView,
  TimerView,
} from "@/components/parts/practice";
import { useScreen } from "./client";

const instrument = z
  .enum(["guitar", "ukulele", "piano"])
  .optional()
  .describe('"guitar" (default), "ukulele" or "piano"');
const chordList = z
  .array(
    z.union([
      z.string(),
      z.object({
        name: z.string(),
        roman: z.string().optional(),
        beats: z.number().optional(),
      }),
    ]),
  )
  .describe(
    'chord names like ["Am","F","C","G"], or a theory.progression result\'s .chords',
  );

// A part wrapper: entrance motion while streaming, and a spotlight when a follow-up edit changed it.
const ChangedCtx = createContext(false);
function Part({
  id,
  kind,
  children,
  wide,
}: {
  id?: string;
  kind: string;
  children: ReactNode;
  wide?: boolean;
}) {
  const { changed, editId } = useScreen();
  const inherited = useContext(ChangedCtx);
  const isChanged = !!id && changed.has(id);
  return (
    <ChangedCtx.Provider value={inherited || isChanged}>
      <div
        className={`part part-${kind} ${wide ? "wide" : ""} ${isChanged && !inherited ? "changed" : ""}`}
        data-statement={id}
        key={isChanged ? `c${editId}` : undefined}
      >
        {isChanged && !inherited && (
          <span className="changed-flag" aria-hidden>
            Changed
          </span>
        )}
        {children}
      </div>
    </ChangedCtx.Provider>
  );
}

// ---------------------------------------------------------------------------
// Layout

const Screen = defineComponent({
  name: "Screen",
  description:
    "The whole practice screen (root). A short title, the parts, an optional one-line subtitle and a few tags (key, tempo, level).",
  props: z.object({
    title: z.string(),
    children: z.array(z.any()),
    subtitle: z.string().optional(),
    tags: z.array(z.string()).optional(),
  }),
  component: ({ props, renderNode }) => (
    <ScreenDesk props={props} renderNode={renderNode} />
  ),
});

// ---------------------------------------------------------------------------
// The practice desk: one screen, no page scroll. The model picks the parts; where they sit follows from what
// they are. What you play is the stage (tabs when there are several), the knobs that shape it are a dock along
// the bottom, everything that supports it (charts, tips, the log) is a side column.

type Node = {
  type?: string;
  typeName?: string;
  props?: Record<string, any>;
  statementId?: string;
};
const STAGE = new Set([
  "ProgressionTimeline",
  "Tab",
  "ChangeChallenge",
  "FretQuiz",
  "TimingMeter",
  "ChordCheck",
  "Keyboard",
  "Fretboard",
]); // the Tuner is a tool beside the work, in the side column
const DOCK = new Set(["StrumGrid", "TempoSlider", "Metronome"]);
const DRILLS = new Set(["ChangeChallenge", "FretQuiz", "TimingMeter"]); // SpeedTrainer rides beside the music, in the side column
const isEl = (n: unknown): n is Node =>
  !!n && typeof n === "object" && (n as Node).type === "element";
const kids = (n: Node): Node[] =>
  Array.isArray(n.props?.children) ? n.props!.children.filter(isEl) : [];
const typesIn = (n: Node): string[] => [
  n.typeName ?? "",
  ...kids(n).flatMap(typesIn),
];

/** A Card or Stack that mixes what you play with knobs is opened up, so each piece goes to its own place. */
function flatten(n: Node, label?: string): { node: Node; label?: string }[] {
  if ((n.typeName === "Card" || n.typeName === "Stack") && kids(n).length) {
    const inner = kids(n).map((k) => typesIn(k));
    const mixes =
      inner.some((t) => t.some((x) => STAGE.has(x))) &&
      inner.some((t) => !t.some((x) => STAGE.has(x)));
    const allDock = inner.every((t) =>
      t.every((x) => DOCK.has(x) || x === "Stack"),
    );
    if (mixes || allDock)
      return kids(n).flatMap((k, i) =>
        flatten(k, i === 0 ? (label ?? n.props?.title) : undefined),
      );
  }
  return [{ node: n, label }];
}

function region(n: Node): "stage" | "dock" | "next" | "side" {
  if (n.typeName === "NextSteps") return "next";
  const t = typesIn(n);
  if (t.some((x) => STAGE.has(x))) return "stage";
  if (t.every((x) => DOCK.has(x) || x === "Stack")) return "dock";
  return "side";
}

const OPEN = new Set(["SpeedTrainer", "PickPattern"]); // side parts the answer is about: their panel starts open

function partLabel(n: Node, label?: string): string {
  const p = n.props ?? {};
  if (label) return label;
  const t = typesIn(n);
  switch (n.typeName) {
    case "Band":
      return "Band";
    case "PickPattern":
      return "Picking";
    case "PracticeLog":
      return "Progress";
    case "Text":
      return "Tip";
    case "LoopRange":
      return "Loop";
    case "Counter":
    case "Timer":
      return "Timer";
    case "ChordDiagram":
      return `${p.chord ?? "Chord"} chart`;
    case "Stack":
      return t.includes("ChordDiagram")
        ? "Chords"
        : t.includes("Text")
          ? "Tips"
          : "More";
    case "ProgressionTimeline":
    case "Tab":
      return p.title || (n.typeName === "Tab" ? "Tab" : "Progression");
    case "Card":
      return p.title || (t.includes("ChordDiagram") ? "Chords" : "Practice");
    case "ChangeChallenge":
      return "One-minute changes";
    case "FretQuiz":
      return "Note quiz";
    case "TimingMeter":
      return "Timing";
    case "SpeedTrainer":
      return "Speed trainer";
    case "ChordCheck":
      return `Check ${p.chord ?? "a chord"}`;
    case "Tuner":
      return "Tuner";
    case "Fretboard":
      return "On the neck";
    case "Keyboard":
      return "Keys";
    default:
      return n.typeName ?? "Part";
  }
}

function ScreenDesk({
  props,
  renderNode,
}: {
  props: any;
  renderNode: (n: unknown) => ReactNode;
}) {
  const all: Node[] = (
    Array.isArray(props.children) ? props.children : []
  ).filter(isEl);
  // the model's one-line intro joins the head
  const lead =
    all[0]?.typeName === "Text" && all[0].props?.variant === "lead"
      ? all[0]
      : null;
  const pieces = all.filter((n) => n !== lead).flatMap((n) => flatten(n));
  const stage = pieces.filter((x) => region(x.node) === "stage");
  const dock = pieces.filter((x) => region(x.node) === "dock");
  const next = pieces.filter((x) => region(x.node) === "next");
  const side = pieces.filter((x) => region(x.node) === "side");
  // a screen that holds a drill opens on it: the drill is what the question was about ("my strumming rushes")
  const drillAt = stage.findIndex((x) =>
    typesIn(x.node).some((t) => DRILLS.has(t)),
  );
  const [tab, setTab] = useState<number | null>(null);
  const cur = Math.min(
    tab ?? Math.max(0, drillAt),
    Math.max(0, stage.length - 1),
  );
  // one supporting part at a time, in a panel beside the stage; the ones the answer is about open by themselves
  const openFirst = side.findIndex((x) =>
    typesIn(x.node).some((t) => OPEN.has(t)),
  );
  const [panel, setPanel] = useState<number | null | undefined>(undefined);
  const open =
    panel === undefined ? (openFirst >= 0 ? openFirst : null) : panel;
  const key = (x: { node: Node }, i: number) =>
    x.node.statementId ?? `${x.node.typeName}-${i}`;
  return (
    <section className="screen" aria-label={props.title}>
      <header className="screen-head">
        <h2 className="screen-title">{props.title}</h2>
        {!!props.tags?.length && (
          <ul className="tags" aria-label="Tags">
            {props.tags.slice(0, 5).map((t: string, i: number) => (
              <li key={i} className="tag">
                {t}
              </li>
            ))}
          </ul>
        )}
        {(stage.length > 1 || side.length > 0) && (
          <nav className="desk-pills" aria-label="On this screen">
            {stage.length > 1 && (
              <div
                className="desk-tabs"
                role="tablist"
                aria-label="What to practise"
              >
                {stage.map((x, i) => (
                  <button
                    key={key(x, i)}
                    role="tab"
                    aria-selected={i === cur}
                    className={i === cur ? "on" : ""}
                    onClick={() => setTab(i)}
                  >
                    {partLabel(x.node, x.label)}
                  </button>
                ))}
              </div>
            )}
            {side.map((x, i) => (
              <button
                key={key(x, i)}
                className={`desk-pill ${i === open ? "on" : ""}`}
                aria-expanded={i === open}
                onClick={() => setPanel(i === open ? null : i)}
              >
                {partLabel(x.node, x.label)}
                <PanelIcon />
              </button>
            ))}
          </nav>
        )}
        {(props.subtitle || lead) && (
          <p className="screen-sub">
            {props.subtitle}
            {lead && (
              <span className="screen-lead">
                {" "}
                {String(lead.props?.text ?? "")}
              </span>
            )}
          </p>
        )}
      </header>
      <div
        className={`screen-body desk ${open !== null ? "has-side" : ""} ${dock.length ? "has-dock" : ""}`}
      >
        <div className="desk-main">
          <div className="desk-stage">
            {stage.map((x, i) => (
              // hidden, not unmounted: a drill keeps its count and the timeline its place while you look at another tab
              <div
                key={key(x, i)}
                className="desk-slot"
                role={stage.length > 1 ? "tabpanel" : undefined}
                hidden={i !== cur}
              >
                {renderNode(x.node)}
              </div>
            ))}
            {next.map((x, i) => (
              <div key={key(x, i)} className="desk-next">
                {renderNode(x.node)}
              </div>
            ))}
          </div>
          {side.length > 0 && (
            // every panel stays mounted (the band keeps playing, the speed trainer keeps its log); one shows
            <aside
              className="desk-side"
              aria-label="Also on this screen"
              hidden={open === null}
            >
              {side.map((x, i) => (
                <div key={key(x, i)} className="desk-aside" hidden={i !== open}>
                  {renderNode(x.node)}
                </div>
              ))}
            </aside>
          )}
        </div>
        {dock.length > 0 && (
          // the groove strip: the strum pattern and the ramp; tempo and click live in the bar below, so their parts
          // stay mounted (they keep $bpm and the engine in step) but only the ramp shows
          <div className="desk-dock" aria-label="Groove">
            {dock.map((x, i) => (
              <div key={key(x, i)} className="desk-knob">
                {renderNode(x.node)}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function PanelIcon() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
      <rect
        x="1.5"
        y="2.5"
        width="13"
        height="11"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M10 2.5v11" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

const Stack = defineComponent({
  name: "Stack",
  description:
    'Lays parts out. "row" puts them side by side (wraps on phones), "column" stacks them. "grid" makes even columns.',
  props: z.object({
    children: z.array(z.any()),
    direction: z.enum(["row", "column", "grid"]).optional(),
    gap: z.enum(["tight", "normal", "loose"]).optional(),
  }),
  component: ({ props, renderNode, statementId }) => (
    <Part id={statementId} kind="stack">
      <div
        className={`stack stack-${props.direction ?? "column"} gap-${props.gap ?? "normal"}`}
      >
        {renderNode(props.children)}
      </div>
    </Part>
  ),
});

const Card = defineComponent({
  name: "Card",
  description:
    "A titled group of parts. Keep titles short (2-4 words). note = one short line under the title.",
  props: z.object({
    children: z.array(z.any()),
    title: z.string().optional(),
    note: z.string().optional(),
  }),
  component: ({ props, renderNode, statementId }) => (
    <Part id={statementId} kind="card">
      <div className="card">
        {(props.title || props.note) && (
          <div className="card-head">
            {props.title && <h3 className="card-title">{props.title}</h3>}
            {props.note && <p className="card-note">{props.note}</p>}
          </div>
        )}
        <div className="card-body">{renderNode(props.children)}</div>
      </div>
    </Part>
  ),
});

const Text = defineComponent({
  name: "Text",
  description:
    'Short text. "lead" = one intro sentence, "tip" = a practice tip, "muted" = small print. Never song lyrics.',
  props: z.object({
    text: z.string(),
    variant: z.enum(["body", "lead", "tip", "muted"]).optional(),
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="text">
      <p className={`text text-${props.variant ?? "body"}`}>
        {String(props.text ?? "").slice(0, 400)}
      </p>
    </Part>
  ),
});

const Tag = defineComponent({
  name: "Tag",
  description: "A small label chip.",
  props: z.object({
    label: z.string(),
    tone: z.enum(["neutral", "key", "tempo", "level"]).optional(),
  }),
  component: ({ props }) => (
    <span className={`tag tag-${props.tone ?? "neutral"}`}>{props.label}</span>
  ),
});

const Button = defineComponent({
  name: "Button",
  description:
    "A button that runs an action, e.g. @Run(playDrill) or Action([@Run(logIt), @Run(history)]).",
  props: z.object({
    label: z.string(),
    action: action().optional(),
    variant: z.enum(["primary", "ghost"]).optional(),
  }),
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    return (
      <button
        className={`btn ${props.variant === "ghost" ? "" : "btn-primary"}`}
        disabled={streaming}
        onClick={() => trigger(props.label, undefined, props.action as any)}
      >
        {props.label}
      </button>
    );
  },
});

const NextSteps = defineComponent({
  name: "NextSteps",
  description:
    'End every screen with this: 2-4 short next steps the player can tap instead of typing. Each one is sent back to you as a follow-up and changes this screen, e.g. ["10 bpm slower", "Add the bridge", "Same on ukulele"]. Make them specific to this screen: tempo, harder or easier, another key or instrument, the next drill.',
  props: z.object({ steps: z.array(z.string()) }),
  component: ({ props, statementId }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const steps = (Array.isArray(props.steps) ? props.steps : [])
      .filter((x) => typeof x === "string" && x.trim())
      .slice(0, 4);
    if (!steps.length) return null;
    return (
      <Part id={statementId} kind="next" wide>
        <nav className="nextsteps" aria-label="Next steps">
          <span className="nextsteps-label">Next</span>
          {steps.map((step) => (
            // no action: OpenUI sends the label to the assistant as a follow-up (continue_conversation)
            <button
              key={step}
              className="nextstep"
              disabled={streaming}
              onClick={() => trigger(step)}
            >
              {step}
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
                <path
                  d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          ))}
        </nav>
      </Part>
    );
  },
});

// ---------------------------------------------------------------------------
// Music parts

const ChordDiagram = defineComponent({
  name: "ChordDiagram",
  description:
    "A chord chart drawn from code (fingers, barre, root). voicing: 0 = the familiar shape, 1+ = alternatives from theory.voicings. lit: true lights it green (bind to a mic.chord result's .match). compare: another chord; fingers that stay put are ringed. Tap plays it. It glows while the music is on this chord.",
  props: z.object({
    chord: z.string(),
    instrument,
    voicing: z.number().optional(),
    lit: z.boolean().optional(),
    compare: z.string().optional(),
    caption: z.string().optional(),
    size: z.enum(["sm", "md", "lg"]).optional(),
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="diagram">
      <ChordDiagramView {...(props as any)} />
    </Part>
  ),
});

const Fretboard = defineComponent({
  name: "Fretboard",
  description:
    'A guitar or ukulele neck. scale = a theory.scale result: shows its boxes, the chosen $box (1-5, 0 = all) and a "Play the box" button with a moving playhead. Or chord = a chord name to show its shape on the neck. labels: "degrees" (R, ♭3, 5…) or "notes".',
  props: z.object({
    scale: z.any().optional(),
    box: reactive(z.number().optional()),
    instrument: z.enum(["guitar", "ukulele"]).optional(),
    labels: z.enum(["degrees", "notes", "none"]).optional(),
    chord: z.string().optional(),
  }),
  component: ({ props, statementId }) => {
    const f = useStateField("box", props.box ?? 0);
    return (
      <Part id={statementId} kind="fretboard" wide>
        <FretboardView
          scale={props.scale as any}
          box={Number(f.value ?? 0)}
          setBox={(n) => f.setValue(n as any)}
          instrument={props.instrument}
          labels={props.labels}
          chord={props.chord}
        />
      </Part>
    );
  },
});

const Keyboard = defineComponent({
  name: "Keyboard",
  description:
    "A piano keyboard. chord = a chord name to light, or scale = a theory.scale result. follow: true lights whatever chord is playing. Keys play when pressed.",
  props: z.object({
    chord: z.string().optional(),
    scale: z.any().optional(),
    follow: z.boolean().optional(),
    octaves: z.number().optional(),
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="keyboard" wide>
      <KeyboardView
        chord={props.chord}
        scale={props.scale as any}
        follow={props.follow ?? true}
        octaves={props.octaves ?? 2}
      />
    </Part>
  ),
});

const ProgressionTimeline = defineComponent({
  name: "ProgressionTimeline",
  description:
    "The main playable: bars of chords with a big play button, one-bar count-in, a playhead and the current chord glowing in time. It plays with the screen's StrumGrid or PickPattern, TempoSlider, Metronome and Band. beats = beats per chord (4 = one bar). diagrams: true adds a chart for each chord. Its Play along button grades each chord from the mic. wait: true starts Play along in wait mode (no clock: each chord waits until the mic hears it), best for beginners and slow changes.",
  props: z.object({
    chords: chordList,
    beats: z.number().optional(),
    instrument,
    diagrams: z.boolean().optional(),
    title: z.string().optional(),
    wait: z.boolean().optional(),
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="timeline" wide>
      <ProgressionTimelineView
        chords={props.chords}
        beats={props.beats ?? 4}
        instrument={props.instrument}
        diagrams={props.diagrams}
        title={props.title}
        wait={props.wait}
      />
    </Part>
  ),
});

const Tab = defineComponent({
  name: "Tab",
  description:
    'Tablature that plays, with a cursor, speed 50/75/100% and bar looping. tab: bars split by "|", events by spaces. Event = notes "/" duration: ' +
    '"6:0/8" is string 6 (lowest) open for an eighth; "6:0+5:2+4:2/4" a chord for a quarter; "-/8" a rest; durations 1 2 4 8 16, "." dots ("4."); ' +
    'string 1 is the highest; fret 0-24 or x (dead note); add pm for palm mute ("6:0pm/16") and ~ to let ring ("2:5~/2"). ' +
    'Count bars in sixteenths: /1=16 /2=8 /4=4 /8=2 /16=1, a 4/4 bar is 16. A shorter bar that divides 16 repeats to fill it, so one gallop beat "6:0pm/8 6:0pm/16 6:0pm/16" makes a whole gallop bar. Power chord: "6:0+5:2/8". ' +
    "Only public-domain melodies or your own original riffs and exercises; for a copyrighted song write an original riff in a similar style and say so in a Text.",
  props: z.object({
    title: z.string(),
    tab: z.string(),
    tempo: z.number().optional(),
    instrument: z.enum(["guitar", "ukulele"]).optional(),
    beats: z.number().optional(),
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="tab" wide>
      <TabView
        tab={props.tab}
        title={props.title}
        tempo={props.tempo}
        instrument={props.instrument}
        beats={props.beats}
      />
    </Part>
  ),
});

const StrumGrid = defineComponent({
  name: "StrumGrid",
  description:
    'An editable strum pattern for one bar. pattern: 8 steps of D (down), U (up), x (muted chuck), - (rest), e.g. "D-DU-UDU"; 6 steps for 3/4, 16 for sixteenths. shuffle: true for a swung/shuffle feel (blues).',
  props: z.object({
    pattern: reactive(z.string()),
    shuffle: reactive(z.boolean().optional()),
    label: z.string().optional(),
  }),
  component: ({ props, statementId }) => {
    const p = useStateField("pattern", props.pattern);
    const s = useStateField("shuffle", props.shuffle ?? false);
    return (
      <Part id={statementId} kind="strum">
        <StrumGridView
          pattern={String(p.value ?? "")}
          setPattern={(v) => p.setValue(v as any)}
          shuffle={!!s.value}
          setShuffle={(v) => s.setValue(v as any)}
          label={props.label}
        />
      </Part>
    );
  },
});

const PickPattern = defineComponent({
  name: "PickPattern",
  description:
    'An editable fingerpicking pattern for one bar: space-separated steps, B = bass string of the chord, A = alternate bass, 1-6 = strings counted from the highest (1 = high e), - = rest, "+" pinches two (B+1). 8 steps, e.g. "B 3 2 1 A 3 2 1". Setting it makes the timeline play picked.',
  props: z.object({ pattern: reactive(z.string()), instrument }),
  component: ({ props, statementId }) => {
    const p = useStateField("pattern", props.pattern);
    return (
      <Part id={statementId} kind="pick" wide>
        <PickPatternView
          pattern={String(p.value ?? "")}
          setPattern={(v) => p.setValue(v as any)}
          instrument={props.instrument}
        />
      </Part>
    );
  },
});

const Metronome = defineComponent({
  name: "Metronome",
  description:
    "Beat lights with an accented 1, and an on/off click that follows the tempo. on: bind a $boolean. beats: beats per bar.",
  props: z.object({
    on: reactive(z.boolean().optional()),
    beats: z.number().optional(),
  }),
  component: ({ props, statementId }) => {
    const f = useStateField("metronome", props.on ?? true);
    return (
      <Part id={statementId} kind="metronome">
        <MetronomeView
          on={f.value !== false}
          setOn={(v) => f.setValue(v as any)}
          beats={props.beats ?? 4}
        />
      </Part>
    );
  },
});

const TempoSlider = defineComponent({
  name: "TempoSlider",
  description:
    "Tempo in bpm (30-240), changes the music live. Start slow for learners. rampTo + rampStep add a tempo ramp toggle that speeds up each loop.",
  props: z.object({
    bpm: reactive(z.number()),
    min: z.number().optional(),
    max: z.number().optional(),
    rampTo: z.number().optional(),
    rampStep: z.number().optional(),
  }),
  component: ({ props, statementId }) => {
    const f = useStateField("bpm", props.bpm);
    return (
      <Part id={statementId} kind="tempo">
        <TempoSliderView
          bpm={Number(f.value ?? 80)}
          setBpm={(v) => f.setValue(v as any)}
          min={props.min}
          max={props.max}
          rampTo={props.rampTo}
          rampStep={props.rampStep}
        />
      </Part>
    );
  },
});

const LoopRange = defineComponent({
  name: "LoopRange",
  description:
    "Pick a few bars of the progression to loop. range: bind a $variable (null = loop everything). chords: same chords as the timeline.",
  props: z.object({
    range: reactive(z.array(z.number()).nullable().optional()),
    chords: chordList,
  }),
  component: ({ props, statementId }) => {
    const f = useStateField("range", props.range ?? null);
    return (
      <Part id={statementId} kind="loop" wide>
        <LoopRangeView
          range={(f.value as number[]) ?? null}
          setRange={(v) => f.setValue(v as any)}
          chords={props.chords}
        />
      </Part>
    );
  },
});

const Tuner = defineComponent({
  name: "Tuner",
  description:
    'A microphone tuner. pitch = Query("mic.pitch", {instrument}, {}, 0.1). Has its own start-listening button.',
  props: z.object({ pitch: z.any().optional(), instrument }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="tuner">
      <TunerView pitch={props.pitch as any} instrument={props.instrument} />
    </Part>
  ),
});

const ChordCheck = defineComponent({
  name: "ChordCheck",
  description:
    'Play the chord into the mic: its chart lights green with a chime when every note rings. check = Query("mic.chord", {target: "G"}, {}, 0.25) with the same chord. target = clean-hit goal.',
  props: z.object({
    chord: z.string(),
    check: z.any().optional(),
    instrument,
    target: z.number().optional(),
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="chordcheck" wide>
      <ChordCheckView
        chord={props.chord}
        check={props.check as any}
        instrument={props.instrument}
        target={props.target}
      />
    </Part>
  ),
});

const Counter = defineComponent({
  name: "Counter",
  description:
    "A tap counter (chord switches, clean reps). count: bind a $number. target: optional goal.",
  props: z.object({
    label: z.string(),
    count: reactive(z.number()),
    target: z.number().optional(),
    step: z.number().optional(),
  }),
  component: ({ props, statementId }) => {
    const f = useStateField("count", props.count);
    return (
      <Part id={statementId} kind="counter">
        <CounterView
          label={props.label}
          count={Number(f.value ?? 0)}
          setCount={(v) => f.setValue(v as any)}
          target={props.target}
          step={props.step}
        />
      </Part>
    );
  },
});

const Timer = defineComponent({
  name: "Timer",
  description:
    "A countdown (e.g. a 60-second drill) that chimes at zero. withPlayback: true starts and stops the screen's music with it.",
  props: z.object({
    seconds: z.number(),
    label: z.string().optional(),
    withPlayback: z.boolean().optional(),
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="timer">
      <TimerView
        seconds={props.seconds}
        label={props.label}
        withPlayback={props.withPlayback}
      />
    </Part>
  ),
});

const ChangeChallenge = defineComponent({
  name: "ChangeChallenge",
  description:
    'One-minute changes: switch between 2-4 chords as many times as you can; the mic counts each clean change and keeps a best score. chords: e.g. ["C", "G"], neighbours must differ. seconds: 60 (15-300). The answer to "I keep fumbling the switch from X to Y".',
  props: z.object({
    chords: z.array(z.string()),
    seconds: z.number().optional(),
    instrument,
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="drill" wide>
      <ChangeChallengeView
        chords={props.chords}
        seconds={props.seconds}
        instrument={props.instrument}
      />
    </Part>
  ),
});

const SpeedTrainer = defineComponent({
  name: "SpeedTrainer",
  description:
    "Builds speed: the tempo climbs by step after a clean loop of the ProgressionTimeline (graded through Play along) and eases off after a rough one; without the mic it climbs every loop. bpm: bind the same $bpm as the TempoSlider and start it at from. from < to, both 30-240; step 2-10.",
  props: z.object({
    bpm: reactive(z.number()),
    from: z.number(),
    to: z.number(),
    step: z.number().optional(),
  }),
  component: ({ props, statementId }) => {
    const f = useStateField("bpm", props.bpm);
    return (
      <Part id={statementId} kind="drill" wide>
        <SpeedTrainerView
          bpm={Number(f.value ?? props.from)}
          setBpm={(v) => f.setValue(v as any)}
          from={props.from}
          to={props.to}
          step={props.step}
        />
      </Part>
    );
  },
});

const FretQuiz = defineComponent({
  name: "FretQuiz",
  description:
    'Learn the notes on the neck: "find C on the A string", answered by playing it; the mic checks the exact pitch. Ten notes a round with a best time. strings: which strings, counted 6 (low E) to 1 (high e), e.g. [6, 5]. maxFret: 5-12. naturals: true for natural notes only (beginners).',
  props: z.object({
    strings: z.array(z.number()).optional(),
    maxFret: z.number().optional(),
    naturals: z.boolean().optional(),
    instrument: z.enum(["guitar", "ukulele"]).optional(),
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="drill" wide>
      <FretQuizView
        strings={props.strings}
        maxFret={props.maxFret}
        naturals={props.naturals}
        instrument={props.instrument}
      />
    </Part>
  ),
});

const Band = defineComponent({
  name: "Band",
  description:
    'A drum and bass band that plays under the ProgressionTimeline or Tab, following its chords and tempo, and keeps playing under Play along. style: "rock", "shuffle" (blues, walks a boogie bass line), "ballad", "waltz" (3/4) or "folk". The player can mute drums or bass.',
  props: z.object({
    style: z.enum(["rock", "shuffle", "ballad", "waltz", "folk"]).optional(),
    drums: z.boolean().optional(),
    bass: z.boolean().optional(),
  }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="drill" wide>
      <BandView style={props.style} drums={props.drums} bass={props.bass} />
    </Part>
  ),
});

const TimingMeter = defineComponent({
  name: "TimingMeter",
  description:
    "Rhythm feedback: the player strums muted strings with the click; each hit shows early, on time or late in milliseconds, with a streak and a rushing/dragging average. It plays the screen's progression (or a click). subdivision: 1 = every beat, 2 = every eighth.",
  props: z.object({ subdivision: z.number().optional() }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="drill" wide>
      <TimingMeterView subdivision={props.subdivision} />
    </Part>
  ),
});

const PracticeLog = defineComponent({
  name: "PracticeLog",
  description:
    'Streak, minutes and a 7-day chart. log = Query("practice.log", {}, {}).',
  props: z.object({ log: z.any().optional() }),
  component: ({ props, statementId }) => (
    <Part id={statementId} kind="log">
      <PracticeLogView log={props.log as any} />
    </Part>
  ),
});

export const library = createLibrary({
  root: "Screen",
  components: [
    Screen,
    Stack,
    Card,
    Text,
    Tag,
    Button,
    NextSteps,
    ChordDiagram,
    Fretboard,
    Keyboard,
    ProgressionTimeline,
    Tab,
    StrumGrid,
    PickPattern,
    Metronome,
    TempoSlider,
    LoopRange,
    Band,
    Tuner,
    ChordCheck,
    ChangeChallenge,
    SpeedTrainer,
    FretQuiz,
    TimingMeter,
    Counter,
    Timer,
    PracticeLog,
  ],
  componentGroups: [
    {
      name: "Layout",
      components: [
        "Screen",
        "Stack",
        "Card",
        "Text",
        "Tag",
        "Button",
        "NextSteps",
      ],
    },
    {
      name: "Charts and instruments",
      components: ["ChordDiagram", "Fretboard", "Keyboard"],
    },
    {
      name: "Playing",
      components: [
        "ProgressionTimeline",
        "Tab",
        "StrumGrid",
        "PickPattern",
        "Metronome",
        "TempoSlider",
        "LoopRange",
        "Band",
      ],
    },
    {
      name: "Listening and practice",
      components: [
        "Tuner",
        "ChordCheck",
        "ChangeChallenge",
        "SpeedTrainer",
        "FretQuiz",
        "TimingMeter",
        "Counter",
        "Timer",
        "PracticeLog",
      ],
    },
  ],
});
