// Quick screenshot driver: node e2e/shot.cjs <path> <out.png> <width> [step...]
// Steps: click:<selector> | wait:<ms> | type:<selector>=<text> | key:<Key> | text:<visible text to click> | eval:<js>
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
(async () => {
  const [path, out, width = "1440", ...steps] = process.argv.slice(2);
  const browser = await chromium.launch({ headless: true, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream"] });
  const w = Number(width);
  const page = await browser.newPage({ viewport: { width: w, height: w < 600 ? 844 : 900 }, deviceScaleFactor: w < 600 ? 2 : 1 });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  page.on("console", (m) => m.type() === "error" && console.log("CONSOLE", m.text().slice(0, 300)));
  await page.goto("http://localhost:" + (process.env.PORT || 3277) + path, { waitUntil: "networkidle" });
  for (const s of steps) {
    const [k, ...rest] = s.split(":");
    const v = rest.join(":");
    if (k === "click") await page.click(v);
    else if (k === "text") await page.getByText(v, { exact: false }).first().click();
    else if (k === "wait") await page.waitForTimeout(Number(v));
    else if (k === "type") { const [sel, txt] = v.split("="); await page.fill(sel, txt); }
    else if (k === "key") await page.keyboard.press(v);
    else if (k === "eval") console.log("EVAL", JSON.stringify(await page.evaluate(v)));
    else if (k === "shot") await page.screenshot({ path: v, fullPage: false });
    else if (k === "tall") {
      const h = await page.evaluate(() => { const s = document.querySelector(".stage"); return s ? s.scrollHeight : document.body.scrollHeight; });
      await page.setViewportSize({ width: w, height: Math.min(6000, h + 170) });
      await page.waitForTimeout(300);
    }
  }
  await page.screenshot({ path: out, fullPage: true });
  await browser.close();
})();
