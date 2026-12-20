import { describe, expect, it } from "vitest";
import { DEFAULT_REACH, TurnDetector, poseFromLandmarks, strongest, type Pt } from "./pose";

/** Project a simple head (nose sticking out) the way a front camera sees it, before mirroring. */
function face(yawDeg: number, pitchDeg: number, rollDeg = 0, scale = 0.3, cx = 0.5): Pt[] {
  const [yaw, pitch, roll] = [yawDeg, pitchDeg, rollDeg].map((d) => (d * Math.PI) / 180);
  // camera space: x right in the raw image, y down, z toward the camera
  const put = (x: number, y: number, z: number): Pt => {
    const y1 = y * Math.cos(pitch) - z * Math.sin(pitch), z1 = y * Math.sin(pitch) + z * Math.cos(pitch);
    const x2 = x * Math.cos(yaw) + z1 * Math.sin(yaw);
    const x3 = x2 * Math.cos(roll) - y1 * Math.sin(roll), y3 = x2 * Math.sin(roll) + y1 * Math.cos(roll);
    return { x: cx + x3 * scale, y: 0.5 + y3 * scale };
  };
  const l: Pt[] = Array.from({ length: 478 }, () => ({ x: 0, y: 0 }));
  l[1] = put(0, 0.05, 0.6); l[10] = put(0, -0.65, 0.2); l[152] = put(0, 0.65, 0.2);
  l[234] = put(-0.5, 0, 0); l[454] = put(0.5, 0, 0);
  return l;
}
const pose = (y: number, p: number, r = 0, s?: number, cx?: number) => poseFromLandmarks(face(y, p, r, s, cx), 1)!;
const cal = { neutral: pose(0, 0), reach: DEFAULT_REACH };

describe("head pose", () => {
  // Nose moves to raw-image right = the player's own left = screen-left once mirrored.
  it.each([["left", 25, 0, 3], ["right", -25, 0, 1], ["up", 0, 20, 0], ["down", 0, -20, 2]] as const)(
    "reads %s", (_n, yaw, pitch, dir) => {
      const s = strongest(pose(yaw, pitch), cal);
      expect(s.dir).toBe(dir);
      expect(s.strength).toBeGreaterThan(0.6);
    });
  it("ignores leaning, tilting and distance", () => {
    for (const p of [pose(0, 0, 25), pose(0, 0, 0, 0.15), pose(0, 0, 0, 0.3, 0.3)])
      expect(strongest(p, cal).strength).toBeLessThan(0.3);
  });
  it("needs the turn to hold, at any frame rate", () => {
    const run = (step: number, yaws: number[]) => {
      const d = new TurnDetector(cal);
      return yaws.map((y, i) => d.push(pose(y, 0), i * step));
    };
    expect(run(33, [25, 0, 25, 25, 25, 25])).toEqual([null, null, null, null, null, 3]);
    expect(run(200, [25, 25])).toEqual([null, 3]); // 5 fps phone
    expect(run(200, [25, -25])).toEqual([null, null]);
  });
});
