// "My practice": pinned screens (the OpenUI Lang program plus its state) and the
// practice log. Stored in localStorage; pure functions take the storage as input.

export interface Pin {
  id: string;
  title: string;
  program: string;
  state: Record<string, unknown>;
  createdAt: number;
  openedAt: number;
}

export interface Session {
  at: number; // epoch ms
  minutes: number;
  bpm: number;
  title: string;
}

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

const PINS = "woodshed.pins.v1";
const LOG = "woodshed.log.v1";

const read = <T>(kv: KV, k: string, d: T): T => {
  try {
    return JSON.parse(kv.getItem(k) ?? "") as T;
  } catch {
    return d;
  }
};

const listeners = new Set<() => void>();
let version = 0;
const bump = () => {
  version++;
  listeners.forEach((f) => f());
};
export const practiceVersion = () => version;
export function subscribePractice(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

export function listPins(kv: KV): Pin[] {
  return read<Pin[]>(kv, PINS, []).sort((a, b) => b.openedAt - a.openedAt);
}

export function savePin(kv: KV, p: { title: string; program: string; state?: Record<string, unknown> }, now = Date.now()): Pin {
  const pins = read<Pin[]>(kv, PINS, []);
  const existing = pins.find((x) => x.title === p.title);
  const pin: Pin = {
    id: existing?.id ?? `p${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    title: p.title.slice(0, 80) || "Practice",
    program: p.program,
    state: p.state ?? {},
    createdAt: existing?.createdAt ?? now,
    openedAt: now,
  };
  kv.setItem(PINS, JSON.stringify([pin, ...pins.filter((x) => x.id !== pin.id)].slice(0, 40)));
  bump();
  return pin;
}

export function updatePinState(kv: KV, id: string, state: Record<string, unknown>) {
  const pins = read<Pin[]>(kv, PINS, []);
  const p = pins.find((x) => x.id === id);
  if (!p) return;
  p.state = state;
  kv.setItem(PINS, JSON.stringify(pins));
}

export function touchPin(kv: KV, id: string, now = Date.now()) {
  const pins = read<Pin[]>(kv, PINS, []);
  const p = pins.find((x) => x.id === id);
  if (!p) return null;
  p.openedAt = now;
  kv.setItem(PINS, JSON.stringify(pins));
  bump();
  return p;
}

export function removePin(kv: KV, id: string) {
  kv.setItem(PINS, JSON.stringify(read<Pin[]>(kv, PINS, []).filter((x) => x.id !== id)));
  bump();
}

export function logSession(kv: KV, s: Partial<Session>, now = Date.now()): Session {
  const entry: Session = {
    at: s.at ?? now,
    minutes: Math.max(0, Math.round((Number(s.minutes) || 0) * 10) / 10),
    bpm: Math.max(0, Math.round(Number(s.bpm) || 0)),
    title: String(s.title ?? "Practice").slice(0, 80),
  };
  kv.setItem(LOG, JSON.stringify([...read<Session[]>(kv, LOG, []), entry].slice(-500)));
  bump();
  return entry;
}

const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export interface LogSummary {
  streakDays: number;
  minutesToday: number;
  minutesWeek: number;
  bestBpm: number;
  sessions: number;
  week: { day: string; label: string; minutes: number; today: boolean }[];
  recent: Session[];
}

export function summarize(kv: KV, now = Date.now()): LogSummary {
  const log = read<Session[]>(kv, LOG, []);
  const byDay = new Map<string, number>();
  for (const s of log) byDay.set(dayKey(s.at), (byDay.get(dayKey(s.at)) ?? 0) + s.minutes);
  const DAY = 86400000;
  // Streak: consecutive days with practice, ending today (or yesterday, if today is still open).
  let streak = 0;
  // A logged session counts for its day, however short.
  let start = byDay.has(dayKey(now)) ? 0 : 1;
  for (let i = start; ; i++) {
    if (byDay.has(dayKey(now - i * DAY))) streak++;
    else break;
  }
  const week = Array.from({ length: 7 }, (_, i) => {
    const t = now - (6 - i) * DAY;
    return {
      day: dayKey(t),
      label: new Date(t).toLocaleDateString("en-US", { weekday: "short" }).slice(0, 2),
      minutes: Math.round((byDay.get(dayKey(t)) ?? 0) * 10) / 10,
      today: i === 6,
    };
  });
  return {
    streakDays: streak,
    minutesToday: week[6].minutes,
    minutesWeek: Math.round(week.reduce((a, d) => a + d.minutes, 0) * 10) / 10,
    bestBpm: log.reduce((m, s) => Math.max(m, s.bpm), 0),
    sessions: log.length,
    week,
    recent: log.slice(-5).reverse(),
  };
}

/** A memory KV for tests and server rendering. */
export function memoryKV(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

export const browserKV = (): KV => (typeof localStorage !== "undefined" ? localStorage : memoryKV());

// ---------------------------------------------------------------- the last screen, for "pick up where you left off"

const LAST = "woodshed.last.v1";
export interface LastScreen {
  title: string;
  program: string;
  state: Record<string, unknown>;
  at: number;
}
export function saveLast(kv: KV, s: Omit<LastScreen, "at">, now = Date.now()) {
  kv.setItem(LAST, JSON.stringify({ ...s, title: s.title.slice(0, 80) || "Practice", at: now }));
}
export function readLast(kv: KV): LastScreen | null {
  const s = read<LastScreen | null>(kv, LAST, null);
  return s && typeof s.program === "string" && s.program ? s : null;
}

/** Best ChangeChallenge records ("woodshed.best.changes.C-G.60" = 23), best first. */
export function changeRecords(kv: KV & { length?: number; key?(i: number): string | null }): { chords: string[]; seconds: number; count: number }[] {
  const out = [];
  for (let i = 0; i < (kv.length ?? 0); i++) {
    const m = /^woodshed\.best\.changes\.(.+)\.(\d+)$/.exec(kv.key?.(i) ?? "");
    const count = m ? Number(kv.getItem(m[0])) : 0;
    if (m && count > 0) out.push({ chords: m[1].split("-"), seconds: Number(m[2]), count });
  }
  return out.sort((a, b) => b.count / b.seconds - a.count / a.seconds);
}
