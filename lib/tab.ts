// Tablature: a compact text the model writes, parsed and checked here, turned into a step sequence the
// engine plays (one step = a 16th note). Strings count like a tab: 1 is the highest string.
//
//   bars separated by "|", events by spaces
//   event  = notes "/" duration      e.g.  6:0/8   6:0+5:2+4:2/4   -/8 (rest)   6:0pm/16   2:5~/2
//   notes  = string ":" fret, joined with "+"; fret 0-24 or x (dead note); pm = palm mute, ~ = let ring
//   duration = 1 2 4 8 16 (whole .. sixteenth), "." makes it dotted; no duration means an eighth
import { TUNINGS } from "./theory";

export type TabInstrument = "guitar" | "ukulele";

export interface TabNote {
  string: number; // 1 = highest
  fret: number; // -1 = dead note (x)
  pm: boolean;
  ring: boolean;
}
export interface TabEvent {
  at: number; // 16th slot inside the bar
  len: number; // in 16ths
  notes: TabNote[]; // empty = rest
}
export interface TabBar {
  events: TabEvent[];
}
export interface ParsedTab {
  bars: TabBar[];
  errors: string[];
  /** Bars that were short, didn't divide the bar, and got a rest at the end (accepted). */
  padded: number[];
}

export const MAX_BARS = 64;
const DUR: Record<string, number> = { "1": 16, "2": 8, "4": 4, "8": 2, "16": 1 };

export function parseTab(text: string, instrument: TabInstrument = "guitar", beatsPerBar = 4): ParsedTab {
  const strings = TUNINGS[instrument].length;
  const barLen = beatsPerBar * 4;
  const errors: string[] = [];
  const padded: number[] = [];
  const raw = String(text ?? "")
    .split("|")
    .map((b) => b.trim())
    .filter(Boolean);
  if (!raw.length) errors.push("The tab is empty.");
  if (raw.length > MAX_BARS) errors.push(`The tab has ${raw.length} bars; keep it to ${MAX_BARS}.`);
  const bars: TabBar[] = raw.slice(0, MAX_BARS).map((b, bi) => {
    const events: TabEvent[] = [];
    let at = 0;
    for (const tok of b.split(/\s+/)) {
      const m = /^(.+?)(?:\/(1|2|4|8|16)(\.)?)?$/.exec(tok);
      if (!m) {
        errors.push(`Bar ${bi + 1}: "${tok}" is not a tab event.`);
        continue;
      }
      let len = DUR[m[2] ?? "8"];
      if (m[3]) {
        if (len % 2) errors.push(`Bar ${bi + 1}: a dotted sixteenth doesn't fit the grid.`);
        len = Math.round(len * 1.5);
      }
      const notes: TabNote[] = [];
      if (m[1] !== "-") {
        for (const part of m[1].split("+")) {
          const n = /^(\d):(x|\d{1,2})(pm)?(~)?$/.exec(part);
          if (!n) {
            errors.push(`Bar ${bi + 1}: "${part}" should look like 6:3 (string:fret).`);
            continue;
          }
          const s = Number(n[1]);
          const fret = n[2] === "x" ? -1 : Number(n[2]);
          if (s < 1 || s > strings) errors.push(`Bar ${bi + 1}: string ${s} doesn't exist on a ${instrument} (1-${strings}).`);
          else if (fret > 24) errors.push(`Bar ${bi + 1}: fret ${fret} is past the 24th.`);
          else if (notes.some((x) => x.string === s)) errors.push(`Bar ${bi + 1}: string ${s} is played twice at once.`);
          else notes.push({ string: s, fret, pm: !!n[3], ring: !!n[4] });
        }
      }
      events.push({ at, len, notes });
      at += len;
    }
    if (at > barLen) errors.push(`Bar ${bi + 1} holds ${at / 4} beats; a bar has ${beatsPerBar}.`);
    else if (at > 0 && at < barLen && barLen % at === 0) {
      // a short figure that fits evenly repeats to fill the bar, like a repeat sign: one gallop beat → four
      const figure = events.slice();
      for (let off = at; off < barLen; off += at) for (const e of figure) events.push({ ...e, at: e.at + off });
    } else if (at < barLen) {
      events.push({ at, len: barLen - at, notes: [] });
      padded.push(bi);
    }
    return { events };
  });
  return { bars, errors, padded };
}

/** MIDI note of a tab note. */
export const tabMidi = (instrument: TabInstrument, string: number, fret: number) => {
  const tuning = TUNINGS[instrument]; // low string first
  return tuning[tuning.length - string] + Math.max(0, fret);
};

/**
 * One token per 16th step across the whole tab, for the scheduler: "" (nothing starts) or
 * "string:midi,string:midi;len;flags" where flags has p (palm mute), r (let ring), x (dead).
 */
export function tabTokens(tab: ParsedTab, instrument: TabInstrument = "guitar", beatsPerBar = 4): string[] {
  const barLen = beatsPerBar * 4;
  const out: string[] = new Array(tab.bars.length * barLen).fill("");
  tab.bars.forEach((bar, bi) => {
    for (const e of bar.events) {
      if (!e.notes.length) continue;
      const notes = e.notes.map((n) => `${n.string}:${tabMidi(instrument, n.string, n.fret)}`).join(",");
      const flags = (e.notes.some((n) => n.pm) ? "p" : "") + (e.notes.some((n) => n.ring) ? "r" : "") + (e.notes.some((n) => n.fret < 0) ? "x" : "");
      out[bi * barLen + e.at] = `${notes};${e.len};${flags}`;
    }
  });
  return out;
}

export function parseToken(tok: string): { notes: { string: number; midi: number }[]; len: number; pm: boolean; ring: boolean; dead: boolean } | null {
  if (!tok) return null;
  const [n, len, flags = ""] = tok.split(";");
  return {
    notes: n.split(",").map((x) => {
      const [s, m] = x.split(":").map(Number);
      return { string: s, midi: m };
    }),
    len: Number(len) || 1,
    pm: flags.includes("p"),
    ring: flags.includes("r"),
    dead: flags.includes("x"),
  };
}
