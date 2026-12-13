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

export const REPLAYS: Replay[] = [blues, playAlong, riff, switchCG, pentatonic, easierF, sadD, rising] as Replay[];

export const replayText = (r: { chunks: ReplayChunk[] }) => r.chunks.map((c) => c.d).join("");
