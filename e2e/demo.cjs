// The demo player: no microphone at all (no fake device either), the drills still run and grade,
// because the listener hears Woodshed's own recorded samples. Usage: node e2e/demo.cjs
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const URL = "http://localhost:" + (process.env.PORT || 3277) + "/";

async function preset(b, chip, button) {
  const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await p.goto(URL, { waitUntil: "networkidle" });
  await p.getByText(chip).first().click();
  await p.waitForTimeout(6000);
  await p.locator(".demobtn").click();
  await p.getByRole("button", { name: button }).first().click();
  return p;
}

(async () => {
  const b = await chromium.launch({ headless: true, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
  const out = {};
  let p = await preset(b, "fumbling the switch", /Start 60 seconds/);
  await p.waitForTimeout(12000);
  out.changes = await p.evaluate(() => Number(document.querySelector(".changes-count")?.textContent));
  await p.close();

  p = await preset(b, "Grade me while", /^(Play along|Play at my pace)$/);
  await p.waitForTimeout(12000);
  out.wait = await p.locator(".part-timeline").first().innerText().then((t) => /All 3 chords/.test(t));
  out.note = await p.locator(".demo-note").count();
  await p.close();

  p = await preset(b, "know the notes", /^Start/);
  await p.waitForTimeout(26000);
  out.quiz = await p.locator(".part-drill").first().innerText().then((t) => /a note/.test(t));
  await p.close();

  p = await preset(b, "strumming keeps rushing", /Check my timing/);
  await p.waitForTimeout(10000);
  out.timing = await p.locator(".timing-dot").count();
  out.calls = await p.locator(".transport").innerText().then((t) => t.match(/Model calls\s*(\d+)/)?.[1]);
  await p.close();
  await b.close();
  console.log(JSON.stringify(out));
  const ok = out.changes >= 4 && out.wait && out.note === 1 && out.quiz && out.timing >= 4 && out.calls === "0";
  console.log(ok ? "PASS" : "FAIL");
  process.exit(ok ? 0 : 1);
})();
