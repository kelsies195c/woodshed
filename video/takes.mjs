// The takes of the Woodshed film. Usage: node takes.mjs <blues|switch|check|phone|sync>
//   blues   typed "Teach me a 12-bar blues in A" (live model), play, drag the tempo, open the Program -> 1 model request
//   switch  preset "I keep fumbling the switch from C to G" (recorded answer), play the drill, follow-up
//           "switch to ukulele" (recorded), pin, start over, reopen the pin, log the session         -> 0 model requests
//   check   typed "Check my G chord" (live model), the fake mic plays a sampled G chord               -> 1 model request
//   phone   390 px: preset "Show me the A minor pentatonic", play the box                           -> 0 model requests
//   sync    preset blues, metronome only, for the audio/picture sync check (not in the film)      -> 0 model requests
import path from "node:path";
import { BASE, setup } from "./rec.mjs";

const take = process.argv[2];
const HERE = path.dirname(new URL(import.meta.url).pathname);
const opts =
  take === "phone"
    ? { w: 390, h: 844, dpr: 2 }
    : take === "check"
      ? { w: 1280, h: 900, dpr: 2, mic: path.join(HERE, "audio", "mic-G.wav") }
      : { w: 1280, h: 900, dpr: 2 };
const t = await setup(take, opts);
const { page, cur, mark, start, stop, scroll, done, rects } = t;
const pause = (ms) => page.waitForTimeout(ms);
const PARTS = ".screen-body > .part";

await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForFunction(() => !!window.__wsOffline);
await pause(800);

async function ask(q) {
  const box = page.locator("#ask");
  await rects("askbox", "form.ask");
  await cur.click(box, "ask");
  await pause(300);
  await cur.hide();
  mark("typing");
  await box.pressSequentially(q, { delay: 55 });
  await pause(400);
  mark("ask");
  await box.press("Enter");
  await page.waitForSelector(PARTS, { timeout: 120_000 });
  mark("first-part");
  await done();
  mark("written");
  await pause(400);
  await rects("parts", PARTS);
}

if (take === "blues") {
  await start();
  await pause(600);
  await ask("Teach me a 12-bar blues in A");
  const got = await page.evaluate(() => ({ play: !!document.querySelector(".playbig"), tempo: !!document.querySelector(".part-tempo input[type=range]"), notice: document.querySelector(".notice")?.textContent ?? "", title: document.querySelector(".screen-title")?.textContent }));
  if (!got.play || !got.tempo || got.notice) throw new Error("live answer not usable, run the take again: " + JSON.stringify(got));
  await rects("timeline", ".part-timeline");
  await pause(900);
  await cur.click(page.locator(".playbig").first(), "play");
  mark("play");
  await cur.hide();
  await pause(9000);
  // Drag the tempo slider to the top of its range.
  const slider = page.locator(".part-tempo input[type=range]").first();
  await slider.scrollIntoViewIfNeeded();
  await pause(500);
  await rects("tempo", ".part-tempo");
  await rects("stage", ".stage");
  const bb = await slider.boundingBox();
  const range = await slider.evaluate((el) => ({ min: +el.min, max: +el.max, v: +el.value }));
  const x0 = bb.x + ((range.v - range.min) / (range.max - range.min)) * bb.width;
  const x1 = bb.x + bb.width - 2;
  const y = bb.y + bb.height / 2;
  await page.evaluate(([x, y]) => window.__curMove(x, y, 500), [x0, y]);
  await page.evaluate(() => window.__curHide(false));
  await pause(700);
  await page.mouse.move(x0, y);
  await page.mouse.down();
  mark("tempo-start", { bpm: range.v });
  const steps = 60;
  for (let i = 1; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps;
    await page.mouse.move(x, y);
    await page.evaluate(([x, y]) => window.__curMove(x, y, 30), [x, y]);
    await pause(40);
  }
  await page.mouse.up();
  mark("tempo-end", { bpm: await slider.evaluate((el) => +el.value) });
  await page.mouse.move(1277, 450);
  await cur.hide();
  await pause(7000);
  await cur.click(page.getByRole("button", { name: "Program" }), "program");
  await page.waitForSelector(".program-code");
  mark("program");
  await cur.hide();
  await rects("program", ".program");
  await pause(5000);
  await page.keyboard.press("Space");
  mark("stopped");
  await pause(600);
} else if (take === "switch") {
  await start();
  await pause(700);
  await cur.click(page.getByRole("button", { name: /^I keep fumbling the switch/ }), "preset");
  mark("ask");
  await cur.hide();
  await page.waitForSelector(PARTS);
  mark("first-part");
  await done();
  mark("written");
  await rects("parts", PARTS);
  await pause(1500);
  await cur.click(page.locator(".playbig").first(), "play");
  mark("play");
  await cur.hide();
  await pause(8500);
  await page.keyboard.press("Space");
  mark("stopped");
  await pause(700);
  await cur.click(page.locator(".followups .chip", { hasText: "switch to ukulele" }), "followup");
  mark("followup");
  await cur.hide();
  await done();
  mark("edited");
  await pause(1600);
  await rects("changed", ".part.changed");
  await pause(1000);
  await cur.click(page.locator(".playbig").first(), "play-uke");
  mark("play-uke");
  await cur.hide();
  await pause(6000);
  await page.keyboard.press("Space");
  mark("stopped-uke");
  await pause(500);
  await cur.click(page.getByRole("button", { name: /^Pin/ }), "pin");
  mark("pin");
  await pause(1600);
  await cur.click(page.locator(".brand"), "home");
  mark("home");
  await pause(1500);
  await rects("pins", ".pins li");
  await cur.click(page.locator(".pin-open").first(), "reopen");
  mark("reopen");
  await pause(1800);
  await cur.click(page.getByRole("button", { name: "Log this session" }), "log");
  mark("logged");
  await cur.hide();
  await rects("rail", ".rail");
  await pause(3000);
} else if (take === "check") {
  await start();
  await pause(600);
  await ask("Check my G chord");
  const ok = await page.evaluate(() => [...document.querySelectorAll(".chordcheck .diagram")].some((d) => d.getAttribute("data-chord") === "G"));
  if (!ok) throw new Error("live answer has no G chord check: run the take again");
  const cc = page.locator(".part-chordcheck").first();
  await cc.scrollIntoViewIfNeeded();
  await pause(800);
  await rects("check", ".part-chordcheck");
  await cur.click(cc.getByRole("button", { name: "Start listening" }), "mic");
  mark("mic");
  await cur.hide();
  await page.waitForSelector(".chordcheck.is-lit", { timeout: 20_000 });
  mark("lit");
  await rects("check2", ".part-chordcheck");
  await pause(5000);
} else if (take === "phone") {
  await start();
  await pause(700);
  await scroll(360, 900);
  await pause(300);
  await cur.click(page.getByRole("button", { name: /^Show me the A minor pentatonic/ }), "preset");
  mark("ask");
  await cur.hide();
  await page.waitForSelector(PARTS);
  await done();
  mark("written");
  await pause(1200);
  const fb = page.locator(".fretboard").first();
  const dy = await fb.evaluate((el) => Math.round(el.getBoundingClientRect().top - 120));
  await scroll(dy, 1400);
  await pause(500);
  await cur.click(page.getByRole("button", { name: /^Play box/ }), "play-box");
  mark("play");
  await cur.hide();
  await pause(9000);
  mark("end");
} else if (take === "sync") {
  await start();
  await cur.click(page.getByRole("button", { name: /^Teach me a 12-bar blues/ }), "preset");
  await done();
  await pause(500);
  await cur.click(page.getByRole("button", { name: "Click only" }), "click-only");
  mark("clicks");
  await pause(17000);
  await page.keyboard.press("Space");
  await pause(500);
} else throw new Error("take: blues | switch | check | phone | sync");

await stop();
