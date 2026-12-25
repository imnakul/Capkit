import { describe, expect, it } from "vitest";
import { defaultDeviceSettings, deviceSettingsSchema, type DeviceSettings } from "./deviceSettings";
import {
  chooseDevice,
  coverScreen,
  deviceArt,
  deviceCatalogue,
  deviceEntry,
  deviceTurns,
  glareShape,
  outline,
  placeOnScreen,
  screenCrop,
  screenPath,
} from "./devices";
import { insetCorners, roundedPath, squirclePath } from "./squircle";

const wide = { width: 1920, height: 1080 };
const tall = { width: 1170, height: 2532 };
const settings = (patch: Partial<DeviceSettings>): DeviceSettings => ({ ...defaultDeviceSettings, ...patch });

describe("device catalogue", () => {
  it("gives every device its own id and at least one colour", () => {
    expect(new Set(deviceCatalogue.map((entry) => entry.id)).size).toBe(deviceCatalogue.length);
    for (const entry of deviceCatalogue) expect(entry.finishes.length).toBeGreaterThan(0);
  });

  it("keeps the colour when the next device has it, and picks its first otherwise", () => {
    const silver = chooseDevice("laptop", settings({ finish: "silver", glare: 30 }));
    expect(silver).toMatchObject({ id: "laptop", finish: "silver", glare: 30 });
    expect(chooseDevice("browser", silver).finish).toBe("light");
    expect(chooseDevice("phone", null).finish).toBe("black");
  });

  it("accepts a device made by a newer version but draws nothing for it", () => {
    const later = deviceSettingsSchema.parse(settings({ id: "phone-2040" }));
    expect(deviceEntry(later.id)).toBeNull();
    expect(deviceArt(later, wide)).toBeNull();
  });
});

describe("device drawing", () => {
  it.each(deviceCatalogue.map((entry) => entry.id))("draws %s with sound numbers for wide, tall and odd pictures", (id) => {
    for (const media of [wide, tall, { width: 1, height: 1 }, { width: 8000, height: 90 }, { width: 90, height: 8000 }]) {
      const art = deviceArt(settings({ id, address: "example.com" }), media);
      if (art === null) throw new Error("The device must be drawn");
      expect(art.screen.x).toBeGreaterThanOrEqual(0);
      expect(art.screen.y).toBeGreaterThanOrEqual(0);
      expect(art.screen.x + art.screen.width).toBeLessThanOrEqual(art.width);
      expect(art.screen.y + art.screen.height).toBeLessThanOrEqual(art.height);
      expect(JSON.stringify(art)).not.toMatch(/NaN|Infinity|null|undefined/);
      for (const point of art.silhouette.flat()) {
        expect(point.x).toBeGreaterThanOrEqual(-0.01);
        expect(point.x).toBeLessThanOrEqual(art.width + 0.01);
        expect(point.y).toBeGreaterThanOrEqual(-0.01);
        expect(point.y).toBeLessThanOrEqual(art.height + 0.01);
      }
    }
  });

  it("turns handhelds with the picture unless told otherwise", () => {
    for (const { id } of deviceCatalogue.filter((entry) => deviceTurns(entry.kind))) {
      expect(deviceArt(settings({ id }), wide)?.turned).toBe(true);
      expect(deviceArt(settings({ id }), tall)?.turned).toBe(false);
      expect(deviceArt(settings({ id, turn: "portrait" }), wide)?.turned).toBe(false);
      expect(deviceArt(settings({ id, turn: "landscape" }), tall)?.turned).toBe(true);
    }
    expect(deviceArt(settings({ id: "laptop", turn: "landscape" }), tall)?.turned).toBe(false);
  });

  it("swaps the sides of a turned device", () => {
    const upright = deviceArt(settings({ id: "phone", turn: "portrait" }), { width: 1000, height: 2000 });
    const turned = deviceArt(settings({ id: "phone", turn: "landscape" }), { width: 2000, height: 1000 });
    expect([turned?.width, turned?.height]).toEqual([upright?.height, upright?.width]);
    expect([turned?.screen.width, turned?.screen.height]).toEqual([upright?.screen.height, upright?.screen.width]);
  });

  it("shapes unbranded devices to the picture so little is cut", () => {
    for (const [id, media] of [["phone", tall], ["laptop", wide], ["browser", { width: 1000, height: 1400 }]] as const) {
      const art = deviceArt(settings({ id }), media);
      if (art === null) throw new Error("The device must be drawn");
      expect(screenCrop(media, art.screen).share).toBeLessThan(0.01);
    }
  });

  it("returns the same drawing for the same settings", () => {
    expect(deviceArt(settings({ id: "monitor" }), wide)).toBe(deviceArt(settings({ id: "monitor", glare: 80 }), wide));
  });

  it("shortens a long address and leaves an empty one out", () => {
    const texts = (address: string): readonly string[] =>
      (deviceArt(settings({ id: "browser", address }), wide)?.over ?? []).flatMap((shape) => (shape.type === "text" ? [shape.text] : []));
    expect(texts("  ")).toEqual([]);
    expect(texts("example.com")).toEqual(["example.com"]);
    expect(texts("a".repeat(200))[0]).toMatch(/^a+…$/);
  });
});

describe("the picture on the screen", () => {
  const screen = { x: 10, y: 20, width: 100, height: 200 };

  it("fills the screen and keeps the chosen part", () => {
    const media = { width: 400, height: 200 };
    expect(placeOnScreen(media, screen, settings({ focusX: 0 }))).toEqual({ x: 10, y: 20, width: 400, height: 200 });
    expect(placeOnScreen(media, screen, settings({ focusX: 100 })).x).toBe(-290);
    expect(screenCrop(media, screen)).toEqual({ share: 0.75, axis: "x" });
  });

  it("shows the whole picture in the middle when asked", () => {
    expect(placeOnScreen({ width: 400, height: 200 }, screen, settings({ fit: "fit", focusX: 0 }))).toEqual({ x: 10, y: 95, width: 100, height: 50 });
  });

  it("covers the screen with whole pixels", () => {
    const art = deviceArt(settings({ id: "phone" }), tall);
    if (art === null) throw new Error("The device must be drawn");
    const outer = { x: 3.3, y: 7.7, width: 211.4, height: (211.4 * art.height) / art.width };
    const box = coverScreen(art, outer);
    const scale = outer.width / art.width;
    expect(Object.values(box).every(Number.isInteger)).toBe(true);
    expect(box.x).toBeLessThanOrEqual(outer.x + art.screen.x * scale);
    expect(box.x + box.width).toBeGreaterThanOrEqual(outer.x + (art.screen.x + art.screen.width) * scale);
    expect(screenPath(art, outer.width)).toMatch(/^M.*z$/);
  });

  it("adds a reflection only when there is one", () => {
    expect(glareShape(screen, 0)).toBeNull();
    expect(glareShape(screen, 50)?.type).toBe("path");
  });
});

describe("rounded outlines", () => {
  it("draws a plain box without corners and keeps corners inside small boxes", () => {
    expect(squirclePath(1, 2, 30, 40, [0, 0, 0, 0], 0.6)).toBe("M1 2h30v40h-30z");
    expect(squirclePath(0, 0, 10, 10, [500, 500, 500, 500], 0.6)).not.toMatch(/NaN|-\d/);
    expect(roundedPath(0, 0, 10, 10, 0)).not.toContain("NaN");
    expect(insetCorners([4, 10, 0, 6], 5)).toEqual([0, 5, 0, 1]);
  });

  it("traces the outline clockwise from the top left", () => {
    expect(outline({ x: 0, y: 0, width: 10, height: 20 }, [0, 0, 0, 0])).toEqual([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 0, y: 20 }]);
  });
});
