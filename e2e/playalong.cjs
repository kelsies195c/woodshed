// Play-along check: the chord lane runs G C G C with the guitar silenced; Chromium's fake mic plays a G
// chord loop (never to speakers). Every G must grade clean, every C missed, and the session is logged.
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const wav = path.join(__dirname, "..", "test", "fixtures", "mic-G-loop.wav");
const PROGRAM = `root = Screen("Play along: G and C", [prog])
prog = ProgressionTimeline(["G", "C", "G", "C"], 4, "guitar", false, "G and C")`;
(async () => {
  const shot = process.argv[2];
  const browser = await chromium.launch({
    headless: true,
    args: ["--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`, "--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.goto("http://localhost:" + (process.env.PORT || 3277) + "/", { waitUntil: "networkidle" });
  await page.evaluate((program) => {
    localStorage.setItem("woodshed.pins.v1", JSON.stringify([{ id: "palong", title: "Play along: G and C", program, state: {}, createdAt: Date.now(), openedAt: Date.now() }]));
    localStorage.removeItem("woodshed.log.v1");
  }, PROGRAM);
  await page.reload({ waitUntil: "networkidle" });
  // pins live in the My practice drawer on wide screens
  if (await page.locator(".railbtn").isVisible()) await page.locator(".railbtn").click();
  await page.locator(".pins").getByText("Play along: G and C").first().click();
  await page.waitForTimeout(1200);
  await page.locator(".btn.along").click();
  // count-in (1 bar) + one pass of 4 bars at 80 bpm = 15 s; grade lands when the next chord starts
  await page.waitForTimeout(Number(process.env.WAIT || 16500));
  const mid = await page.evaluate(() => ({
    backing: window.__wsEngine?.state.backing,
    clean: [...document.querySelectorAll(".lane-card.g-clean .lane-chord")].map((e) => e.textContent),
    missed: [...document.querySelectorAll(".lane-card.g-missed .lane-chord")].map((e) => e.textContent),
    sub: document.querySelector(".timeline-sub")?.textContent,
    hear: document.querySelector(".lane-hear")?.textContent,
  }));
  if (shot) await page.screenshot({ path: shot });
  await page.locator(".btn.along").click();
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => ({
    backing: window.__wsEngine?.state.backing,
    log: JSON.parse(localStorage.getItem("woodshed.log.v1") || "[]").map((s) => s.title),
    calls: document.querySelector(".calls b, [data-calls]")?.textContent ?? null,
  }));
  console.log(JSON.stringify({ mid, after }));
  const ok = mid.backing === false && mid.clean.length >= 2 && mid.clean.every((c) => c === "G") && mid.missed.every((c) => c === "C") && mid.missed.length >= 1 && after.backing === true && after.log.some((t) => /clean/.test(t));
  console.log(ok ? "PASS" : "FAIL");
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
