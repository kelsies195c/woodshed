// Play-along grading: while the chord lane runs, the mic is read a few times a second and each chord the
// lane passes is graded "clean" or "missed". Pure, so it is tested with plain readings.

export type Grade = "clean" | "missed";

/** Fraction of a chord at its start that is not graded: hands are still moving there. */
export const GRACE = 0.3;
/** Share of graded readings that must hear the chord for it to count as clean. */
export const NEED = 0.3;

export class PlayAlongGrader {
  grades = new Map<string, Grade>();
  private key = "";
  private frames = 0;
  private hits = 0;

  /** Feed one reading. Returns the grade of the chord that just ended, if one did. */
  feed(loop: number, chordIdx: number, progress: number, heard: boolean): { key: string; grade: Grade } | null {
    const key = `${loop}:${chordIdx}`;
    let done: { key: string; grade: Grade } | null = null;
    if (key !== this.key) {
      done = this.close();
      this.key = key;
      this.frames = 0;
      this.hits = 0;
    }
    if (progress >= GRACE) {
      this.frames++;
      if (heard) this.hits++;
    }
    return done;
  }

  /** Grade the chord in progress (on a change, or when playback stops). */
  close(): { key: string; grade: Grade } | null {
    if (!this.key || this.frames < 2) return null;
    const grade: Grade = this.hits / this.frames >= NEED ? "clean" : "missed";
    this.grades.set(this.key, grade);
    const out = { key: this.key, grade };
    this.key = "";
    return out;
  }

  /** Clean chords out of graded chords in one loop of the progression. */
  score(loop: number): { clean: number; total: number } {
    let clean = 0;
    let total = 0;
    for (const [k, g] of this.grades) {
      if (Number(k.split(":")[0]) !== loop) continue;
      total++;
      if (g === "clean") clean++;
    }
    return { clean, total };
  }
}
