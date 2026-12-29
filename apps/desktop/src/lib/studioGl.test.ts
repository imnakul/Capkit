import { describe, expect, it } from "vitest";
import { animatedBackground } from "../domain/animatedBackgrounds";
import { projectSheet } from "../domain/studioCamera";
import { sheetVertices, StudioGl } from "./studioGl";

describe("sheetVertices", () => {
  it("covers the stage exactly when the picture is flat and fills it", () => {
    const stage = { width: 400, height: 200 };
    const vertices = sheetVertices(projectSheet({ x: 0, y: 0, ...stage }, "none", 0), stage);
    expect(vertices).toHaveLength(36);
    expect(vertices.slice(0, 6)).toEqual([-1, 1, 0, 1, 0, 1]);
    expect(vertices.slice(12, 18)).toEqual([1, -1, 0, 1, 1, 0]);
  });
});

describe("StudioGl without a graphics card", () => {
  it("reports it once and lets the caller draw the plain version", () => {
    const effects = new StudioGl();
    expect(effects.available).toBe(true);
    const target = {} as CanvasRenderingContext2D; // Never reached: there is nothing to draw with.
    expect(effects.background(target, animatedBackground("mesh"), { width: 100, height: 50 }, 0)).toBe(false);
    expect(effects.available).toBe(false);
    expect(effects.probe()).toBe(false);
    expect(effects.layer("media", { width: 10, height: 10 })).toBeNull();
  });
});
