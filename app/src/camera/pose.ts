import type { Dir } from "../engine/rules";

export interface Pt { x: number; y: number }
/** x: + is screen-right in the mirrored selfie view. y: + is up. */
export interface Pose { x: number; y: number }
export interface Calibration { neutral: Pose; reach: [number, number, number, number] } // per Dir

// Face mesh indices: nose tip, forehead, chin, and the two cheek edges.
const NOSE = 1, TOP = 10, CHIN = 152, EDGE_A = 234, EDGE_B = 454;

/**
 * Head turn from where the nose tip sits within the face outline. The nose sticks out, so it
 * slides across the outline as the head turns. Measuring along the face's own axes cancels
 * head tilt, distance and position. `aspect` is video width / height.
 */
export function poseFromLandmarks(l: readonly Pt[], aspect: number): Pose | null {
  const p = (i: number) => ({ x: l[i].x * aspect, y: l[i].y });
  if (l.length <= EDGE_B) return null;
  const [nose, top, chin, a, b] = [p(NOSE), p(TOP), p(CHIN), p(EDGE_A), p(EDGE_B)];
  const w = Math.hypot(b.x - a.x, b.y - a.y);
  const h = Math.hypot(chin.x - top.x, chin.y - top.y);
  if (w < 0.04 || h < 0.04) return null; // face too small to trust
  const ux = (b.x - a.x) / w, uy = (b.y - a.y) / w;
  const vx = (chin.x - top.x) / h, vy = (chin.y - top.y) / h;
  const across = ((nose.x - a.x) * ux + (nose.y - a.y) * uy) / w - 0.5;
  const down = ((nose.x - top.x) * vx + (nose.y - top.y) * vy) / h - 0.5;
  return { x: -across, y: -down }; // raw video isn't mirrored, the screen is
}

export const DEFAULT_REACH: Calibration["reach"] = [0.07, 0.24, 0.09, 0.24]; // about a 25 degree turn, see test/angles.mjs
const MIN_REACH = [0.035, 0.11, 0.045, 0.11] as const;
/** Share of the player's calibrated turn that counts as a move. */
export const TRIGGER = 0.6;

const along = (p: Pose, n: Pose, d: Dir) =>
  d === 0 ? p.y - n.y : d === 2 ? n.y - p.y : d === 1 ? p.x - n.x : n.x - p.x;

export const reachFrom = (neutral: Pose, held: Pose, d: Dir) => Math.max(MIN_REACH[d], along(held, neutral, d));
export const turnedEnough = (neutral: Pose, p: Pose, d: Dir) =>
  along(p, neutral, d) >= MIN_REACH[d] && strongest(p, { neutral, reach: DEFAULT_REACH }).dir === d;

export function strongest(p: Pose, c: Calibration): { dir: Dir; strength: number } {
  let best: { dir: Dir; strength: number } = { dir: 0, strength: -Infinity };
  for (const d of [0, 1, 2, 3] as Dir[]) {
    const strength = along(p, c.neutral, d) / c.reach[d];
    if (strength > best.strength) best = { dir: d, strength };
  }
  return best;
}

/** A turn must hold for a moment, so one noisy frame can't cost a token. Timed, not counted, so slow phones keep up. */
export class TurnDetector {
  private dir: Dir | null = null;
  private since = 0;
  constructor(private c: Calibration, private holdMs = 70) {}
  push(p: Pose, now: number): Dir | null {
    const s = strongest(p, this.c);
    if (s.strength < TRIGGER) {
      this.dir = null;
      return null;
    }
    if (s.dir !== this.dir) {
      this.dir = s.dir;
      this.since = now;
      return null;
    }
    return now - this.since >= this.holdMs ? s.dir : null;
  }
}
