import { describe, expect, it } from "vitest";
import { compileShot, hasFixedPace, hasTimedMove, joinSeconds, moveTiming, poseAt, retimeMove, type Subject } from "./motionCamera";
import { motionFeels, newShot, shotSchema, type Keyframe, type Shot } from "./motionProject";

const flat: Subject = { ratio: 1.6, picture: { x: 0, y: 0, width: 1, height: 1 } };
const focus = { x: 0.1, y: 0.1, width: 0.4, height: 0.3 };
const keysOf = (shot: Shot): readonly Keyframe[] => compileShot(shot, flat, 16 / 9, 74);
const focused = (patch: Partial<Shot> = {}): Shot => newShot(["a"], { id: "s", seconds: 5, focus, ...patch });

/** A shot as it was stored before the timing could be set. */
function stored(patch: Partial<Shot> = {}): Shot {
  const added = ["pace", "moveStart", "moveSeconds", "joinLength"];
  return shotSchema.parse(Object.fromEntries(Object.entries(focused(patch)).filter(([name]) => !added.includes(name))));
}

/** Log zoom per second. */
function zoomSpeed(shot: Shot, at: number): number {
  const keys = keysOf(shot);
  const step = 1e-5;
  return (Math.log(poseAt(keys, at + step).zoom) - Math.log(poseAt(keys, at).zoom)) / (step * shot.seconds);
}

describe("films saved before the timing could be set", () => {
  it.each([
    ["push", "natural", 5, [0, 0.16, 0.16 + 1.15 / 5, 1]],
    ["push", "snappy", 5, [0, 0.16, 0.16 + 0.65 / 5, 1]],
    ["push", "calm", 2, [0, 0.16, 0.76, 1]],
    ["rise", "natural", 5, [0, 0.16, 0.16 + 1.15 / 5, 1]],
    ["pull", "natural", 5, [0, 0.3, 0.3 + 1.15 / 5, 1]],
  ] as const)("keep the moments of %s, %s", (move, feel, seconds, moments) => {
    const keys = keysOf(stored({ move, feel, seconds }));
    expect(keys.map(({ at }) => at)).toEqual(moments);
    expect(keys.map(({ ease }) => ease)).toEqual(["glide", "glide", feel, "glide"]);
    expect(keys.some(({ through }) => through)).toBe(false);
  });

  it("keep Rise without a focus area and the length of joins", () => {
    expect(keysOf(stored({ move: "rise", focus: null })).map(({ at }) => at)).toEqual([0, 1.15 / 5, 1]);
    expect(joinSeconds(stored({ join: "glide" }), stored())).toBe(1.1);
  });

  it("can take the smooth pace, but only where it changes something", () => {
    expect(hasFixedPace([stored()])).toBe(true);
    expect(hasFixedPace([stored({ focus: null, join: "glide" })])).toBe(false);
    expect(hasFixedPace([stored({ focus: null }), stored({ focus: null, join: "glide" })])).toBe(true);
    expect(hasFixedPace([focused()])).toBe(false);
    expect(hasFixedPace([stored({ keys: [...keysOf(focused())] })])).toBe(false);
  });

  it("keep the other half of the timing when one is changed", () => {
    const next = { ...stored(), ...retimeMove(stored(), { moveSeconds: 3 }) };
    expect(moveTiming(next)).toEqual({ moveStart: expect.closeTo(0.8) as number, moveSeconds: expect.closeTo(3) as number });
  });
});

describe("the smooth pace", () => {
  it("moves for most of the shot, whatever its length and feel", () => {
    for (const seconds of [0.5, 3, 5, 30]) for (const feel of motionFeels) for (const move of ["push", "pull", "rise"] as const) {
      const { moveSeconds } = moveTiming(focused({ seconds, feel, move }));
      expect(moveSeconds / seconds).toBeGreaterThan(0.5);
    }
  });

  it("follows the sliders and stays inside the shot", () => {
    expect(moveTiming(focused({ moveStart: 1, moveSeconds: 2 }))).toEqual({ moveStart: 1, moveSeconds: 2 });
    expect(moveTiming(focused({ seconds: 2, moveStart: 1, moveSeconds: 9 }))).toEqual({ moveStart: 1, moveSeconds: 1 });
    expect(moveTiming(focused({ seconds: 0.5, moveStart: 20 }))).toEqual({ moveStart: expect.closeTo(0.3) as number, moveSeconds: expect.closeTo(0.2) as number });
    for (const [moveStart, moveSeconds] of [[0, 5], [0, 1], [4.8, null], [30, 30]] as const) {
      const keys = keysOf(focused({ moveStart, moveSeconds }));
      expect(keys.every((key, index) => index === 0 || key.at > (keys[index - 1]?.at ?? 1))).toBe(true);
      expect(keys.at(-1)?.at).toBe(1);
    }
  });

  it("does not stop on arrival, and has no jump in speed there", () => {
    for (const feel of motionFeels) for (const move of ["push", "pull", "rise"] as const) {
      const shot = focused({ feel, move });
      const { moveStart, moveSeconds } = moveTiming(shot);
      const arrival = (moveStart + moveSeconds) / shot.seconds;
      const [before, after] = [zoomSpeed(shot, arrival - 2e-5), zoomSpeed(shot, arrival + 1e-5)];
      expect(Math.abs(after)).toBeGreaterThan(0.01);
      expect(before).toBeCloseTo(after, 2);
      expect(zoomSpeed(shot, 1 - 2e-5)).toBeCloseTo(0, 2);
    }
  });

  it("never moves back on the way in, and peaks well below the earlier timing", () => {
    const peak = (shot: Shot): number => {
      const all = Array.from({ length: 500 }, (_, index) => zoomSpeed(shot, index / 501));
      expect(Math.min(...all)).toBeGreaterThan(-1e-3);
      return Math.max(...all);
    };
    for (const feel of motionFeels) expect(peak(focused({ feel }))).toBeLessThan(peak(stored({ feel })) / 2);
  });

  it("looks the same after it is opened as keyframes", () => {
    const shot = focused({ moveStart: 1 });
    const byHand = { ...shot, keys: [...keysOf(shot)] };
    expect(hasTimedMove(byHand)).toBe(false);
    expect(poseAt(keysOf(byHand), 0.6)).toEqual(poseAt(keysOf(shot), 0.6));
  });

  it("passes keyframes of any movement at one speed, and still rests where two are the same", () => {
    const pose = { yaw: 0, pitch: 0, roll: 0, zoom: 1, x: 0.5, y: 0.5 };
    const at = (id: string, when: number, yaw: number, ease: Keyframe["ease"]): Keyframe => ({ id, at: when, ease, through: true, pose: { ...pose, yaw } });
    const speed = (keys: readonly Keyframe[], when: number): number => (poseAt(keys, when + 1e-6).yaw - poseAt(keys, when).yaw) / 1e-6;
    for (const ease of ["steady", "snappy", "soft", "natural"] as const) {
      const keys = [at("a", 0, 0, ease), at("b", 0.4, 20, ease), at("c", 1, 30, ease)];
      expect(speed(keys, 0.4 - 2e-6)).toBeCloseTo(speed(keys, 0.4), 1);
      expect(speed(keys, 0.4)).toBeGreaterThan(5);
    }
    expect(speed([at("a", 0, 0, "soft"), at("b", 0.4, 20, "soft"), at("c", 1, 20, "soft")], 0.4)).toBeCloseTo(0);
  });

  it("joins for as long as it is told, up to half of either shot", () => {
    expect(joinSeconds(focused({ join: "glide" }), focused())).toBe(1.8);
    expect(joinSeconds(focused({ join: "glide", joinLength: 2.4 }), focused())).toBe(2.4);
    expect(joinSeconds(focused({ join: "dissolve", joinLength: 9 }), focused({ seconds: 3 }))).toBe(1.5);
    expect(joinSeconds(focused({ join: "cut", joinLength: 2 }), focused())).toBe(0);
  });
});
