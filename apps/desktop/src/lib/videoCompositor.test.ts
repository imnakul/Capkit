import { describe, expect, it, vi, type Mock } from "vitest";
import { animatedBackground } from "../domain/animatedBackgrounds";
import { originalClickSettings, withClickEffect } from "../domain/clickEffects";
import { chooseDevice } from "../domain/devices";
import { defaultVideoScene, type VideoScene, type VideoSources } from "../domain/videoScene";
import type { EffectLayer, FrameEffects } from "./studioGl";
import { paintFrame, videoView, visibleArea } from "./videoCompositor";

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
