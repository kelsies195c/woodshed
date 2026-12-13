// The takes of the Woodshed film (v2). Usage: node takes.mjs <blues|rush|switch|gallop|phone|sync>
//   blues   typed "Teach me a 12-bar blues in A" (live model), play (the chord lane flows), open the Band panel,
//           open the Program, stop, tap one of the answer's NextSteps (live edit), play again  -> 2 model requests
//   rush    preset "My strumming keeps rushing" (recorded), demo player on, "Check my timing"  -> 0 model requests
//   switch  preset "I keep fumbling the switch from C to G" (recorded), demo player on, one-minute changes -> 0
//   gallop  preset gallop riff (recorded): the tab plays; pin, start page, "Pick up where you left off" reopens it -> 0
//   phone   390 px: preset "Show me the A minor pentatonic", play the box                    -> 0 model requests
//   sync    preset "My strumming keeps rushing", the timing drill with Chromium's default fake mic: the guitar goes
//           quiet and only the click plays, for the audio/picture sync check (not in the film) -> 0 model requests
import { BASE, setup } from "./rec.mjs";

const take = process.argv[2];
const opts = take === "phone" ? { w: 390, h: 844, dpr: 2 } : take === "sync" ? { w: 1280, h: 900, dpr: 2, mic: true } : { w: 1280, h: 900, dpr: 2 };
const t = await setup(take, opts);
const { page, cur, mark, start, stop, scroll, done, rects } = t;
const pause = (ms) => page.waitForTimeout(ms);
const PARTS = ".screen-wrap .part";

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
  await page.waitForSelector(PARTS, { timeout: 120_000, state: "attached" });
  mark("first-part");
  await done();
  mark("written");
  await pause(400);
  await rects("parts", PARTS);
}

async function preset(re) {
  await cur.click(page.getByRole("button", { name: re }).first(), "preset");
  mark("ask");
  await cur.hide();
  await page.waitForSelector(PARTS, { state: "attached" });
  mark("first-part");
  await done();
  mark("written");
  await rects("parts", PARTS);
}

if (take === "blues") {
  await start();
  await pause(600);
  await ask("Teach me a 12-bar blues in A");
  const got = await page.evaluate(() => ({
    play: !!document.querySelector(".desk-stage .playbig"),
    lane: !!document.querySelector(".part-timeline"),
    band: [...document.querySelectorAll(".desk-pill")].some((b) => /Band/.test(b.textContent)),
    next: [...document.querySelectorAll(".nextstep")].map((b) => b.textContent.trim()),
    notice: document.querySelector(".notice:not(.demo-note)")?.textContent ?? "",
    title: document.querySelector(".screen-title")?.textContent,
    stageTitle: document.querySelector(".part-timeline")?.innerText.split("\n")[0] ?? "",
  }));
  console.log("answer", JSON.stringify(got));
  if (!got.play || !got.lane || !got.band || !got.next.length || /^play along$/i.test(got.stageTitle) || (got.notice && !/repair round/.test(got.notice))) throw new Error("live answer not usable, run the take again: " + JSON.stringify(got));
  await rects("stage", ".desk-stage");
  await pause(900);
  await cur.click(page.locator(".desk-stage .playbig").first(), "play");
  mark("play");
  await cur.hide();
  await pause(3800);
  await cur.click(page.locator(".desk-pill", { hasText: "Band" }).first(), "band");
  mark("band");
  await cur.hide();
  await rects("side", ".desk-side");
  await pause(5500);
  await cur.click(page.getByRole("button", { name: "Program", exact: true }), "program");
  await page.waitForSelector(".program-code");
  mark("program");
  await cur.hide();
  await rects("program", ".program");
  await pause(5000);
  await cur.click(page.getByRole("button", { name: "Close program" }), "program-close");
  await page.waitForSelector(".program", { state: "detached" });
  mark("program-closed");
  await cur.hide();
  await pause(1200);
  // stop first: a follow-up that changes the instrument while it plays leaves the old groove running
  await page.keyboard.press("Space");
  mark("stopped-pre");
  await pause(700);
  // a next step that changes something you can see on the stage; the tempo-only ones change the bar below
  const pick = [/ukulele/i, /piano/i, /turnaround|solo|bridge/i, /slower|faster/i, /./].map((re) => got.next.find((s) => re.test(s))).find(Boolean);
  await rects("next", ".nextstep");
  await cur.click(page.locator(".nextstep", { hasText: pick }).first(), "nextstep");
  mark("next", { label: pick });
  await cur.hide();
  await page.waitForFunction(() => document.querySelector(".screen-wrap.is-streaming") || document.querySelector(".ask-go .spinner"), null, { timeout: 10_000 }).catch(() => {});
  await done();
  mark("edited");
  await pause(500);
  const ch = await rects("changed", ".part.changed");
  const after = await page.evaluate(() => ({ notice: document.querySelector(".notice:not(.demo-note)")?.textContent ?? "", playing: !!window.__wsEngine?.state.playing }));
  console.log("edit", pick, JSON.stringify({ changed: ch.map((r) => r[4]), ...after }));
  if (!ch.length || after.notice) throw new Error("live edit not usable, run the take again");
  await pause(1800);
  await cur.click(page.locator(".desk-stage .playbig").first(), "play2");
  mark("play2");
  await cur.hide();
  await rects("stage2", ".desk-stage");
  await pause(6500);
  await page.keyboard.press("Space");
  mark("stopped");
  await pause(600);
} else if (take === "rush") {
  await start();
  await pause(700);
  await preset(/^My strumming keeps rushing/);
  await pause(1400);
  await cur.click(page.locator(".demobtn"), "demo");
  mark("demo");
  await pause(1300);
  await rects("drill", ".desk-stage");
  await cur.click(page.getByRole("button", { name: /Check my timing/ }), "timing");
  mark("timing");
  await cur.hide();
  await pause(11000);
  await rects("drill2", ".desk-stage");
  mark("end");
} else if (take === "switch") {
  await start();
  await pause(700);
  await preset(/^I keep fumbling the switch/);
  await pause(1400);
  await cur.click(page.locator(".demobtn"), "demo");
  mark("demo");
  await pause(1200);
  await rects("drill", ".desk-stage");
  await cur.click(page.getByRole("button", { name: /Start 60 seconds/ }), "changes");
  mark("changes");
  await cur.hide();
  await pause(14000);
  mark("count", { n: await page.evaluate(() => Number(document.querySelector(".changes-count")?.textContent)) });
  await rects("drill2", ".desk-stage");
} else if (take === "gallop") {
  await start();
  await pause(700);
  await preset(/gallop riff/);
  await pause(1200);
  await rects("tab", ".desk-stage");
  await cur.click(page.locator(".desk-stage .playbig").first(), "play");
  mark("play");
  await cur.hide();
  await pause(12000); // a one-bar count-in at 60 bpm, then the riff
  await page.keyboard.press("Space");
  mark("stopped");
  await pause(700);
  await cur.click(page.getByRole("button", { name: /^Pin/ }), "pin");
  mark("pin");
  await pause(1500);
  await cur.click(page.locator(".brand"), "home");
  mark("home");
  await pause(1800);
  await rects("resume", ".resume");
  await rects("railbtn", ".railbtn");
  await cur.click(page.locator(".resume-last"), "reopen");
  mark("reopen");
  await cur.hide();
  await done();
  mark("reopened");
  await pause(3000);
} else if (take === "phone") {
  await start();
  await pause(700);
  await scroll(360, 900);
  await pause(300);
  await preset(/^Show me the A minor pentatonic/);
  await pause(1200);
  const fb = page.locator(".fretboard").first();
  const dy = await fb.evaluate((el) => Math.round(el.getBoundingClientRect().top - 200));
  await scroll(dy, 1400);
  await pause(500);
  await cur.click(page.locator("button", { hasText: "Play the box" }).first(), "play-box");
  mark("play");
  await cur.hide();
  await pause(10000);
  mark("end");
} else if (take === "sync") {
  await start();
  await preset(/^My strumming keeps rushing/);
  await pause(500);
  await cur.click(page.getByRole("button", { name: /Check my timing/ }), "timing");
  mark("clicks");
  await pause(17000);
  await page.keyboard.press("Space");
  await pause(500);
} else throw new Error("take: blues | rush | switch | gallop | phone | sync");

await stop();
