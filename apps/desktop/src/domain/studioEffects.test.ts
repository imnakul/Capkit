import { describe, expect, it } from "vitest";
import { animatedBackground, animatedBackgroundIds, animatedBackgroundSchema, backgroundPalettes, paletteIdOf } from "./animatedBackgrounds";
import { activeClicks, originalClickSettings, pressAt, withClickEffect } from "./clickEffects";
import { idleSpans, presenceAt } from "./cursorPresence";
import type { CursorEvent } from "./cursorTrack";
import { defaultTiltSettings, easeZoom, pointOnSheet, projectSheet, tiltAmount, tiltPresets, zoomFeels } from "./studioCamera";
import { defaultVideoScene, videoSceneSchema } from "./videoScene";

const down = (time: number, x = 100, y = 100): CursorEvent => ({ time, kind: "down", button: "left", x, y });
const up = (time: number, x = 100, y = 100): CursorEvent => ({ time, kind: "up", button: "left", x, y });

describe("scenes saved before the effects existed", () => {
  it("open with the look they were saved with", () => {
    const scene = defaultVideoScene(5);
    const without = (value: object, ...keys: string[]): object =>
      Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
    const cursor = without(scene.cursor, "shape", "press", "motionBlur", "hideWhenIdle");
    const zoom = without(scene.zoom, "feel", "motionBlur");
    const opened = videoSceneSchema.parse({ ...without(scene, "click", "tilt", "magnifier"), cursor, zoom });
    expect(opened.click).toEqual(originalClickSettings);
    expect(opened.cursor).toMatchObject({ shape: "arrow", press: false, motionBlur: 0, hideWhenIdle: false });
    expect(opened.zoom).toMatchObject({ feel: "natural", motionBlur: 0 });
    expect(opened.tilt.preset).toBe("none");
    expect(opened.magnifier.show).toBe(false);
  });

  it("keep every new setting through a save", () => {
    const scene = defaultVideoScene(5);
    const edited = { ...scene, scene: { ...scene.scene, background: animatedBackground("silk") }, tilt: { ...scene.tilt, preset: "corner" as const } };
    expect(videoSceneSchema.parse(JSON.parse(JSON.stringify(edited)))).toEqual(edited);
  });
});

describe("clicks", () => {
  it("runs from the press until the effect has faded", () => {
    const events = [down(1), up(1.1)];
    expect(activeClicks(events, 0.99, 0.5)).toEqual([]);
    expect(activeClicks(events, 1, 0.5)).toEqual([{ x: 100, y: 100, progress: 0 }]);
    expect(activeClicks(events, 1.25, 0.5)[0]?.progress).toBeCloseTo(0.5);
    expect(activeClicks(events, 1.5, 0.5)).toEqual([]);
  });

  it("keeps the newest clicks of a fast burst, and none for an effect without length", () => {
    const burst = [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((time) => down(time, time * 100));
    expect(activeClicks(burst, 0.5, 1).map((click) => click.x)).toEqual([20, 30, 40, 50]);
    expect(activeClicks(burst, 0.5, 0)).toEqual([]);
  });

  it("takes the new effect's pace and keeps the chosen colour and size", () => {
    const chosen = withClickEffect({ ...originalClickSettings, color: "#ff0000", size: 150 }, "ripple");
    expect(chosen).toMatchObject({ effect: "ripple", color: "#ff0000", size: 150, duration: 1.1, withoutCursor: true });
  });

  it("holds the pointer down until the button is released", () => {
    const events = [down(1), up(2)];
    expect(pressAt(events, 0.9)).toBe(0);
    expect(pressAt(events, 1.5)).toBe(1);
    expect(pressAt(events, 2.1)).toBeGreaterThan(0);
    expect(pressAt(events, 2.1)).toBeLessThan(1);
    expect(pressAt(events, 2.5)).toBe(0);
  });
});

describe("a resting pointer", () => {
  const points = [{ t: 0, x: 0, y: 0 }, { t: 5, x: 1, y: 1 }, { t: 5.1, x: 300, y: 300 }, { t: 5.5, x: 600, y: 300 }];

  it("fades out while it rests and is back when it moves", () => {
    const spans = idleSpans(points, []);
    expect(presenceAt(spans, 0.5)).toBe(1);
    expect(presenceAt(spans, 3)).toBe(0);
    expect(presenceAt(spans, 5.1)).toBeCloseTo(1);
    expect(presenceAt(spans, 5.3)).toBe(1);
  });

  it("stays visible around a click", () => {
    const spans = idleSpans(points, [down(3, 0, 0)]);
    expect(presenceAt(spans, 3)).toBe(1);
    expect(presenceAt(spans, 3.5)).toBe(1);
  });

  it("has nothing to hide without a cursor track", () => {
    expect(idleSpans([], [])).toEqual([]);
    expect(presenceAt([], 1)).toBe(1);
  });
});

describe("3D tilt", () => {
  const box = { x: 40, y: 30, width: 800, height: 450 };

  it.each(tiltPresets)("keeps the %s angle inside the space of the flat picture", (preset) => {
    for (const corner of projectSheet(box, preset, 1)) {
      expect(corner.x).toBeGreaterThanOrEqual(box.x - 0.01);
      expect(corner.x).toBeLessThanOrEqual(box.x + box.width + 0.01);
      expect(corner.y).toBeGreaterThanOrEqual(box.y - 0.01);
      expect(corner.y).toBeLessThanOrEqual(box.y + box.height + 0.01);
      expect(corner.w).toBeGreaterThan(0);
    }
  });

  it("is the flat picture at no strength", () => {
    const [topLeft, , bottomRight] = projectSheet(box, "corner", 0);
    expect(topLeft).toEqual({ x: 40, y: 30, w: 1 });
    expect(bottomRight).toEqual({ x: 840, y: 480, w: 1 });
  });

  it("leans the top edge away, so it looks narrower", () => {
    const [topLeft, topRight, bottomRight, bottomLeft] = projectSheet(box, "back", 1);
    expect(topRight.x - topLeft.x).toBeLessThan(bottomRight.x - bottomLeft.x);
    expect(topLeft.w).toBeGreaterThan(bottomLeft.w);
  });

  it("finds the corners and pushes the centre towards the far edge", () => {
    const corners = projectSheet(box, "back", 1);
    expect(pointOnSheet(corners, 0, 0).x).toBeCloseTo(corners[0].x);
    expect(pointOnSheet(corners, 1, 1).y).toBeCloseTo(corners[2].y);
    expect(pointOnSheet(corners, 0.5, 0.5).y).toBeLessThan((corners[0].y + corners[2].y) / 2);
  });

  it("faces forward while zoomed in only when asked to", () => {
    const tilt = { ...defaultTiltSettings, preset: "left" as const, strength: 100 };
    expect(tiltAmount(tilt, 1)).toBe(1);
    expect(tiltAmount(tilt, 2)).toBe(0);
    expect(tiltAmount({ ...tilt, flattenOnZoom: false }, 2)).toBe(1);
    expect(tiltAmount(defaultTiltSettings, 1)).toBe(0);
  });
});

describe("zoom feel", () => {
  it.each(zoomFeels)("%s starts at rest, arrives fully and never turns back", (feel) => {
    const steps = Array.from({ length: 21 }, (_, index) => easeZoom(feel, index / 20));
    expect(steps[0]).toBeCloseTo(0);
    expect(steps[20]).toBe(1);
    expect(steps.every((value, index) => index === 0 || value >= (steps[index - 1] ?? 0))).toBe(true);
    expect(easeZoom(feel, 2)).toBe(1);
  });
});

describe("moving backdrops", () => {
  it.each(animatedBackgroundIds)("%s starts in one of the listed colour sets", (id) => {
    const background = animatedBackground(id);
    expect(animatedBackgroundSchema.parse(background)).toEqual(background);
    expect(paletteIdOf(background.colors)).not.toBeNull();
    expect(background.moveInGif).toBe(false);
  });

  it("stops naming a set once one colour is changed", () => {
    const [first] = backgroundPalettes;
    if (first === undefined) throw new Error("There should be colour sets");
    expect(paletteIdOf(["#123456", first.colors[1], first.colors[2], first.colors[3]])).toBeNull();
  });
});
