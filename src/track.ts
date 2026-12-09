// Corner scheduling and the turn window: the rules for when the skater can turn.
// Pure logic (no three.js). Vocabulary: see GLOSSARY.md; design: docs/adr/0001-rotating-frame-for-turns.md.
// Positions are z along the current segment's heading (the skater always travels towards -z).

export type Dir = -1 | 1; // -1 = left, 1 = right
export type CornerKind = 'L' | 'R' | 'T';
export type Corner = { z: number; kind: CornerKind; clearDist: number };

export const TURN_WINDOW_S = 1.2; // turn window: the last 1.2s of approach
export const FIRST_CORNER_S = 15;
export const GAP_EASY_S = 15; // seconds between corners at difficulty 0 ...
export const GAP_HARD_S = 10; // ... shrinking to this at difficulty 1
export const TURN_BONUS = 10;

export const allows = (c: Corner, d: Dir) => c.kind === 'T' || (c.kind === 'L' && d === -1) || (c.kind === 'R' && d === 1);

export function createTrack() {
  let corner: Corner | null = null;
  let queued: Dir | 0 = 0;
  let turns = 0;
  let first = true;

  return {
    get corner() {
      return corner;
    },
    get queued() {
      return queued;
    },
    get turns() {
      return turns;
    },

    reset() {
      corner = null;
      queued = 0;
      turns = 0;
      first = true;
    },

    /**
     * Place the next corner ahead of the skater. `distanceAt(t)` is the total distance travelled by game time t,
     * `speedAt(t)` the speed then; the corner lands where the skater will be at that time.
     */
    schedule(pz: number, elapsed: number, difficulty: number, distanceAt: (t: number) => number, speedAt: (t: number) => number) {
      const gap = first ? FIRST_CORNER_S : GAP_EASY_S + (GAP_HARD_S - GAP_EASY_S) * difficulty + (Math.random() * 2 - 1);
      first = false;
      const at = elapsed + gap;
      const r = Math.random();
      corner = {
        z: pz - (distanceAt(at) - distanceAt(elapsed)),
        kind: r < 0.35 ? 'L' : r < 0.7 ? 'R' : 'T',
        clearDist: speedAt(at) * TURN_WINDOW_S + 8, // run-up with no obstacles
      };
      queued = 0;
      return corner;
    },

    /** Seconds of travel left before the corner, or Infinity if there is none. */
    secondsToCorner(pz: number, speed: number) {
      return corner ? (pz - corner.z) / speed : Infinity;
    },

    inWindow(pz: number, speed: number) {
      const s = corner ? (pz - corner.z) / speed : Infinity;
      return s > 0 && s <= TURN_WINDOW_S;
    },

    /** A left/right input. 'queued' if it started a turn; 'lane' means the caller should switch lanes instead. */
    press(d: Dir, pz: number, speed: number): 'queued' | 'lane' {
      if (!corner || !this.inWindow(pz, speed) || !allows(corner, d)) return 'lane';
      if (queued === 0) queued = d;
      return 'queued';
    },

    /** Call after moving. Returns the turn to perform, 'crash' if the corner was reached without one, else null. */
    arrive(pz: number): Dir | 'crash' | null {
      if (!corner || pz > corner.z) return null;
      const d = queued;
      corner = null;
      queued = 0;
      if (d === 0) return 'crash';
      turns++;
      return d;
    },
  };
}

export type Track = ReturnType<typeof createTrack>;
