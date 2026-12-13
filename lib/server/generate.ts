// Server-side generation: stream the model, guard the result, one repair round, then a
// safe fallback. Emits NDJSON events so the client can render while tokens arrive.
import prompt from "@/prompt/system-prompt.json";
import schema from "@/prompt/schema.json";
import { adoptOrphans, applyEdit, fallbackProgram, guard, type GuardIssue } from "../guard";

export type Event =
  | { t: "call"; n: number; purpose: "answer" | "repair" }
  | { t: "d"; d: string }
  | { t: "reset"; reason: string }
  | { t: "replace"; text: string; fallback: boolean }
  | { t: "end"; calls: number; ms: number; issues: GuardIssue[]; repaired: boolean; fallback: boolean }
  | { t: "error"; message: string };

export interface GenRequest {
  question: string;
  current?: string; // present for follow-up edits
}

type Msg = { role: "system" | "user" | "assistant"; content: string };

export function userMessage(req: GenRequest): string {
  if (req.current)
    return `Current screen program:\n\`\`\`openui\n${req.current}\n\`\`\`\nFollow-up from the student: ${req.question}\nAnswer with ONLY the statements that change or are new (same names). Keep everything else as it is.`;
  return req.question;
}

/** Remove reasoning blocks some models emit before the program. */
export function clean(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^<think>[\s\S]*$/, "");
}

export async function* streamChat(messages: Msg[], env = process.env, fetchImpl: typeof fetch = fetch): AsyncGenerator<string> {
  const base = (env.OPENUI_LLM_API_BASE ?? "").replace(/\/+$/, "");
  const res = await fetchImpl(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.OPENUI_LLM_API_KEY}` },
    body: JSON.stringify({ model: env.OPENUI_LLM_MODEL, messages, stream: true, temperature: 0.4, max_tokens: 2400 }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok || !res.body) throw new Error(`model endpoint returned ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const d = JSON.parse(data).choices?.[0]?.delta?.content;
        if (d) yield d as string;
      } catch {
        /* keep-alive or partial line */
      }
    }
  }
}

export async function* generate(req: GenRequest, chat: (m: Msg[]) => AsyncGenerator<string> = (m) => streamChat(m)): AsyncGenerator<Event> {
  const t0 = Date.now();
  const messages: Msg[] = [
    { role: "system", content: prompt.system },
    { role: "user", content: userMessage(req) },
  ];
  let calls = 0;
  const run = async function* (msgs: Msg[], purpose: "answer" | "repair") {
    calls++;
    yield { t: "call", n: calls, purpose } as Event;
    let text = "";
    for await (const d of chat(msgs)) {
      text += d;
      yield { t: "d", d } as Event;
    }
    return clean(text);
  };
  const check = (text: string) => guard(req.current ? applyEdit(req.current, text) : text, schema);

  let text = "";
  try {
    const g = run(messages, "answer");
    let r = await g.next();
    while (!r.done) {
      yield r.value;
      r = await g.next();
    }
    text = r.value;
  } catch (e) {
    yield { t: "error", message: (e as Error).message };
    yield { t: "replace", text: fallbackProgram(req.question), fallback: true };
    yield { t: "end", calls, ms: Date.now() - t0, issues: [], repaired: false, fallback: true };
    return;
  }

  let result = check(text);
  if (result.ok) {
    yield { t: "end", calls, ms: Date.now() - t0, issues: [], repaired: false, fallback: false };
    return;
  }
  // Orphans only: fix in code, no second model call.
  const adopted = req.current ? null : adoptOrphans(text, result.issues);
  if (adopted && check(adopted).ok) {
    yield { t: "replace", text: adopted, fallback: false };
    yield { t: "end", calls, ms: Date.now() - t0, issues: [], repaired: true, fallback: false };
    return;
  }

  // One repair round with the guard's findings.
  yield { t: "reset", reason: result.issues.map((i) => i.message).join(" ") };
  const repairMsgs: Msg[] = [
    ...messages,
    { role: "assistant", content: text },
    {
      role: "user",
      content: `The screen failed these checks:\n${result.issues.map((i) => `- ${i.statementId ? i.statementId + ": " : ""}${i.message}`).join("\n")}\nAnswer again with the ${req.current ? "corrected changed statements" : "complete corrected program"}. Only OpenUI Lang.`,
    },
  ];
  let fixed = "";
  try {
    const g = run(repairMsgs, "repair");
    let r = await g.next();
    while (!r.done) {
      yield r.value;
      r = await g.next();
    }
    fixed = r.value;
  } catch (e) {
    yield { t: "error", message: (e as Error).message };
  }
  result = fixed ? check(fixed) : result;
  if (fixed && !result.ok && !req.current) {
    const a = adoptOrphans(fixed, result.issues);
    if (a && check(a).ok) {
      yield { t: "replace", text: a, fallback: false };
      result = check(a);
    }
  }
  if (fixed && result.ok) {
    yield { t: "end", calls, ms: Date.now() - t0, issues: [], repaired: true, fallback: false };
    return;
  }
  yield { t: "replace", text: req.current ?? fallbackProgram(req.question), fallback: true };
  yield { t: "end", calls, ms: Date.now() - t0, issues: result.issues, repaired: false, fallback: true };
}

// ---------------------------------------------------------------------------
// Rate limits: per IP and global, sliding windows in memory (one instance).

const hits = new Map<string, number[]>();
let globalHits: number[] = [];
export const LIMITS = {
  perIpMinute: Number(process.env.WOODSHED_PER_IP_PER_MINUTE ?? 8),
  perIpHour: Number(process.env.WOODSHED_PER_IP_PER_HOUR ?? 60),
  globalHour: Number(process.env.WOODSHED_GLOBAL_PER_HOUR ?? 600),
};

export function rateLimit(ip: string, now = Date.now()): { ok: true } | { ok: false; retryAfter: number; scope: string } {
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  globalHits = globalHits.filter((t) => now - t < 3600_000);
  const lastMinute = list.filter((t) => now - t < 60_000);
  if (lastMinute.length >= LIMITS.perIpMinute) return { ok: false, retryAfter: Math.ceil((60_000 - (now - lastMinute[0])) / 1000), scope: "ip-minute" };
  if (list.length >= LIMITS.perIpHour) return { ok: false, retryAfter: Math.ceil((3600_000 - (now - list[0])) / 1000), scope: "ip-hour" };
  if (globalHits.length >= LIMITS.globalHour) return { ok: false, retryAfter: Math.ceil((3600_000 - (now - globalHits[0])) / 1000), scope: "global" };
  list.push(now);
  globalHits.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) for (const k of [...hits.keys()].slice(0, 1000)) hits.delete(k);
  return { ok: true };
}
