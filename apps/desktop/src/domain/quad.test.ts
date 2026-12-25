import { describe, expect, it } from "vitest";
import { findScreen, isFlatWarp, isUsableQuad, quadSize, turnQuad, unwarpPoint, warpOnto, warpPoint, warpTransform, type Quad } from "./quad";

const square: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
const angled: Quad = [{ x: 100, y: 80 }, { x: 420, y: 140 }, { x: 400, y: 360 }, { x: 90, y: 420 }];
const flat: Quad = [{ x: 10, y: 20 }, { x: 110, y: 40 }, { x: 130, y: 100 }, { x: 30, y: 80 }];

/** An opaque image with see-through pixels wherever `open` says so. */
function image(width: number, height: number, open: (x: number, y: number) => boolean): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) pixels[(y * width + x) * 4 + 3] = open(x + 0.5, y + 0.5) ? 0 : 255;
  }
  return pixels;
}

function inside(quad: Quad, x: number, y: number): boolean {
  const at = unwarpPoint(warpOnto(quad), { x, y });
  return at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1;
}

describe("warp", () => {
  it("lands each corner of the picture on its corner of the screen", () => {
    const warp = warpOnto(angled);
    ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).forEach(([u, v], index) => {
      const at = warpPoint(warp, u, v);
      expect(at.x).toBeCloseTo(angled[index as 0].x, 6);
      expect(at.y).toBeCloseTo(angled[index as 0].y, 6);
    });
  });

  it("finds the way back", () => {
    const warp = warpOnto(angled);
    const back = unwarpPoint(warp, warpPoint(warp, 0.3, 0.7));
    expect(back.x).toBeCloseTo(0.3, 6);
    expect(back.y).toBeCloseTo(0.7, 6);
  });

  it("needs no perspective when opposite sides are parallel", () => {
    expect(isFlatWarp(warpOnto(flat))).toBe(true);
    expect(isFlatWarp(warpOnto(angled))).toBe(false);
  });

  it("writes the same transform for CSS", () => {
    const size = { width: 200, height: 100 };
    const values = warpTransform(warpOnto(angled), size).slice("matrix3d(".length, -1).split(",").map(Number);
    const at = (index: number): number => values[index] ?? Number.NaN;
    const w = at(3) * 200 + at(7) * 100 + at(15);
    expect((at(0) * 200 + at(4) * 100 + at(12)) / w).toBeCloseTo(400, 3);
    expect((at(1) * 200 + at(5) * 100 + at(13)) / w).toBeCloseTo(360, 3);
  });

  it("measures and turns a screen", () => {
    expect(quadSize([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 20 }, { x: 0, y: 20 }])).toEqual({ width: 40, height: 20 });
    expect(turnQuad(turnQuad(turnQuad(turnQuad(angled))))).toEqual(angled);
    expect(turnQuad(angled)[0]).toEqual(angled[1]);
  });
});

describe("isUsableQuad", () => {
  it("accepts a screen and refuses crossed, mirrored, dented and collapsed corners", () => {
    expect(isUsableQuad(square)).toBe(true);
    expect(isUsableQuad([square[0], square[2], square[1], square[3]])).toBe(false);
    expect(isUsableQuad([square[1], square[0], square[3], square[2]])).toBe(false);
    expect(isUsableQuad([square[0], square[1], { x: 0.3, y: 0.3 }, square[3]])).toBe(false);
    expect(isUsableQuad([square[0], square[1], { x: 1, y: 0.0001 }, { x: 0, y: 0.0001 }])).toBe(false);
  });
});

describe("findScreen", () => {
  it("finds an angled see-through screen", () => {
    const found = findScreen(image(500, 500, (x, y) => inside(angled, x, y)), 500, 500);
    expect(found).not.toBeNull();
    found?.corners.forEach((corner, index) => {
      expect(Math.abs(corner.x * 500 - angled[index as 0].x)).toBeLessThan(4);
      expect(Math.abs(corner.y * 500 - angled[index as 0].y)).toBeLessThan(4);
    });
    expect(found?.radius).toBeLessThanOrEqual(2);
  });

  it("points past rounded corners and measures how round they are", () => {
    const rounded = (x: number, y: number): boolean => {
      const dx = Math.max(140 - x, x - 260, 0);
      const dy = Math.max(90 - y, y - 410, 0);
      return Math.hypot(dx, dy) <= 40;
    };
    const found = findScreen(image(400, 500, rounded), 400, 500);
    const [topLeft, , bottomRight] = found?.corners ?? square;
    expect(Math.abs(topLeft.x * 400 - 100)).toBeLessThan(4);
    expect(Math.abs(topLeft.y * 500 - 50)).toBeLessThan(4);
    expect(Math.abs(bottomRight.x * 400 - 300)).toBeLessThan(4);
    // 40 of a 200 px short side is 20%.
    expect(found?.radius).toBeGreaterThan(13);
    expect(found?.radius).toBeLessThanOrEqual(20);
  });

  it("ignores the see-through area around the mockup", () => {
    const device = (x: number, y: number): boolean => x < 50 || x > 350 || y < 50 || y > 250 || (x > 80 && x < 320 && y > 80 && y < 220);
    const found = findScreen(image(400, 300, device), 400, 300);
    expect(found?.corners[0].x).toBeCloseTo(0.2, 2);
    expect(found?.corners[2].y).toBeCloseTo(220 / 300, 2);
  });

  it("finds nothing in a solid image, a small gap or a ring", () => {
    expect(findScreen(image(200, 200, () => false), 200, 200)).toBeNull();
    expect(findScreen(image(200, 200, (x, y) => x > 90 && x < 100 && y > 90 && y < 100), 200, 200)).toBeNull();
    const ring = (x: number, y: number): boolean => { const far = Math.hypot(x - 100, y - 100); return far > 60 && far < 80; };
    expect(findScreen(image(200, 200, ring), 200, 200)).toBeNull();
  });
});
