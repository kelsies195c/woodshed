"use client";
// One animation loop for every sound-driven visual: it reads the instrument (or, while playing along, the
// mic) and writes a smoothed level to every element marked data-level, as the CSS variable --level.
// Only those elements restyle each frame, not the whole page.
import { getEngine } from "./audio/engine";
import { micAnalyser } from "./listen";

const buf = new Float32Array(1024);
let level = 0;
let started = false;
const scopes = new Set<(wave: Float32Array, level: number) => void>();

export const currentLevel = () => level;
/** Draw callbacks get the waveform and level every frame while something sounds. */
export function onScope(f: (wave: Float32Array, level: number) => void) {
  scopes.add(f);
  return () => scopes.delete(f);
}

export function startMeter() {
  if (started || typeof window === "undefined") return;
  started = true;
  const loop = () => {
    const e = getEngine();
    // playing along silences the instrument: then the picture follows the player
    const src = e && !e.state.backing ? (micAnalyser() ?? e.scope) : e?.scope;
    let rms = 0;
    if (src) {
      src.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      rms = Math.sqrt(sum / buf.length);
    }
    // square root: a soft strum should still move the picture, a loud one shouldn't pin it
    const target = Math.min(1, Math.sqrt(rms) * 3.2);
    // fast attack, slower release, like a VU needle
    level = target > level ? level + (target - level) * 0.6 : level * 0.9;
    if (level < 0.002) level = 0;
    const v = level.toFixed(3);
    document.querySelectorAll<HTMLElement | SVGElement>("[data-level]").forEach((el) => el.style.setProperty("--level", v));
    if (src) scopes.forEach((f) => f(buf, level));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
