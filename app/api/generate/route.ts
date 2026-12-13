import { generate, rateLimit } from "@/lib/server/generate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!process.env.OPENUI_LLM_API_BASE || !process.env.OPENUI_LLM_API_KEY || !process.env.OPENUI_LLM_MODEL)
    return Response.json({ error: "no-model", message: "No model is configured here. The recorded screens still play." }, { status: 503 });
  let body: { question?: unknown; current?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "bad-request" }, { status: 400 });
  }
  const question = String(body.question ?? "").trim().slice(0, 500);
  const current = typeof body.current === "string" && body.current.length < 20000 ? body.current : undefined;
  if (!question) return Response.json({ error: "empty" }, { status: 400 });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  const rl = rateLimit(ip);
  if (!rl.ok)
    return Response.json(
      { error: "rate-limited", message: rl.scope === "global" ? "Woodshed is busy right now. The recorded screens still play." : `Easy on the strings. Try again in ${rl.retryAfter} s.` },
      { status: 429, headers: { "retry-after": String(rl.retryAfter) } },
    );

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const ev of generate({ question, current })) controller.enqueue(enc.encode(JSON.stringify(ev) + "\n"));
      } catch (e) {
        controller.enqueue(enc.encode(JSON.stringify({ t: "error", message: (e as Error).message }) + "\n"));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
