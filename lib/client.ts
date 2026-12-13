"use client";
// Client-side glue shared by the parts: engine state, audio-clock position, and the
// screen context (which statements just changed, which part is the main playable).
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { engineState, getEngine, presetState, startAudio, subscribeEngine, type AudioEngine, type EngineState, type PlaySpec } from "./audio/engine";
import type { Slot } from "./audio/scheduler";

export function useEngineState(): EngineState {
  return useSyncExternalStore(subscribeEngine, engineState, engineState);
}

/** The step sounding right now, read from the audio clock every frame. Re-renders on step change only. */
export function usePosition(active = true): Slot | null {
  const [slot, setSlot] = useState<Slot | null>(null);
  const last = useRef(-1);
  useEffect(() => {
    // The loop keeps running while the part is mounted (it only re-renders when the step changes), so
    // the first beat after pressing play is drawn on time instead of waiting for a re-render to start it.
    let raf = 0;
    const loop = () => {
      const s = getEngine()?.position() ?? null;
      const key = s ? s.seq : -1;
      if (key !== last.current) {
        last.current = key;
        setSlot(s);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return active ? slot : null;
}

/** Calls fn every frame with the current audio time (for continuous playheads without re-rendering). */
export function useAudioFrame(fn: (now: number) => void, active: boolean) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const loop = () => {
      const e = getEngine();
      if (e) {
        const lat = (e.ctx as AudioContext).outputLatency || 0;
        ref.current(e.now() - lat);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active]);
}

export async function play(spec: PlaySpec) {
  const e = await startAudio();
  await e.play(spec);
}
export function stop() {
  getEngine()?.stop();
}

// ---------------------------------------------------------------------------
// Screen context

export interface Playable {
  id: string;
  label: string;
  spec: () => PlaySpec;
}

const playables = new Map<string, Playable>();
const playableListeners = new Set<() => void>();
let playableVersion = 0;
export function registerPlayable(p: Playable) {
  playables.set(p.id, p);
  playableVersion++;
  playableListeners.forEach((f) => f());
  return () => {
    if (playables.get(p.id) === p) playables.delete(p.id);
    playableVersion++;
    playableListeners.forEach((f) => f());
  };
}
/** The screen's main playable: the first registered progression, else any. */
export function primaryPlayable(): Playable | null {
  return [...playables.values()][0] ?? null;
}
export function usePrimaryPlayable() {
  useSyncExternalStore(
    (f) => {
      playableListeners.add(f);
      return () => playableListeners.delete(f);
    },
    () => playableVersion,
    () => 0,
  );
  return primaryPlayable();
}

export interface ScreenCtx {
  /** Statement ids that changed in the last follow-up edit. */
  changed: Set<string>;
  /** Bumped when a follow-up edit lands, to restart the spotlight animation. */
  editId: number;
  reducedMotion: boolean;
  announce: (msg: string) => void;
}
export const ScreenContext = createContext<ScreenCtx>({ changed: new Set(), editId: 0, reducedMotion: false, announce: () => {} });
export const useScreen = () => useContext(ScreenContext);

/** Short stable id for a part instance. */
let uid = 0;
export function useUid(prefix: string) {
  const r = useRef("");
  if (!r.current) r.current = `${prefix}${++uid}`;
  return r.current;
}

/** Apply a live setting to the engine, or remember it until audio starts. */
export function setLive(apply: (e: AudioEngine) => void, patch: Partial<EngineState>) {
  const e = getEngine();
  if (e) apply(e);
  else presetState(patch);
}

/** A progression finished a loop: score is the play-along grade, null when nobody was listening. */
export interface LoopEvent {
  source: string;
  loop: number;
  score: { clean: number; total: number } | null;
}
const loopListeners = new Set<(e: LoopEvent) => void>();
export function emitLoop(e: LoopEvent) {
  loopListeners.forEach((f) => f(e));
}
export function onLoop(f: (e: LoopEvent) => void) {
  loopListeners.add(f);
  return () => void loopListeners.delete(f);
}
