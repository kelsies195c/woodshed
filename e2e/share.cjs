// Share link check: open a recorded screen, change its tempo, copy the link, open it in a fresh page.
// It must come back with the same screen and tempo and zero model calls; a tampered link must not open.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const BASE = "http://localhost:" + (process.env.PORT || 3277) + "/";
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.goto(BASE, { waitUntil: "networkidle" });
  await page.getByText("12-bar blues").first().click();
  await page.waitForFunction(() => !document.querySelector(".is-streaming") && document.querySelector(".tempo-num, .tempo-val, [data-bpm]"), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(3500);
  const bpm = () => page.evaluate(() => document.querySelector(".transport .tp-bpm b, .tp-bpm")?.textContent?.replace(/\D/g, ""));
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  const before = await bpm();
  await page.getByRole("button", { name: "Copy a link to this screen" }).click();
  await page.waitForTimeout(400);
  const url = await page.evaluate(() => window.__wsLastShare);
  const fresh = await ctx.newPage();
  await fresh.goto(BASE, { waitUntil: "networkidle" });
  await fresh.goto(url, { waitUntil: "networkidle" });
  await fresh.reload({ waitUntil: "networkidle" });
  await fresh.waitForTimeout(1500);
  const opened = await fresh.evaluate(() => ({
    title: document.querySelector(".screen-title")?.textContent,
    source: document.querySelector(".tp-source, .transport")?.textContent?.includes("Shared screen"),
    calls: (window.__wsCalls || []).length,
    bpm: document.querySelector(".tp-bpm")?.textContent?.replace(/\D/g, ""),
  }));
  const bad = await ctx.newPage();
  await bad.goto(url.replace(/#s=(.{10})/, "#s=AAAAAAAAAA"), { waitUntil: "networkidle" });
  await bad.waitForTimeout(800);
  const badText = await bad.evaluate(() => document.querySelector(".toast")?.textContent || "");
  console.log(JSON.stringify({ before, urlLength: url.length, opened, badText }));
  const ok = opened.title === "12-Bar Blues in A" && opened.source && opened.calls === 0 && opened.bpm === before && /doesn't hold/.test(badText);
  console.log(ok ? "PASS" : "FAIL");
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
