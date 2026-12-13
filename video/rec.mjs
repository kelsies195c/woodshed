// Recorder for the Woodshed film: one headless, muted Chromium (fresh profile), CDP screencast at 2x density,
// a drawn in-page cursor, an event log (marks, clicks, element rects in CSS px), a ledger of every POST to
// /api/generate (each one is a real model request; recorded answers never touch the network) and, for the
// soundtrack, the app's own audio-engine event log with the clock mapping needed to render it offline.
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");

export const BASE = process.env.BASE ?? "http://localhost:3277";
const HERE = new URL(".", import.meta.url).pathname;

export async function setup(name, { w = 1280, h = 900, theme = "dark", dpr = 2, mic = "" } = {}) {
  const dir = `${HERE}takes/${name}`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(`${dir}/frames`, { recursive: true });
  // mic: a WAV path for Chromium's fake capture, or true for its default fake device (a beep nobody hears)
  const micArgs = mic ? ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(typeof mic === "string" ? [`--use-file-for-fake-audio-capture=${mic}`] : [])] : [];
  const browser = await chromium.launch({ headless: true, args: ["--mute-audio", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required", `--force-device-scale-factor=${dpr}`, ...micArgs] });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, colorScheme: theme, isMobile: w < 600, hasTouch: false });
  await ctx.addInitScript(`(() => {
    try { localStorage.setItem('woodshed.theme', '${theme}'); } catch {}
    // Visual beat clock for the sync check: epoch ms of every frame where the transport's downbeat pip turns on.
    window.__beats = [];
    let was = false;
    const watch = () => {
      const on = !!document.querySelector('.tp-beats i:first-child.on');
      if (on && !was) window.__beats.push(performance.timeOrigin + performance.now());
      was = on;
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    // The app's own footer counter (it counts every model call, a server-side repair round included): epoch ms of each change.
    window.__callTicks = [];
    new MutationObserver(() => {
      const n = Number(document.querySelector('.tp-calls')?.getAttribute('data-calls') ?? 0);
      const last = window.__callTicks[window.__callTicks.length - 1];
      if (!last || last[1] !== n) window.__callTicks.push([performance.timeOrigin + performance.now(), n]);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-calls'], childList: true });
    const mk = () => {
      if (document.getElementById('__cur')) return;
      const c = document.createElement('div');
      c.id = '__cur';
      c.innerHTML = '<svg width="24" height="28" viewBox="0 0 26 30"><path d="M3 2 L3 24 L9 18.5 L13 27.5 L17 25.8 L13 17 L21 17 Z" fill="#fff" stroke="#1b1310" stroke-width="2" stroke-linejoin="round"/></svg><span id="__rip"></span>';
      c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;opacity:0;transform:translate(${Math.round(w * 0.55)}px,${Math.round(h * 0.6)}px);transition:transform 560ms cubic-bezier(.45,0,.25,1), opacity 200ms;filter:drop-shadow(0 2px 3px rgba(0,0,0,.3))';
      const r = c.querySelector('#__rip');
      r.style.cssText = 'position:absolute;left:-15px;top:-15px;width:32px;height:32px;border-radius:50%;border:3px solid #e6aa45;opacity:0;transform:scale(.3)';
      document.documentElement.appendChild(c);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mk); else mk();
    window.__curMove = (x, y, ms) => { const c = document.getElementById('__cur'); if (!c) return; c.style.transitionDuration = (ms || 560) + 'ms, 200ms'; c.style.transform = 'translate(' + x + 'px,' + y + 'px)'; };
    window.__curHide = (hd) => { const c = document.getElementById('__cur'); if (c) c.style.opacity = hd ? '0' : '1'; };
    window.__curClick = () => { const r = document.getElementById('__rip'); if (!r) return; r.style.transition = 'none'; r.style.opacity = '1'; r.style.transform = 'scale(.3)'; r.offsetWidth; r.style.transition = 'transform 420ms ease-out, opacity 420ms ease-out'; r.style.opacity = '0'; r.style.transform = 'scale(1.5)'; };
  })();`);
  const page = await ctx.newPage();
  const ev = [];
  const log = (o) => {
    const e = { t: Date.now() / 1000, ...o };
    ev.push(e);
    if (o.type === "mark") console.log("mark", o.id, (e.t - (ev[0]?.t ?? e.t)).toFixed(2));
    return e;
  };
  page.on("request", (r) => {
    if (r.url().includes("/api/generate") && r.method() === "POST") {
      let kind = "screen", q = "", replay = false;
      try {
        const b = JSON.parse(r.postData() || "{}");
        kind = b.current ? "edit" : "screen"; // a follow-up sends the current program along
        q = b.question ?? "";
      } catch {}
      log({ type: "call", kind, q, replay });
      fs.appendFileSync(`${HERE}takes/model-calls.log`, `${new Date().toISOString()} ${name} ${kind}${replay ? " (recorded answer, no model)" : " (model)"}: ${q}\n`);
    }
  });
  const frames = [];
  let n = 0;
  let recording = false;
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    if (!recording) return;
    const f = `f${String(n++).padStart(6, "0")}.jpg`;
    fs.writeFileSync(`${dir}/frames/${f}`, Buffer.from(data, "base64"));
    frames.push([f, metadata.timestamp, metadata.scrollOffsetY ?? 0]);
  });
  const mark = (id, extra = {}) => log({ type: "mark", id, ...extra });
  const start = async () => {
    recording = true;
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: w * dpr, maxHeight: h * dpr, everyNthFrame: 1 });
    log({ type: "start" });
  };
  /** Bounding boxes in viewport CSS px. */
  const rects = async (id, selector) => {
    const r = await page.evaluate((sel) => [...document.querySelectorAll(sel)].map((el) => { const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height), (el.textContent || "").trim().slice(0, 40)]; }), selector);
    log({ type: "rects", id, selector, rects: r });
    return r;
  };
  const cur = {
    async to(locator, ms = 560, label = "") {
      await locator.scrollIntoViewIfNeeded().catch(() => {});
      const bb = await locator.boundingBox();
      if (!bb) throw new Error("no box");
      const x = bb.x + Math.min(bb.width / 2, 70);
      const y = bb.y + bb.height / 2;
      await page.evaluate(() => window.__curHide(false));
      await page.evaluate(([x, y, ms]) => window.__curMove(x, y, ms), [x, y, ms]);
      log({ type: "glide", label, to: { x, y }, dur: ms / 1000 });
      await page.waitForTimeout(ms + 140);
      return { x, y };
    },
    async click(locator, label = "", ms) {
      const p = await cur.to(locator, ms, label);
      await page.evaluate(() => window.__curClick());
      log({ type: "press", label, ...p });
      await locator.click();
      // park the real mouse on the empty page margin so nothing stays hovered
      await page.mouse.move(w - 3, Math.round(h * 0.5));
    },
    hide: (hd = true) => page.evaluate((hd) => window.__curHide(hd), hd),
  };
  const scroll = async (dy, ms = 1200) => {
    log({ type: "scroll", dy, dur: ms / 1000 });
    const steps = Math.max(1, Math.round(ms / 16));
    for (let i = 0; i < steps; i++) {
      // ease in-out
      const a = 0.5 - 0.5 * Math.cos((Math.PI * i) / steps), b = 0.5 - 0.5 * Math.cos((Math.PI * (i + 1)) / steps);
      await page.mouse.wheel(0, dy * (b - a));
      await page.waitForTimeout(16);
    }
  };
  const done = () =>
    page.waitForFunction(() => document.querySelector(".screen-wrap") && !document.querySelector(".screen-wrap.is-streaming") && !document.querySelector(".ask-go .spinner"), null, { timeout: 180_000 });
  const data = done;
  const stop = async () => {
    log({ type: "stop" });
    await page.waitForTimeout(300);
    await cdp.send("Page.stopScreencast").catch(() => {});
    recording = false;
    const audio = await page.evaluate(() => {
      const e = window.__wsEngine;
      return { timeOrigin: performance.timeOrigin, outputLatency: e?.ctx?.outputLatency ?? 0, baseLatency: e?.ctx?.baseLatency ?? 0, log: window.__wsOffline?.log() ?? [], beats: window.__beats ?? [], history: (e?.scheduler?.history ?? []).map((s) => ({ time: s.time, accent: s.accent, beatStart: s.beatStart, countIn: s.countIn })) };
    });
    fs.writeFileSync(`${dir}/audio.json`, JSON.stringify(audio));
    for (const [ms, n] of await page.evaluate(() => window.__callTicks ?? [])) ev.push({ t: ms / 1000, type: "counter", n });
    ev.sort((a, b) => a.t - b.t);
    fs.writeFileSync(`${dir}/frames.txt`, frames.map((f) => f.join(" ")).join("\n") + "\n");
    fs.writeFileSync(`${dir}/events.jsonl`, ev.map((e) => JSON.stringify(e)).join("\n") + "\n");
    fs.writeFileSync(`${dir}/meta.json`, JSON.stringify({ w, h, dpr, theme }));
    await browser.close();
    const calls = ev.filter((e) => e.type === "call");
    const counter = ev.filter((e) => e.type === "counter").map((e) => e.n);
    console.log(`${name}: ${frames.length} frames, ${calls.length} model request(s), footer counter ${counter.join(" -> ") || "0"}`);
  };
  return { page, mark, start, stop, cur, scroll, done, data, rects, log, dir };
}
