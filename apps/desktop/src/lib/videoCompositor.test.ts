import { describe, expect, it, vi, type Mock } from "vitest";
import { animatedBackground } from "../domain/animatedBackgrounds";
import { originalClickSettings, withClickEffect } from "../domain/clickEffects";
import { chooseDevice } from "../domain/devices";
import { newMockup } from "../domain/mockups";
import type { MockupSettings } from "../domain/mockupSettings";
import { defaultVideoScene, type VideoScene, type VideoSources } from "../domain/videoScene";
import type { SheetCorners } from "../domain/studioCamera";
import type { EffectLayer, FrameEffects } from "./studioGl";
import { boxOnStage, paintFrame, pointInWindow, videoView, visibleArea } from "./videoCompositor";

/**
 * A Canvas2D stand-in that records every call.
 *
 * jsdom has no real Canvas, so `paintFrame` is exercised here against a fake
 * context that implements just the methods it uses, letting the drawing
 * *logic* (what gets called, in what order, gated by which flags) be verified
 * without a browser. Real pixel output is covered by the browser-side spike
 * numbers already recorded in the decision log.
 */
function fakeContext(): CanvasRenderingContext2D {
  const calls: string[] = [];
  const gradient = { addColorStop: vi.fn() };
  const context = {
    calls,
    save: vi.fn(() => calls.push("save")),
    restore: vi.fn(() => calls.push("restore")),
    clearRect: vi.fn(() => calls.push("clearRect")),
    fillRect: vi.fn(() => calls.push("fillRect")),
    strokeRect: vi.fn(),
    beginPath: vi.fn(() => calls.push("beginPath")),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(() => calls.push("arc")),
    clip: vi.fn(() => calls.push("clip")),
    fill: vi.fn(() => calls.push("fill")),
    stroke: vi.fn(() => calls.push("stroke")),
    drawImage: vi.fn(() => calls.push("drawImage")),
    fillText: vi.fn((text: string) => calls.push(`fillText:${text}`)),
    measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
    translate: vi.fn(),
    transform: vi.fn(() => calls.push("transform")),
    scale: vi.fn(),
    rotate: vi.fn(),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => { calls.push("createRadialGradient"); return gradient; }),
    set fillStyle(value: unknown) {
      void value;
    },
    set strokeStyle(value: unknown) {
      void value;
    },
    set lineWidth(value: unknown) {
      void value;
    },
    set globalAlpha(value: unknown) {
      void value;
    },
    set shadowColor(value: unknown) {
      void value;
    },
    set shadowBlur(value: unknown) {
      void value;
    },
    set shadowOffsetX(value: unknown) {
      void value;
    },
    set shadowOffsetY(value: unknown) {
      void value;
    },
    set font(value: unknown) {
      void value;
    },
    set textBaseline(value: unknown) {
      void value;
    },
    set textAlign(value: unknown) {
      void value;
    },
  };
  return context as unknown as CanvasRenderingContext2D;
}

const stage = { width: 640, height: 360 };
const mediaSize = { width: 1920, height: 1080 };

describe("paintFrame", () => {
  it("fills the background before drawing the media", () => {
    const context = fakeContext() as unknown as { calls: string[] };
    const scene = defaultVideoScene(5);
    paintFrame(context as unknown as CanvasRenderingContext2D, scene, {
      media: null,
      mediaSize,
      background: null,
      camera: null,
      cursor: null,
      clicks: [],
      keystrokes: [],
    }, stage, [], 0);

    const fillIndex = context.calls.indexOf("fillRect");
    expect(fillIndex).toBeGreaterThanOrEqual(0);
    // The media placeholder is also a fillRect (no source yet), so the
    // ordering check is: at least one fill happens before anything is clipped.
    expect(context.calls.indexOf("clip")).toBeGreaterThan(fillIndex - 1);
  });

  it("skips the backdrop entirely when the background is disabled", () => {
    const context = fakeContext() as unknown as { calls: string[] };
    const scene = { ...defaultVideoScene(5), scene: { ...defaultVideoScene(5).scene, backgroundEnabled: false } };
    paintFrame(context as unknown as CanvasRenderingContext2D, scene, {
      media: null,
      mediaSize,
      background: null,
      camera: null,
      cursor: null,
      clicks: [],
      keystrokes: [],
    }, stage, [], 0);
    // With no background, no padding, and no media, the only fill left is the
    // placeholder rect — never more than one before the clip.
    const fillsBeforeClip = context.calls.slice(0, context.calls.indexOf("clip")).filter((c) => c === "fillRect");
    expect(fillsBeforeClip.length).toBeLessThanOrEqual(1);
  });

  it("draws the media when a source is provided", () => {
    const context = fakeContext() as unknown as { calls: string[]; drawImage: ReturnType<typeof vi.fn> };
    const scene = defaultVideoScene(5);
    const media = {} as CanvasImageSource;
    paintFrame(context as unknown as CanvasRenderingContext2D, scene, {
      media,
      mediaSize,
      background: null,
      camera: null,
      cursor: null,
      clicks: [],
      keystrokes: [],
    }, stage, [], 0);
    expect(context.calls).toContain("drawImage");
  });

  it("keeps the ring with the pointer in scenes saved before effects could be chosen", () => {
    const context = fakeContext() as unknown as { calls: string[]; arc: ReturnType<typeof vi.fn> };
    const scene = { ...defaultVideoScene(5), click: originalClickSettings, cursor: { ...defaultVideoScene(5).cursor, show: false } };
    paintFrame(context as unknown as CanvasRenderingContext2D, scene, {
      media: {} as CanvasImageSource,
      mediaSize,
      background: null,
      camera: null,
      cursor: { x: 500, y: 500 },
      clicks: [{ x: 500, y: 500, progress: 0 }],
      keystrokes: [],
    }, stage, [], 0);
    // The cursor glyph is drawn via a path (moveTo/lineTo), not arc; the click
    // ring is the only `arc` call, so hiding the cursor removes it too.
    expect(context.arc).not.toHaveBeenCalled();
  });

  it("draws the click ring only while the pulse is active", () => {
    const active = fakeContext() as unknown as { arc: ReturnType<typeof vi.fn> };
    const scene = defaultVideoScene(5);
    paintFrame(active as unknown as CanvasRenderingContext2D, scene, {
      media: {} as CanvasImageSource,
      mediaSize,
      background: null,
      camera: null,
      cursor: { x: 500, y: 500 },
      clicks: [{ x: 500, y: 500, progress: 0 }],
      keystrokes: [],
    }, stage, [], 0);
    expect(active.arc).toHaveBeenCalled();

    const idle = fakeContext() as unknown as { arc: ReturnType<typeof vi.fn> };
    paintFrame(idle as unknown as CanvasRenderingContext2D, scene, {
      media: {} as CanvasImageSource,
      mediaSize,
      background: null,
      camera: null,
      cursor: { x: 500, y: 500 },
      clicks: [],
      keystrokes: [],
    }, stage, [], 0);
    expect(idle.arc).not.toHaveBeenCalled();
  });

  it("draws the camera only when it is enabled and a source exists", () => {
    const withoutCamera = fakeContext() as unknown as { drawImage: ReturnType<typeof vi.fn> };
    const scene = { ...defaultVideoScene(5), camera: { ...defaultVideoScene(5).camera, show: true } };
    paintFrame(withoutCamera as unknown as CanvasRenderingContext2D, scene, {
      media: {} as CanvasImageSource,
      mediaSize,
      background: null,
      camera: null,
      cursor: null,
      clicks: [],
      keystrokes: [],
    }, stage, [], 0);
    // Camera enabled but no source: only the media draw happens.
    expect(withoutCamera.drawImage).toHaveBeenCalledTimes(1);

    const withCamera = fakeContext() as unknown as { drawImage: ReturnType<typeof vi.fn> };
    // `drawCoverInto` reads pixel dimensions off the source before drawing, so
    // the fake camera needs real width/height or the draw is skipped entirely.
    const cameraSource = { width: 640, height: 480 } as unknown as CanvasImageSource;
    paintFrame(withCamera as unknown as CanvasRenderingContext2D, scene, {
      media: {} as CanvasImageSource,
      mediaSize,
      background: null,
      camera: cameraSource,
      cursor: null,
      clicks: [],
      keystrokes: [],
    }, stage, [], 0);
    expect(withCamera.drawImage).toHaveBeenCalledTimes(2);
  });

  it("paints key labels only when they are shown", () => {
    const scene = defaultVideoScene(5);
    const sources = {
      media: {} as CanvasImageSource,
      mediaSize,
      background: null,
      camera: null,
      cursor: null,
      clicks: [],
      keystrokes: [
        { label: "Ctrl + C", opacity: 1 },
        { label: "Ctrl + V", opacity: 0.5 },
      ],
    };
    const shown = fakeContext() as unknown as { calls: string[] };
    paintFrame(shown as unknown as CanvasRenderingContext2D, scene, sources, stage, [], 0);
    expect(shown.calls.filter((call) => call.startsWith("fillText:"))).toEqual(["fillText:Ctrl + C", "fillText:Ctrl + V"]);

    const hidden = fakeContext() as unknown as { calls: string[] };
    paintFrame(hidden as unknown as CanvasRenderingContext2D, { ...scene, keystrokes: { ...scene.keystrokes, show: false } }, sources, stage, [], 0);
    expect(hidden.calls.some((call) => call.startsWith("fillText:"))).toBe(false);
  });

  it("never throws across the default scene, with or without sources", () => {
    const scene = defaultVideoScene(5);
    for (const sources of [
      { media: null, camera: null, cursor: null },
      { media: {} as CanvasImageSource, camera: {} as CanvasImageSource, cursor: { x: 1, y: 1 } },
    ]) {
      expect(() =>
        paintFrame(fakeContext(), scene, { ...sources, mediaSize, background: null, clicks: [{ x: 400, y: 300, progress: 0.5 }], keystrokes: [] }, stage, [], 0),
      ).not.toThrow();
    }
  });
});

describe("videoView", () => {
  const plain = defaultVideoScene(5);
  const withDevice = (id: string): VideoScene => ({ ...plain, frame: { ...plain.frame, frameEnabled: true, device: chooseDevice(id, null) } });
  const none = { scale: 1, cx: 0.5, cy: 0.5 };

  it("gives the picture the whole frame without a device", () => {
    const view = videoView(plain, mediaSize, stage);
    expect(view.device).toBeNull();
    expect(visibleArea(view, none)).toEqual({ x: view.x, y: view.y, width: view.width, height: view.height });
  });

  it("shows no device this version does not know", () => {
    expect(videoView(withDevice("phone-2040"), mediaSize, stage)).toEqual(videoView(plain, mediaSize, stage));
  });

  it("keeps the device on the stage and the picture on its screen", () => {
    for (const id of ["phone", "laptop", "monitor", "browser"]) {
      const view = videoView(withDevice(id), mediaSize, stage);
      const outer = view.device?.outer;
      if (outer === undefined) throw new Error("The device must be placed");
      expect(outer.x).toBeGreaterThanOrEqual(0);
      expect(outer.y).toBeGreaterThanOrEqual(0);
      expect(outer.x + outer.width).toBeLessThanOrEqual(stage.width);
      expect(outer.y + outer.height).toBeLessThanOrEqual(stage.height + 1);
      expect(view.width).toBeLessThanOrEqual(outer.width);
      expect(outer.width / outer.height).toBeCloseTo((view.device?.art.width ?? 0) / (view.device?.art.height ?? 1), 5);
    }
  });

  it("rests on the part of a wide recording the user kept, and never uncovers the screen", () => {
    const scene = withDevice("phone");
    const upright = { ...scene, frame: { ...scene.frame, device: { ...chooseDevice("phone", null), turn: "portrait" as const, focusX: 100 } } };
    const view = videoView(upright, mediaSize, stage);
    expect(view.media.width).toBeGreaterThan(view.width * 3);
    expect(view.media.x + view.media.width).toBeCloseTo(view.x + view.width, 5);
    const area = visibleArea(view, none);
    expect(area.x).toBeCloseTo(view.x, 5);
    expect(area.width).toBeCloseTo(view.width, 5);
    const zoomed = visibleArea(view, { scale: 2, cx: 0, cy: 0 });
    expect(zoomed.x).toBeCloseTo(view.media.x, 5);
    expect(zoomed.width).toBeCloseTo(view.width / 2, 5);
  });

  it("paints the recording once, on the screen", () => {
    const context = fakeContext() as unknown as CanvasRenderingContext2D & { calls: string[] };
    paintFrame(context, withDevice("laptop"), {
      media: {} as CanvasImageSource, mediaSize, background: null, camera: null, cursor: null, clicks: [], keystrokes: [],
    }, stage, [], 0);
    const count = (name: string): number => context.calls.filter((call) => call === name).length;
    expect(count("drawImage")).toBe(1);
    expect(count("save")).toBe(count("restore"));
  });
});

describe("paintFrame with effects", () => {
  const sources: VideoSources = {
    media: {} as CanvasImageSource, mediaSize, background: null, camera: null, cursor: null,
    clicks: [{ x: 960, y: 540, progress: 0.3 }], keystrokes: [],
  };

  const count = (context: CanvasRenderingContext2D, name: string): number =>
    (context as unknown as { calls: string[] }).calls.filter((call) => call === name).length; // fakeContext records its calls.

  function effects(works: boolean): FrameEffects & { used: string[]; waves: Mock<FrameEffects["waves"]> } {
    const used: string[] = [];
    const paint = (name: string) => (): boolean => { used.push(name); return works; };
    return {
      used,
      layer: (): EffectLayer => ({ canvas: {} as OffscreenCanvas, context: fakeContext() as unknown as OffscreenCanvasRenderingContext2D }),
      background: paint("background"),
      waves: vi.fn<FrameEffects["waves"]>(paint("waves")),
      sheet: paint("sheet"),
    };
  }

  const scene: VideoScene = {
    ...defaultVideoScene(5),
    scene: { ...defaultVideoScene(5).scene, background: animatedBackground("mesh") },
    tilt: { preset: "left", strength: 100, flattenOnZoom: true },
  };

  it("uses the moving backdrop, bent water and tilt", () => {
    const fx = effects(true);
    paintFrame(fakeContext(), scene, sources, stage, [], 0, fx);
    expect(fx.used).toEqual(["background", "waves", "sheet"]);
  });

  it("bends the picture around the place that was clicked", () => {
    const fx = effects(true);
    paintFrame(fakeContext(), { ...scene, tilt: { ...scene.tilt, preset: "none" } }, sources, stage, [], 0, fx);
    const [, , box, clicks] = fx.waves.mock.calls[0] ?? [];
    expect(clicks?.[0]?.x).toBeCloseTo((box?.width ?? 0) / 2);
    expect(clicks?.[0]?.y).toBeCloseTo((box?.height ?? 0) / 2);
  });

  it.each([["the graphics card fails", effects(false)], ["there is none", null]])("draws a flat picture with a ring when %s", (_name, fx) => {
    const context = fakeContext();
    paintFrame(context, scene, sources, stage, [], 0, fx);
    expect(count(context, "drawImage")).toBe(1);
    expect(count(context, "arc")).toBe(1);
  });

  it("faces the viewer while zoomed in", () => {
    const fx = effects(true);
    paintFrame(fakeContext(), scene, { ...sources, zoom: { scale: 2, cx: 0.5, cy: 0.5 } }, stage, [], 0, fx);
    expect(fx.used).not.toContain("sheet");
  });

  it("averages several copies while the camera moves fast, and draws one while it rests", () => {
    const flat = { ...scene, tilt: { ...scene.tilt, preset: "none" as const } };
    const still = { scale: 1, cx: 0.5, cy: 0.5 };
    const resting = fakeContext();
    paintFrame(resting, flat, { ...sources, clicks: [], zoom: still, zoomBefore: still }, stage, [], 0);
    expect(count(resting, "drawImage")).toBe(1);
    const moving = fakeContext();
    paintFrame(moving, flat, { ...sources, clicks: [], zoom: { scale: 1.6, cx: 0.4, cy: 0.5 }, zoomBefore: still }, stage, [], 0);
    expect(count(moving, "drawImage")).toBeGreaterThan(1);
  });

  it("dims around the click for a spotlight, and shows the glass only when it is on", () => {
    const flat = { ...scene, tilt: { ...scene.tilt, preset: "none" as const } };
    const spotlight = fakeContext();
    paintFrame(spotlight, { ...flat, click: withClickEffect(flat.click, "spotlight") }, sources, stage, [], 0);
    expect(count(spotlight, "createRadialGradient")).toBeGreaterThan(0);
    expect(count(spotlight, "arc")).toBe(0);
    const glass = fakeContext();
    paintFrame(glass, { ...flat, magnifier: { ...flat.magnifier, show: true } }, { ...sources, clicks: [], lens: { x: 960, y: 540 } }, stage, [], 0);
    expect(count(glass, "drawImage")).toBe(2);
  });
});

describe("a mockup of the user's own", () => {
  const media = { name: "media" } as unknown as CanvasImageSource; // Only compared, never drawn.
  const image = { name: "mockup" } as unknown as CanvasImageSource; // Only compared, never drawn.
  const sources: VideoSources = { media, mediaSize, background: null, mockup: image, camera: null, cursor: null, clicks: [], keystrokes: [] };
  const straight: MockupSettings["corners"] = [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.75, y: 0.75 }, { x: 0.25, y: 0.75 }];
  const angled: MockupSettings["corners"] = [{ x: 0.2, y: 0.2 }, { x: 0.7, y: 0.3 }, { x: 0.7, y: 0.7 }, { x: 0.2, y: 0.85 }];

  function mockupScene(patch: Partial<MockupSettings>, shadow = 0): VideoScene {
    const base = defaultVideoScene(5);
    const mockup = { ...newMockup({ path: "D:/desk.png", name: "desk.png", width: 1600, height: 900 }, null), ...patch };
    return { ...base, frame: { ...base.frame, frameEnabled: true, shadow, mockup } };
  }

  type Effects = FrameEffects & { readonly layers: string[]; readonly sheets: SheetCorners[]; readonly screen: CanvasRenderingContext2D };
  function effects(works = true): Effects {
    const layers: string[] = [];
    const sheets: SheetCorners[] = [];
    const screen = fakeContext();
    return {
      layers, sheets, screen,
      layer: (name, size): EffectLayer => {
        layers.push(name);
        return {
          canvas: { width: Math.ceil(size.width), height: Math.ceil(size.height) } as OffscreenCanvas,
          context: (name === "screen" ? screen : fakeContext()) as unknown as OffscreenCanvasRenderingContext2D,
        };
      },
      background: () => false,
      waves: () => false,
      sheet: (_target, _source, corners): boolean => { sheets.push(corners); return works; },
    };
  }

  const drawn = (context: CanvasRenderingContext2D): readonly unknown[] => vi.mocked(context).drawImage.mock.calls.map((call: unknown[]) => call[0]);
  const balanced = (context: CanvasRenderingContext2D): void => {
    const { calls } = context as unknown as { calls: string[] }; // fakeContext records its calls.
    expect(calls.filter((call) => call === "save")).toHaveLength(calls.filter((call) => call === "restore").length);
  };

  it("fits the whole mockup on the stage and fills its screen", () => {
    const view = videoView(mockupScene({ corners: straight }), mediaSize, stage);
    const outer = view.mockup?.outer;
    if (outer === undefined) throw new Error("The mockup must be placed");
    expect(outer.x).toBeGreaterThanOrEqual(0);
    expect(outer.y + outer.height).toBeLessThanOrEqual(stage.height + 1);
    expect(view.x).toBeCloseTo(outer.x + outer.width * 0.25, 5);
    expect(view.width).toBeCloseTo(outer.width / 2, 5);
    expect(view.media.width).toBeGreaterThanOrEqual(view.width - 0.001);
    expect(view.media.height).toBeGreaterThanOrEqual(view.height - 0.001);
  });

  it("maps between the stage and the angled screen in both directions", () => {
    const view = videoView(mockupScene({ corners: angled }), mediaSize, stage);
    const corners = boxOnStage(view, view);
    corners.forEach((corner, index) => {
      expect(corner.x).toBeCloseTo(view.mockup?.quad[index]?.x ?? 0, 5);
      expect(corner.y).toBeCloseTo(view.mockup?.quad[index]?.y ?? 0, 5);
    });
    const back = pointInWindow(view, corners[2] ?? { x: 0, y: 0 });
    expect(back?.x).toBeCloseTo(view.x + view.width, 4);
    expect(back?.y).toBeCloseTo(view.y + view.height, 4);
    // Far to the right the sides of the screen have met and there is no picture to point at.
    expect(pointInWindow(view, { x: 5000, y: 180 })).toBeNull();
  });

  it("puts the picture above or below the mockup", () => {
    const over = fakeContext();
    paintFrame(over, mockupScene({ corners: straight, layer: "over" }), sources, stage, [], 0);
    expect(drawn(over)).toEqual([image, media]);
    const under = fakeContext();
    paintFrame(under, mockupScene({ corners: straight, layer: "under" }), sources, stage, [], 0);
    expect(drawn(under)).toEqual([media, image]);
    balanced(under);
  });

  it("draws a straight screen directly and an angled one through the graphics card", () => {
    const flat = effects();
    paintFrame(fakeContext(), mockupScene({ corners: straight }), sources, stage, [], 0, flat);
    expect(flat.sheets).toHaveLength(0);

    const scene = mockupScene({ corners: angled });
    const fx = effects();
    const context = fakeContext();
    paintFrame(context, scene, sources, stage, [], 0, fx);
    expect(fx.layers).toContain("screen");
    expect(drawn(fx.screen)).toEqual([media]);
    expect(drawn(context)).toEqual([image]);
    const quad = videoView(scene, mediaSize, stage).mockup?.quad;
    fx.sheets[0]?.forEach((corner, index) => {
      expect(Math.hypot(corner.x - (quad?.[index]?.x ?? 0), corner.y - (quad?.[index]?.y ?? 0))).toBeLessThan(6);
      expect(corner.w).toBeGreaterThan(0);
    });
    balanced(context);
  });

  it("bends the picture in small pieces when the graphics card fails, and still shows it without one", () => {
    const context = fakeContext();
    paintFrame(context, mockupScene({ corners: angled }), sources, stage, [], 0, effects(false));
    expect(drawn(context).length).toBeGreaterThan(100);
    balanced(context);
    const plain = fakeContext();
    paintFrame(plain, mockupScene({ corners: angled }), sources, stage, [], 0, null);
    expect(drawn(plain)).toEqual([image, media]);
    // The far side is shorter, so the flat version has the average of both.
    const view = videoView(mockupScene({ corners: angled }), mediaSize, stage);
    const quad = view.mockup?.quad;
    if (quad === undefined) throw new Error("The mockup must be placed");
    const [acrossX, , , downY] = vi.mocked(plain).transform.mock.calls[0] as unknown as readonly [number, number, number, number]; // The mock keeps the plain arguments.
    expect(acrossX * view.width).toBeCloseTo((quad[1].x - quad[0].x + quad[2].x - quad[3].x) / 2, 5);
    expect(downY * view.height).toBeCloseTo((quad[3].y - quad[0].y + quad[2].y - quad[1].y) / 2, 5);
  });

  it("casts the shadow of the mockup itself, also when it is tilted", () => {
    const context = fakeContext();
    paintFrame(context, mockupScene({ corners: straight }, 60), sources, stage, [], 0);
    // Once off the stage for the shadow, once in place.
    expect(drawn(context)).toEqual([image, image, media]);
    const fx = effects();
    const tilted = fakeContext();
    paintFrame(tilted, { ...mockupScene({ corners: angled }, 60), tilt: { preset: "left", strength: 100, flattenOnZoom: true } }, sources, stage, [], 0, fx);
    expect(fx.sheets).toHaveLength(2);
    expect(drawn(tilted)).toEqual([]);
    balanced(tilted);
  });

  it("still plays while the mockup is loading", () => {
    const context = fakeContext();
    paintFrame(context, mockupScene({ corners: straight }, 60), { ...sources, mockup: null }, stage, [], 0);
    expect(drawn(context)).toEqual([media]);
  });
});
