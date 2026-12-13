// End-to-end run in one headless, muted Chromium.
//   node e2e/run.cjs replays   all eleven recorded screens + follow-ups + pin round trip, 1440 and 390
//   node e2e/run.cjs live      four live questions and one live follow-up (needs the model env)
// Screenshots go to docs/shots/, results to docs/e2e-<mode>.json.
const fs = require("fs");
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const BASE = "http://localhost:" + (process.env.PORT || 3277);
const SHOTS = path.join(__dirname, "..", "docs", "shots");
const mode = process.argv[2] || "replays";
const results = [];
const errors = [];
const log = (...a) => console.log(...a);

const REPLAY_CHIPS = [
  ["blues", "Teach me a 12-bar blues in A"],
  ["play-along", "Grade me while I play G, C and D"],
  ["riff", "Write me an original 4-bar palm-muted gallop riff"],
  ["switch-c-g", "I keep fumbling the switch from C to G"],
  ["speed-blues", "Help me get my 12-bar blues in A from 70"],
  ["fret-notes", "I don't know the notes on the low E and A strings"],
  ["timing", "My strumming keeps rushing"],
  ["pentatonic", "Show me the A minor pentatonic"],
  ["easier-f", "Easier way to play F?"],
  ["sad-d", "Something sad and pretty in D"],
  ["rising-sun", "House of the Rising Sun"],
];
const LIVE = [
  ["live-waltz", "A slow waltz in G I can strum along to"],
  ["live-d7", "How do I play a D7, and where does it go?"],
  ["live-uke-tune", "Tune my ukulele, then check a C chord"],
  ["live-picking", "Teach me travis picking on C and G"],
];

async function waitDone(page, timeout = 120000) {
  await page.waitForFunction(() => document.querySelector(".screen-wrap") && !document.querySelector(".screen-wrap.is-streaming") && !document.querySelector(".ask-go .spinner"), null, { timeout });
  await page.waitForTimeout(700);
}
async function midShot(page, file) {
  // Shoot once the screen has a few parts but is still streaming.
  for (let i = 0; i < 400; i++) {
    const s = await page.evaluate(() => ({ streaming: !!document.querySelector(".screen-wrap.is-streaming"), parts: document.querySelectorAll(".screen-body .part").length }));
    if (s.streaming && s.parts >= 3) return page.screenshot({ path: file });
    if (!s.streaming && s.parts > 0 && i > 10) return;
    await page.waitForTimeout(100);
  }
}
const calls = (page) => page.evaluate(() => Number(document.querySelector(".tp-calls")?.getAttribute("data-calls") ?? -1));
const state = (page) =>
  page.evaluate(() => ({
    title: document.querySelector(".screen-title")?.textContent ?? "",
    parts: [...document.querySelectorAll(".screen-body .part")].map((p) => p.className.split(" ")[1]),
    changed: [...document.querySelectorAll(".part.changed")].map((p) => p.getAttribute("data-statement")),
    notice: document.querySelector(".notice")?.textContent ?? "",
    source: document.querySelector(".tp-source")?.textContent ?? "",
    tempo: document.querySelector(".tempo-num")?.textContent ?? "",
  }));

async function playCheck(page) {
  if (!(await page.locator(".playbig").count())) return { played: false, reason: "no timeline" };
  // the timeline may sit on a stage tab that is not open (a drill screen opens on the drill)
  const tabs = page.locator(".desk-tabs button");
  for (let i = 0; i < (await tabs.count()) && !(await page.locator(".playbig:visible").count()); i++) await tabs.nth(i).click();
  const btn = page.locator(".playbig:visible").first();
  await btn.click();
  await page.waitForTimeout(4800);
  const p = await page.evaluate(() => {
    const e = window.__wsEngine;
    const pos = e?.position();
    return { playing: e?.state.playing, chord: pos?.chordName, countIn: pos?.countIn, bpm: e?.state.bpm, lit: !!document.querySelector(".tile.now") };
  });
  await page.keyboard.press("Space"); // stop with the keyboard
  await page.waitForTimeout(300);
  p.stoppedByKey = await page.evaluate(() => !window.__wsEngine?.state.playing);
  return p;
}

async function replays(browser) {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: width < 600 ? 2 : 1 });
    page.on("pageerror", (e) => errors.push(`${width}: ${e.message.slice(0, 200)}`));
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(SHOTS, `start-${width}.png`) });
    for (const [id, chip] of REPLAY_CHIPS) {
      await page.locator(".brand").click();
      await page.getByRole("button", { name: new RegExp("^" + chip.replace(/[?]/g, "\\?")) }).first().click();
      await midShot(page, path.join(SHOTS, `${id}-mid-${width}.png`));
      await waitDone(page);
      await page.evaluate(() => document.querySelector(".stage")?.scrollTo(0, 0));
      await page.screenshot({ path: path.join(SHOTS, `${id}-done-${width}.png`) });
      const r = { id, width, ...(await state(page)) };
      r.play = width === 1440 ? await playCheck(page) : undefined;
      const follow = page.locator(".nextstep, .followups .chip").first();
      if (await follow.count()) {
        r.followup = await follow.textContent();
        await follow.click();
        await waitDone(page);
        const after = await state(page);
        r.followupChanged = after.changed;
        r.followupTitle = after.title;
        if (width === 1440) {
          await page.waitForTimeout(400);
          await page.screenshot({ path: path.join(SHOTS, `${id}-followup-${width}.png`) });
        }
      }
      r.modelCalls = await calls(page);
      results.push(r);
      log(JSON.stringify(r));
    }
    if (width === 1440) await pinRoundTrip(page);
    await page.close();
  }
}

async function pinRoundTrip(page) {
  await page.locator(".brand").click();
  await page.getByRole("button", { name: /^Teach me a 12-bar blues/ }).click();
  await waitDone(page);
  await page.locator(".stage").click({ position: { x: 5, y: 5 } });
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight"); // 72 -> 80
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => document.querySelector(".tempo-num")?.textContent);
  await page.getByRole("button", { name: /^Pin/ }).click();
  await page.waitForTimeout(400);
  await page.reload({ waitUntil: "networkidle" });
  // pins live in the My practice drawer on wide screens
  if (await page.locator(".railbtn").isVisible()) await page.locator(".railbtn").click();
  await page.locator(".pin-open").first().click();
  await page.waitForSelector(".tempo-num", { state: "attached" }); // on the desk the tempo part is mounted but hidden (the bar shows tempo)
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => document.querySelector(".tempo-num")?.textContent);
  await page.screenshot({ path: path.join(SHOTS, `pin-reopened-1440.png`) });
  const r = { id: "pin-round-trip", tempoBefore: before, tempoAfter: after, modelCalls: await calls(page), source: (await state(page)).source };
  results.push(r);
  log(JSON.stringify(r));
}

async function live(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  for (const [id, q] of LIVE) {
    await page.locator(".brand").click();
    await page.fill("#ask", q);
    const t0 = Date.now();
    await page.keyboard.press("Enter");
    await midShot(page, path.join(SHOTS, `${id}-mid-1440.png`));
    await waitDone(page, 240000);
    await page.evaluate(() => document.querySelector(".stage")?.scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, `${id}-done-1440.png`) });
    const r = { id, question: q, seconds: Math.round((Date.now() - t0) / 100) / 10, ...(await state(page)), modelCalls: await calls(page) };
    r.play = await playCheck(page);
    results.push(r);
    log(JSON.stringify(r));
  }
  // One live follow-up on the last screen.
  const before = await calls(page);
  await page.fill("#ask", "make it slower and add a metronome");
  await page.keyboard.press("Enter");
  await waitDone(page, 240000);
  await page.screenshot({ path: path.join(SHOTS, `live-followup-1440.png`) });
  const r = { id: "live-followup", ...(await state(page)), callsForEdit: (await calls(page)) - before };
  results.push(r);
  log(JSON.stringify(r));
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
  try {
    if (mode === "replays" || mode === "all") await replays(browser);
    if (mode === "live" || mode === "all") await live(browser);
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(__dirname, "..", "docs", `e2e-${mode}.json`), JSON.stringify({ ranAt: new Date().toISOString(), results, errors }, null, 2));
    log("errors:", errors.length ? errors : "none");
  }
})();
