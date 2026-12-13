// Fake-mic check: Chromium plays a rendered G-chord loop into getUserMedia (never to speakers).
// The screen is opened from a pin, so it also proves pins reopen with zero model calls.
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const wav = path.join(__dirname, "..", "test", "fixtures", process.env.MIC_WAV || "mic-G-loop.wav");
const PROGRAM = `root = Screen("Check your G", [tune, check])
tune = Tuner(pitch)
check = ChordCheck("G", heard, "guitar", 5)
pitch = Query("mic.pitch", {instrument: "guitar"}, {listening: false}, 0.1)
heard = Query("mic.chord", {target: "G"}, {listening: false}, 0.15)`;
(async () => {
  const shots = process.argv[2];
  const browser = await chromium.launch({
    headless: true,
    args: ["--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`, "--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.goto("http://localhost:" + (process.env.PORT || 3277) + "/", { waitUntil: "networkidle" });
  await page.evaluate((program) => {
    localStorage.setItem("woodshed.pins.v1", JSON.stringify([{ id: "pfake", title: "Check your G", program, state: {}, createdAt: Date.now(), openedAt: Date.now() }]));
  }, PROGRAM);
  await page.reload({ waitUntil: "networkidle" });
  // pins live in the My practice drawer on wide screens
  if (await page.locator(".railbtn").isVisible()) await page.locator(".railbtn").click();
  await page.locator(".pins").getByText("Check your G").first().click();
  await page.waitForSelector(".chordcheck");
  const buttons = page.getByRole("button", { name: "Start listening" });
  await buttons.last().click();
  let lit = false;
  let tuner = "";
  for (let i = 0; i < 40 && !lit; i++) {
    await page.waitForTimeout(250);
    lit = await page.evaluate(() => !!document.querySelector(".chordcheck.is-lit, .chordcheck .diagram.is-lit"));
    tuner = await page.evaluate(() => document.querySelector(".tuner-note")?.textContent ?? "");
  }
  if (shots) await page.screenshot({ path: shots });
  const hits = await page.evaluate(() => document.querySelector(".cc-hits")?.textContent ?? "");
  const calls = await page.evaluate(() => document.querySelector(".tp-calls")?.getAttribute("data-calls"));
  console.log(JSON.stringify({ lit, hits, tuner, modelCalls: calls }));
  await browser.close();
  process.exit(lit && calls === "0" ? 0 : 1);
})();
