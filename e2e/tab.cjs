// Tab check: a pinned riff plays in tab mode, the cursor moves and notes light, 50% halves the tempo
// live, and shift-clicking two bars loops just that stretch. With LIVE=1 it also asks the model for a
// fast palm-muted riff and expects a playable tab the guard accepted.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const PROGRAM = `root = Screen("Gallop riff in E", [riff])
riff = Tab("Gallop in E", "6:0pm/8 6:0pm/16 6:0pm/16 6:0pm/8 6:0pm/16 6:0pm/16 5:2+4:2/4 5:3+4:3/4 | 6:0pm/8 6:0pm/8 6:3/4 6:5/4 6:0/4 | 3:7/8 3:5/8 4:7/4 4:5/2 | 6:0+5:2+4:2/1", 140, "guitar", 4)`;
const fail = (m) => {
  console.log("FAIL", m);
  process.exit(1);
};
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => fail("pageerror " + e.message));
  await page.goto("http://localhost:" + (process.env.PORT || 3277) + "/", { waitUntil: "networkidle" });
  await page.evaluate((program) => localStorage.setItem("woodshed.pins.v1", JSON.stringify([{ id: "ptab", title: "Gallop riff in E", program, state: {}, createdAt: Date.now(), openedAt: Date.now() }])), PROGRAM);
  await page.reload({ waitUntil: "networkidle" });
  // pins live in the My practice drawer on wide screens
  if (await page.locator(".railbtn").isVisible()) await page.locator(".railbtn").click();
  await page.locator(".pins").getByText("Gallop riff in E").first().click();
  await page.waitForTimeout(1000);
  await page.click(".tab .playbig");
  await page.waitForTimeout(2600); // count-in at 140 is 1.7 s
  const x1 = await page.evaluate(() => document.querySelector(".flow svg > g")?.getAttribute("transform"));
  await page.waitForTimeout(300);
  const playing = await page.evaluate(() => ({ mode: window.__wsEngine?.state.mode, bpm: window.__wsEngine?.state.bpm, lit: document.querySelectorAll(".flow-ev.on").length, x: document.querySelector(".flow svg > g")?.getAttribute("transform") }));
  if (playing.mode !== "tab" || playing.bpm !== 140) fail("not playing the tab: " + JSON.stringify(playing));
  if (x1 === playing.x) fail("cursor did not move");
  if (playing.lit < 1) fail("no lit note under the cursor");
  await page.getByRole("radio", { name: "50%" }).click();
  await page.waitForTimeout(200);
  const half = await page.evaluate(() => window.__wsEngine?.state.bpm);
  if (half !== 70) fail("50% should be 70 bpm, got " + half);
  const hits = page.locator(".tab-map button");
  await hits.nth(1).click();
  await hits.nth(2).click({ modifiers: ["Shift"] });
  await page.waitForTimeout(400);
  const loop = await page.evaluate(() => ({ range: window.__wsEngine?.scheduler?.spec.loopRange, sub: document.querySelector(".tab .timeline-sub")?.textContent, sel: document.querySelectorAll(".tab-map .sel").length }));
  if (JSON.stringify(loop.range) !== "[1,2]") fail("loop range " + JSON.stringify(loop));
  const result = { playing, half, loop };
  if (process.env.LIVE) {
    await page.click(".tab .playbig");
    await page.fill(".ask input, input[type=text]", "Write me a fast palm-muted thrash riff in E to practice downpicking");
    await page.click(".ask-new");
    await page.waitForFunction(() => document.querySelector(".screen-title")?.textContent !== "Gallop riff in E" && document.querySelector(".tab-row") && !document.querySelector(".ask-go .spinner"), null, { timeout: 120000 }).catch(() => {});
    await page.waitForTimeout(1500);
    result.live = await page.evaluate(() => ({
      title: document.querySelector(".screen-title")?.textContent,
      tab: !!document.querySelector(".tab-row"),
      bars: document.querySelectorAll(".tab-map button").length,
      text: [...document.querySelectorAll(".screen p, .text")].map((e) => e.textContent).join(" | ").slice(0, 400),
      calls: document.body.innerText.match(/Model calls\s*(\d+)/)?.[1],
    }));
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    if (!result.live.tab || result.live.title === "Gallop riff in E") fail("live answer has no tab: " + JSON.stringify(result.live));
  }
  console.log(JSON.stringify(result));
  console.log("PASS");
  await browser.close();
})();
