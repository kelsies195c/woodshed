// Recorded real model answers, replayed with their original token timing.
export interface ReplayChunk {
  t: number; // ms since the request started
  d: string;
}
export interface ReplayStep {
  question: string;
  chunks: ReplayChunk[];
}
export interface Replay {
  id: string;
  chip: string;
  question: string;
  model: string;
  recordedAt: string;
  chunks: ReplayChunk[];
  /** The server's tidy-up of the streamed answer (a part it forgot to list, put on the screen), as sent live. */
  final?: string;
  followups?: ReplayStep[];
}

import blues from "@/replays/blues.json";
import switchCG from "@/replays/switch-c-g.json";
import pentatonic from "@/replays/pentatonic.json";
import easierF from "@/replays/easier-f.json";
import sadD from "@/replays/sad-d.json";
import rising from "@/replays/rising-sun.json";
import riff from "@/replays/riff.json";
import playAlong from "@/replays/play-along.json";
import speedBlues from "@/replays/speed-blues.json";
import fretNotes from "@/replays/fret-notes.json";
import timing from "@/replays/timing.json";

export const REPLAYS: Replay[] = [blues, speedBlues, switchCG, playAlong, riff, fretNotes, timing, pentatonic, easierF, sadD, rising] as Replay[];

export const replayText = (r: { chunks: ReplayChunk[]; final?: string }) => r.final ?? r.chunks.map((c) => c.d).join("");
