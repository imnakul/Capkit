import { describe, expect, it } from "vitest";
import { chooseToolbarPlacement, clampRect, keepMenuInside, menuPosition, normalizeRect, resizeRectFromHandle, submenuPosition, toolbarPosition } from "./geometry";

describe("normalizeRect", () => {
  it("normalizes a reverse drag", () => {
    expect(normalizeRect({ x: 100, y: 80 }, { x: 20, y: 10 })).toEqual({
      x: 20,
      y: 10,
      width: 80,
      height: 70,
    });
  });
});

describe("clampRect", () => {
  it("keeps the rectangle inside a negative-origin display", () => {
    expect(
      clampRect(
        { x: -1500, y: 100, width: 900, height: 500 },
        { x: -1280, y: 0, width: 1280, height: 720 },
      ),
    ).toEqual({ x: -1280, y: 100, width: 900, height: 500 });
  });
});

describe("chooseToolbarPlacement", () => {
  it("moves tools above a bottom-edge selection", () => {
    expect(
      chooseToolbarPlacement(
        { x: 400, y: 900, width: 500, height: 150 },
        { x: 0, y: 0, width: 1920, height: 1080 },
      ).tools,
    ).toBe("top");
  });

  it("moves actions left when there is no room on the right", () => {
    expect(
      chooseToolbarPlacement(
        { x: 1600, y: 300, width: 300, height: 300 },
        { x: 0, y: 0, width: 1920, height: 1080 },
      ).actions,
    ).toBe("left");
  });
});


describe("toolbarPosition", () => {
  const viewport = { width: 1280, height: 720 };

  it("keeps the whole toolbar inside the viewport for a bottom-right selection", () => {
    const size = { width: 620, height: 104 };
    const selection = { x: 1000, y: 500, width: 280, height: 220 };
    for (const side of ["bottom", "top"] as const) {
      const position = toolbarPosition(selection, viewport, side, size);
      expect(position.x).toBeGreaterThanOrEqual(0);
      expect(position.y).toBeGreaterThanOrEqual(0);
      expect(position.x + size.width).toBeLessThanOrEqual(viewport.width);
      expect(position.y + size.height).toBeLessThanOrEqual(viewport.height);
    }
  });

  it("sits just below or above the selection when there is room", () => {
    const size = { width: 400, height: 52 };
    const selection = { x: 100, y: 200, width: 300, height: 100 };
    expect(toolbarPosition(selection, viewport, "bottom", size)).toEqual({ x: 100, y: 310 });
    expect(toolbarPosition(selection, viewport, "top", size)).toEqual({ x: 100, y: 138 });
  });
});

describe("resizeRectFromHandle", () => {
  const initial = { x: 0, y: 0, width: 100, height: 100 };

  it("moves both edges of a corner handle", () => {
    expect(resizeRectFromHandle(initial, "nw", 10, 20, 8)).toEqual({ x: 10, y: 20, width: 90, height: 80 });
  });

  it("ignores the axis an edge handle does not own", () => {
    expect(resizeRectFromHandle(initial, "e", 15, 40, 8)).toEqual({ x: 0, y: 0, width: 115, height: 100 });
  });

  it("clamps at the minimum size rather than flipping", () => {
    expect(resizeRectFromHandle(initial, "s", 0, -400, 8)).toEqual({ x: 0, y: 0, width: 100, height: 8 });
  });
});

describe("capture menu placement", () => {
  const viewport = { width: 1280, height: 720 };
  const size = { width: 270, height: 400 };

  it("opens down and right of the pointer, and flips near the far corner", () => {
    expect(menuPosition({ x: 100, y: 100 }, size, viewport)).toEqual({ x: 100, y: 100, originX: "left", originY: "top" });
    expect(menuPosition({ x: 1200, y: 700 }, size, viewport)).toEqual({ x: 930, y: 300, originX: "right", originY: "bottom" });
  });

  it("keeps off the pointer on whichever side it opens", () => {
    expect(menuPosition({ x: 100, y: 100 }, size, viewport, 14)).toMatchObject({ x: 114, y: 114 });
    expect(menuPosition({ x: 1200, y: 700 }, size, viewport, 14)).toMatchObject({ x: 916, y: 286 });
  });

  it("stays inside the viewport when neither side has room", () => {
    expect(menuPosition({ x: 100, y: 380 }, size, viewport)).toMatchObject({ y: 8, originY: "bottom" });
    expect(keepMenuInside({ x: 50, y: 50 }, { width: 270, height: 900 }, viewport)).toEqual({ x: 50, y: 8 });
  });

  it("puts a submenu on the side with room", () => {
    const row = { width: 208, height: 200 };
    expect(submenuPosition({ x: 100, y: 100, width: 224, height: 400 }, 180, row, viewport)).toEqual({ x: 330, y: 180 });
    expect(submenuPosition({ x: 1000, y: 100, width: 224, height: 400 }, 600, row, viewport)).toEqual({ x: 786, y: 512 });
  });
});
