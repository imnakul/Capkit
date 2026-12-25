import { placeOnScreen, screenCrop, type DeviceBox } from "./devices";
import type { MockupSettings } from "./mockupSettings";
import { quadSize, type FoundScreen, type Quad } from "./quad";
import type { Size } from "./showcase";

type MockupFile = Pick<MockupSettings, "path" | "name" | "width" | "height">;

const middle: Quad = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }];

/** A see-through screen shows the picture from behind; otherwise it lies on top until the corners are placed. */
export function newMockup(file: MockupFile, screen: FoundScreen | null): MockupSettings {
  const [a, b, c, d] = screen?.corners ?? middle;
  return {
    ...file,
    pack: null,
    corners: [a, b, c, d],
    layer: screen === null ? "over" : "under",
    radius: screen?.radius ?? 0,
    fit: "fill",
    focusX: 50,
    focusY: 0,
  };
}

/** The same mockup from another file. Its corners stay when the picture has the same shape. */
export function replaceMockup(old: MockupSettings, next: MockupSettings): MockupSettings {
  const before = old.width / old.height;
  return Math.abs(next.width / next.height - before) > before * 0.01
    ? next
    : { ...old, path: next.path, pack: next.pack, name: next.name, width: next.width, height: next.height };
}

export type MockupLayout = {
  /** The screen's corners inside `outer`. */
  readonly quad: Quad;
  /** The screen as a flat rectangle, before it is turned onto the mockup. */
  readonly screen: Size;
  /** The whole picture on that rectangle, from its top left corner. */
  readonly picture: DeviceBox;
  readonly radius: number;
};

export function mockupLayout(mockup: MockupSettings, media: Size, outer: DeviceBox): MockupLayout {
  const place = (index: 0 | 1 | 2 | 3): Quad[number] => ({
    x: outer.x + mockup.corners[index].x * outer.width,
    y: outer.y + mockup.corners[index].y * outer.height,
  });
  const quad: Quad = [place(0), place(1), place(2), place(3)];
  const seen = quadSize(quad);
  // Stretching needs no second transform: a flat screen shaped like the picture is stretched on its way to the corners.
  const area = seen.width * seen.height;
  const shape = media.width / media.height;
  const screen = mockup.fit === "stretch" ? { width: Math.sqrt(area * shape), height: Math.sqrt(area / shape) } : seen;
  const picture = placeOnScreen(media, { x: 0, y: 0, ...screen }, { ...mockup, fit: mockup.fit === "fit" ? "fit" : "fill" });
  return { quad, screen, picture, radius: (Math.min(screen.width, screen.height) * mockup.radius) / 100 };
}

/** What filling the screen would cut off the picture. */
export function mockupCrop(mockup: MockupSettings, media: Size): ReturnType<typeof screenCrop> {
  const { corners: [a, b, c, d], width, height } = mockup;
  const scale = (point: Quad[number]): Quad[number] => ({ x: point.x * width, y: point.y * height });
  return screenCrop(media, quadSize([scale(a), scale(b), scale(c), scale(d)]));
}
