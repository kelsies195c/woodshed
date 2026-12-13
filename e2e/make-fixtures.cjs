// Renders listening fixtures from the instrument samples, offline in headless (muted) Chromium.
// node e2e/make-fixtures.cjs   (dev server running)
const fs = require("fs");
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const SR = 22050;
const jobs = [
  ["chord-G", [["strumNow", ["G", "guitar"]]], 2],
  ["chord-C", [["strumNow", ["C", "guitar"]]], 2],
  ["chord-D", [["strumNow", ["D", "guitar"]]], 2],
  ["chord-Em", [["strumNow", ["Em", "guitar"]]], 2],
  ["chord-Am", [["strumNow", ["Am", "guitar"]]], 2],
  ["chord-F-uke", [["strumNow", ["F", "ukulele"]]], 2],
  ["note-E2", [["notesNow", [[40], "guitar", 0]]], 1.5],
  ["note-A2", [["notesNow", [[45], "guitar", 0]]], 1.5],
  ["note-G3", [["notesNow", [[55], "guitar", 0]]], 1.5],
  ["note-E4", [["notesNow", [[64], "guitar", 0]]], 1.5],
  // The fake-mic take: G strummed every 1.5 s, for Chromium's --use-file-for-fake-audio-capture.
  ["mic-G-loop", [0, 1.5, 3, 4.5].map((t) => ["strumNow", ["G", "guitar"], t]), 6],
];
(async () => {
  const browser = await chromium.launch({ headless: true, args: ["--mute-audio"] });
  const page = await browser.newPage();
  await page.goto("http://localhost:" + (process.env.PORT || 3277) + "/", { waitUntil: "networkidle" });
  await page.waitForFunction(() => !!window.__wsOffline);
  const out = path.join(__dirname, "..", "test", "fixtures");
  fs.mkdirSync(out, { recursive: true });
  for (const [name, cmds, secs] of jobs) {
    const b64 = await page.evaluate(
      async ({ cmds, secs, SR }) => {
        const log = cmds.map(([cmd, args, t = 0]) => ({ t, wall: 0, cmd, args }));
        log.unshift({ t: 0, wall: 0, cmd: "volume", args: [0.8] });
        const buf = await window.__wsOffline.renderOffline(log, secs, SR, location.origin);
        const bytes = new Uint8Array(window.__wsOffline.encodeWav(buf, 1));
        let s = "";
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(s);
      },
      { cmds, secs, SR },
    );
    fs.writeFileSync(path.join(out, name + ".wav"), Buffer.from(b64, "base64"));
    console.log(name, Math.round(Buffer.from(b64, "base64").length / 1024) + " KB");
  }
  await browser.close();
})();
