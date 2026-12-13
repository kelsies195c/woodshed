// The film's soundtrack is the app's own audio, rendered offline (nothing ever plays aloud).
//   node audio.mjs mic          -> audio/mic-G.wav: a sampled G chord strummed every 2 s, fed to the fake mic
//   node audio.mjs <take>...    -> takes/<take>/app.wav + app.json: the take's audio-engine event log replayed
//                                  through an OfflineAudioContext, and where it starts on the take's clock
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { BASE } from "./rec.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const HERE = path.dirname(new URL(import.meta.url).pathname);

const browser = await chromium.launch({ headless: true, args: ["--mute-audio"] });
const page = await browser.newPage();
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForFunction(() => !!window.__wsOffline);

async function render(log, seconds, sampleRate, channels) {
  const b64 = await page.evaluate(
    async ({ log, seconds, sampleRate, channels }) => {
      const buf = await window.__wsOffline.renderOffline(log, seconds, sampleRate, location.origin);
      const bytes = new Uint8Array(window.__wsOffline.encodeWav(buf, channels));
      let s = "";
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    },
    { log, seconds, sampleRate, channels },
  );
  return Buffer.from(b64, "base64");
}

for (const name of process.argv.slice(2)) {
  if (name === "mic") {
    fs.mkdirSync(path.join(HERE, "audio"), { recursive: true });
    const log = [{ t: 0, wall: 0, cmd: "volume", args: [0.8] }, ...[0, 2, 4, 6].map((t) => ({ t, wall: t * 1000, cmd: "strumNow", args: ["G", "guitar"] }))];
    fs.writeFileSync(path.join(HERE, "audio", "mic-G.wav"), await render(log, 8, 48000, 1));
    console.log("audio/mic-G.wav");
    continue;
  }
  const dir = path.join(HERE, "takes", name);
  const a = JSON.parse(fs.readFileSync(path.join(dir, "audio.json"), "utf8"));
  if (!a.log.length) {
    console.log(`${name}: no audio events`);
    continue;
  }
  const first = a.log[0];
  // Render to the end of the take (the app may still be playing when the recording stops).
  const stopEpoch = fs.readFileSync(path.join(dir, "events.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((e) => e.type === "stop")?.t ?? 0;
  const untilStop = stopEpoch - (a.timeOrigin + first.wall) / 1000;
  const seconds = Math.max(a.log[a.log.length - 1].t - first.t + 4, untilStop + 1);
  fs.writeFileSync(path.join(dir, "app.wav"), await render(a.log, seconds, 48000, 2));
  // The engine's sample at audio time T is heard (and drawn, the UI subtracts the output latency) at
  // wall time wall0 + (T - t0) + outputLatency.
  const startEpoch = (a.timeOrigin + first.wall) / 1000 + (a.outputLatency || 0);
  fs.writeFileSync(path.join(dir, "app.json"), JSON.stringify({ startEpoch, seconds, events: a.log.length, outputLatency: a.outputLatency, baseLatency: a.baseLatency }));
  console.log(`${name}: ${a.log.length} events, ${seconds.toFixed(1)} s, output latency ${a.outputLatency}`);
}
await browser.close();
