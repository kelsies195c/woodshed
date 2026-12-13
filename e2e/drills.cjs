// Drills that listen, checked with Chromium's fake mic (never played aloud):
// one-minute changes and wait mode hear a G/C loop, the fretboard quiz hears an A2, the speed trainer
// ramps a looping progression, the band sounds under it, and the timing meter grades strums.
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fx = (n) => path.join(__dirname, "..", "test", "fixtures", n);
const URL = "http://localhost:" + (process.env.PORT || 3277) + "/";
const shots = process.argv[2];

async function open(wav, program, title, init) {
  const browser = await chromium.launch({
    headless: true,
    args: ["--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`, "--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  if (init) await page.addInitScript(init);
  await page.goto(URL, { waitUntil: "networkidle" });
  await page.evaluate(
    ([program, title]) => {
      localStorage.setItem("woodshed.pins.v1", JSON.stringify([{ id: "d1", title, program, state: {}, createdAt: Date.now(), openedAt: Date.now() }]));
      localStorage.removeItem("woodshed.log.v1");
      Object.keys(localStorage).filter((k) => k.startsWith("woodshed.best.")).forEach((k) => localStorage.removeItem(k));
    },
    [program, title],
  );
  await page.reload({ waitUntil: "networkidle" });
  // pins live in the My practice drawer on wide screens
  if (await page.locator(".railbtn").isVisible()) await page.locator(".railbtn").click();
  await page.locator(".pins").getByText(title, { exact: true }).first().click();
  await page.waitForTimeout(1200);
  return { browser, page };
}

(async () => {
  const out = {};
  // 1. one-minute changes, 20 s, G and C
  {
    const { browser, page } = await open(fx("mic-GC-loop.wav"), `root = Screen("Changes G C", [c])\nc = ChangeChallenge(["G", "C"], 20, "guitar")`, "Changes G C");
    await page.getByRole("button", { name: /Start 20 seconds/ }).click();
    await page.waitForTimeout(10000);
    out.changes = await page.evaluate(() => Number(document.querySelector(".changes-count")?.textContent));
    if (shots) await page.screenshot({ path: `${shots}-changes.png` });
    await browser.close();
  }
  // 2. wait mode: G C G C at my pace
  {
    const { browser, page } = await open(fx("mic-GC-loop.wav"), `root = Screen("Wait G C", [p])\np = ProgressionTimeline(["G", "C", "G", "C"], 4, "guitar", false, "G and C", true)`, "Wait G C");
    await page.getByRole("button", { name: "Play at my pace" }).click();
    await page.waitForTimeout(3000);
    if (shots) await page.screenshot({ path: `${shots}-wait.png` });
    await page.waitForTimeout(9000);
    out.wait = await page.evaluate(() => ({ done: document.querySelector(".waitstage-done")?.textContent ?? null, log: JSON.parse(localStorage.getItem("woodshed.log.v1") || "[]").map((s) => s.title) }));
    await browser.close();
  }
  // 3. fretboard quiz on the A string, the mic plays A2
  {
    const { browser, page } = await open(fx("note-A2.wav"), `root = Screen("Quiz A", [q])\nq = FretQuiz([5], 4, true, "guitar")`, "Quiz A");
    // the A string up to fret 4 holds C, A and B: pin the draw to A so the fake mic's A2 answers it
    await page.evaluate(() => (Math.random = () => 0.4));
    await page.locator(".quiz").getByRole("button", { name: "Start" }).click();
    await page.waitForTimeout(2500);
    if (shots) await page.screenshot({ path: `${shots}-quiz.png` });
    await page.waitForTimeout(4000);
    out.quiz = await page.evaluate(() => document.querySelectorAll(".quiz-progress i.ok").length);
    await browser.close();
  }
  // 4. speed trainer + band: two bars loop at 120, no mic, so it ramps every loop; the band sounds
  {
    const program = `root = Screen("Trainer", [p, b, t])\np = ProgressionTimeline(["E7", "A7"], 4, "guitar", false, "E7 A7")\nb = Band("shuffle")\n$bpm = 120\nt = SpeedTrainer($bpm, 120, 140, 5)`;
    const { browser, page } = await open(fx("mic-G-loop.wav"), program, "Trainer");
    await page.locator(".timeline .playbig").click();
    await page.waitForTimeout(3000); // past the count-in
    out.band = await page.evaluate(async () => {
      const e = window.__wsEngine;
      const an = e.ctx.createAnalyser();
      an.fftSize = 2048;
      e.band.connect(an);
      const a = new Float32Array(2048);
      let mx = 0;
      for (let i = 0; i < 30; i++) {
        an.getFloatTimeDomainData(a);
        for (const v of a) mx = Math.max(mx, Math.abs(v));
        await new Promise((r) => setTimeout(r, 50));
      }
      return { peak: Math.round(mx * 100) / 100, lit: document.querySelectorAll(".band-row i.now").length };
    });
    await page.waitForTimeout(9000);
    out.trainer = await page.evaluate(() => ({ bpm: window.__wsEngine.state.bpm, loops: document.querySelectorAll(".trainer-log span").length }));
    if (shots) await page.screenshot({ path: `${shots}-trainer.png`, fullPage: false });
    await browser.close();
  }
  // 5. timing meter: muted strums exactly on an 80 bpm grid, so every hit sits at the same offset
  {
    const program = `root = Screen("Timing", [p, t])\n$bpm = 80\np = ProgressionTimeline(["G"], 4, "guitar", false, "G")\nt = TimingMeter(1)`;
    const { browser, page } = await open(fx("mic-mutes-80bpm.wav"), program, "Timing");
    await page.getByRole("button", { name: "Check my timing" }).click();
    await page.waitForTimeout(9000);
    // calibrate on eight strums, then the same strums read as on time
    await page.getByRole("button", { name: "Calibrate" }).click();
    // calibration ends after eight strums; under load that can take a while, so wait for it, then for a few graded hits
    await page.waitForFunction(() => localStorage.getItem("woodshed.latency") !== null, null, { timeout: 25000 });
    await page.waitForTimeout(4500);
    out.timing = await page.evaluate(() => ({ latency: localStorage.getItem("woodshed.latency"), ms: [...document.querySelectorAll(".timing-dot")].map((d) => Number(d.dataset.ms)), hits: document.querySelectorAll(".timing-dot").length, backing: window.__wsEngine.state.backing, read: document.querySelector(".timing-read b")?.textContent }));
    if (shots) await page.screenshot({ path: `${shots}-timing.png` });
    await browser.close();
  }
  console.log(JSON.stringify(out));
  const ok =
    out.changes >= 3 &&
    !!out.wait.done &&
    out.wait.log.some((t) => /at my pace/.test(t)) &&
    out.quiz >= 2 &&
    out.band.peak > 0.05 &&
    out.band.lit >= 1 &&
    out.trainer.bpm > 120 &&
    out.trainer.loops >= 1 &&
    out.timing.hits >= 6 &&
    // the grid is exact, so the spread is the meter's own error
    Math.max(...out.timing.ms.slice(0, 6)) - Math.min(...out.timing.ms.slice(0, 6)) <= 40 &&
    out.timing.latency !== null &&
    out.timing.ms.slice(-3).every((m) => Math.abs(m) <= 35) &&
    out.timing.backing === false;
  console.log(ok ? "PASS" : "FAIL");
  process.exit(ok ? 0 : 1);
})();
