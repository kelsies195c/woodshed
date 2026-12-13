// Records real model answers with their token timing into replays/*.json.
// Run with the model env set: ./local.sh npx tsx scripts/record-replays.ts [id...]
import { writeFileSync } from "node:fs";
import { applyEdit, guard } from "../lib/guard";
import { generate, type Event } from "../lib/server/generate";
import schema from "../prompt/schema.json";

const SET: { id: string; chip: string; question: string; followups?: string[] }[] = [
  { id: "blues", chip: "12-bar blues in A", question: "Teach me a 12-bar blues in A", },
  { id: "switch-c-g", chip: "Fumbling C to G", question: "I keep fumbling the switch from C to G", },
  { id: "pentatonic", chip: "A minor pentatonic", question: "Show me the A minor pentatonic for solos" },
  { id: "easier-f", chip: "Easier F", question: "Easier way to play F?" },
  { id: "sad-d", chip: "Sad and pretty in D", question: "Something sad and pretty in D, fingerpicked" },
  { id: "rising-sun", chip: "House of the Rising Sun", question: "House of the Rising Sun" },
  { id: "riff", chip: "Gallop riff", question: "Write me an original 4-bar palm-muted gallop riff on the low E string for downpicking practice" },
  { id: "play-along", chip: "Grade my changes", question: "Grade me while I play G, C and D, one bar each" },
  { id: "speed-blues", chip: "Speed up my blues", question: "Help me get my 12-bar blues in A from 70 up to 100 bpm, with a band" },
  { id: "fret-notes", chip: "Notes on the neck", question: "I don't know the notes on the low E and A strings" },
  { id: "timing", chip: "Strumming rushes", question: "My strumming keeps rushing, help me keep time" },
];

function nextSteps(program: string): string[] {
  const m = program.match(/NextSteps\((\[[^\]]*\])\)/);
  try {
    return m ? (JSON.parse(m[1]) as string[]) : [];
  } catch {
    return [];
  }
}

async function capture(question: string, current?: string) {
  let chunks: { t: number; d: string }[] = [];
  let t0 = Date.now();
  let end: Extract<Event, { t: "end" }> | null = null;
  let replaced = "";
  for await (const ev of generate({ question, current })) {
    if (ev.t === "call") {
      // Keep only the answer that passed: a repair round starts a fresh recording.
      chunks = [];
      t0 = Date.now();
    } else if (ev.t === "d") chunks.push({ t: Date.now() - t0, d: ev.d });
    else if (ev.t === "replace") replaced = ev.text;
    else if (ev.t === "end") end = ev;
    else if (ev.t === "reset") console.log("  repair:", ev.reason.slice(0, 200));
  }
  if (!end || end.fallback || (replaced && current)) throw new Error(`no valid answer for "${question}": ${JSON.stringify(end?.issues)}`);
  return { chunks, repaired: end.repaired, ms: end.ms, final: replaced || undefined };
}

async function main() {
const only = process.argv.slice(2);
for (const r of SET) {
  if (only.length && !only.includes(r.id)) continue;
  console.log(r.id);
  let main;
  for (let attempt = 1; ; attempt++) {
    try {
      main = await capture(r.question);
      if (!nextSteps(main.final ?? main.chunks.map((c) => c.d).join("")).length) throw new Error("no NextSteps");
      break;
    } catch (e) {
      console.log(`  attempt ${attempt} failed: ${(e as Error).message.slice(0, 160)}`);
      if (attempt >= 3) throw e;
    }
  }
  const text = main.final ?? main.chunks.map((c) => c.d).join("");
  const followups = [];
  // Every tap on the screen's NextSteps gets a recorded answer, each an edit of the first screen.
  for (const q of [...nextSteps(text).slice(0, 3), ...(r.followups ?? [])].filter((q, i, a) => a.indexOf(q) === i)) {
    let f;
    try {
      f = await capture(q, text);
    } catch (e) {
      console.log("  followup failed", q, (e as Error).message.slice(0, 120));
      continue;
    }
    const patch = f.chunks.map((c) => c.d).join("");
    const program = applyEdit(text, patch);
    console.log("  followup", q, guard(program, schema).ok);
    followups.push({ question: q, chunks: f.chunks, repaired: f.repaired });
  }
  writeFileSync(
    `replays/${r.id}.json`,
    JSON.stringify({ id: r.id, chip: r.chip, question: r.question, model: process.env.OPENUI_LLM_MODEL, recordedAt: new Date().toISOString().slice(0, 10), repaired: main.repaired, chunks: main.chunks, ...(main.final ? { final: main.final } : {}), followups }, null, 1) + "\n",
  );
  console.log(`  ${main.chunks.length} chunks, ${main.ms} ms, ${text.length} chars${main.repaired ? " (repaired)" : ""}`);
}
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
