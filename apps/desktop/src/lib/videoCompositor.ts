import { backgroundPaint, fillBackground, paintEffects } from "../domain/scene";
import type { DeviceSettings } from "../domain/deviceSettings";
import {
  coverScreen,
  deviceArt,
  glareShape,
  outline,
  placeOnScreen,
  type DeviceArt,
  type DeviceBox,
  type DevicePoint,
} from "../domain/devices";
import { mockupLayout } from "../domain/mockups";
import type { MockupSettings } from "../domain/mockupSettings";
import { isFlatWarp, quadSize, unwarpPoint, warpOnto, warpPoint, type Quad, type Warp } from "../domain/quad";
import { containScale, overlayValue, shadowOffset, shownDevice, shownMockup, type Size } from "../domain/showcase";
import { bendsPicture } from "../domain/clickEffects";
import { cameraBlurSamples, pointOnSheet, projectSheet, tiltAmount, type SheetCorners } from "../domain/studioCamera";
import { cameraRect, type PointerShape, type VideoScene, type VideoSources } from "../domain/videoScene";
import { zoomAt, type ZoomKeyframe } from "../domain/zoomKeyframes";
import { clipToScreen, paintDeviceBack, paintDeviceFront, paintDeviceShape } from "./devicePainter";
import type { FrameEffects } from "./studioGl";

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

type Box = DeviceBox;
type Point = DevicePoint;
type Zoom = { readonly scale: number; readonly cx: number; readonly cy: number };

/**
 * The window the recording is seen through. On a mockup it is the screen laid
 * flat; `warp` turns it onto the mockup.
 */
export type VideoView = Box & {
  /** The whole recording before any zoom. Larger than the window when a screen cuts it. */
  readonly media: Box;
  readonly device: { readonly art: DeviceArt; readonly outer: Box; readonly settings: DeviceSettings } | null;
  readonly mockup: MockupPlace | null;
};

type MockupPlace = {
  readonly settings: MockupSettings;
  /** The whole mockup image. */
  readonly outer: Box;
  /** The screen's corners on the stage. */
  readonly quad: Quad;
  readonly warp: Warp;
  readonly radius: number;
};

/** Where the recording lands on the stage, with or without a device around it. */
export function videoView(scene: VideoScene, mediaSize: Size, stage: Size): VideoView {
  const mockup = shownMockup(scene.frame);
  if (mockup !== null) return mockupView(scene, mockup, mediaSize, stage);
  const settings = shownDevice(scene.frame);
  const art = settings === null ? null : deviceArt(settings, mediaSize);
  if (settings === null || art === null) {
    const box = fittedBox(scene, mediaSize, stage);
    return { ...box, media: box, device: null, mockup: null };
  }
  const fitted = fittedBox(scene, art, stage);
  // The height follows the width exactly, so the screen and its border line up.
  const outer = { ...fitted, height: (fitted.width * art.height) / art.width };
  const box = coverScreen(art, outer);
  return { ...box, media: placeOnScreen(mediaSize, box, settings), device: { art, outer, settings }, mockup: null };
}

function mockupView(scene: VideoScene, settings: MockupSettings, mediaSize: Size, stage: Size): VideoView {
  const outer = fittedBox(scene, settings, stage);
  const { quad, screen, picture, radius } = mockupLayout(settings, mediaSize, outer);
  const box = aroundCenter(quad, screen);
  return {
    ...box,
    media: { ...picture, x: box.x + picture.x, y: box.y + picture.y },
    device: null,
    mockup: { settings, outer, quad, warp: warpOnto(quad), radius },
  };
}

function aroundCenter(quad: Quad, size: Size): Box {
  const x = quad.reduce((total, point) => total + point.x, 0) / 4;
  const y = quad.reduce((total, point) => total + point.y, 0) / 4;
  return { x: x - size.width / 2, y: y - size.height / 2, width: size.width, height: size.height };
}

/** The point of the flat window that is seen at `at` on the stage, or null beyond the horizon of a steep mockup. */
export function pointInWindow(view: VideoView, at: Point): Point | null {
  if (view.mockup === null) return at;
  const share = unwarpPoint(view.mockup.warp, at);
  if (!(warpPoint(view.mockup.warp, share.x, share.y).w > 0)) return null;
  return { x: view.x + share.x * view.width, y: view.y + share.y * view.height };
}

/** Where the corners of a box in the flat window are seen on the stage. */
export function boxOnStage(view: VideoView, box: Box): readonly Point[] {
  const corners = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
    { x: box.x, y: box.y + box.height },
  ];
  const { mockup } = view;
  if (mockup === null) return corners;
  return corners.map((point) => {
    const { x, y } = warpPoint(mockup.warp, (point.x - view.x) / view.width, (point.y - view.y) / view.height);
    return { x, y };
  });
}

/** Devices and mockups crop the recording and have a set shape. */
function onScreen(view: VideoView): boolean {
  return view.device !== null || view.mockup !== null;
}

function fittedBox(scene: VideoScene, mediaSize: Size, stage: Size): Box {
  const padding = scene.scene.backgroundEnabled
    ? {
        top: scene.scene.paddingTop,
        right: scene.scene.paddingRight,
        bottom: scene.scene.paddingBottom,
        left: scene.scene.paddingLeft,
      }
    : { top: 0, right: 0, bottom: 0, left: 0 };

  const bounds: Size = {
    width: Math.max(2, stage.width - padding.left - padding.right),
    height: Math.max(2, stage.height - padding.top - padding.bottom),
  };
  const fit = containScale(mediaSize, bounds);
  const width = Math.round(mediaSize.width * fit);
  const height = Math.round(mediaSize.height * fit);
  const x = padding.left + Math.round((bounds.width - width) / 2);
  const y = padding.top + Math.round((bounds.height - height) / 2);
  return { x, y, width, height };
}

/** Stage position of a source pixel under the current zoom. */
function place(point: Point, mediaSize: Size, view: VideoView, zoom: Zoom): Point {
  const rect = mediaRect(view, zoom);
  return {
    x: rect.x + (point.x / mediaSize.width) * rect.width,
    y: rect.y + (point.y / mediaSize.height) * rect.height,
  };
}

/** Effects that follow the frame's height use its short side on a tall screen. */
function viewUnit(view: VideoView): number {
  return onScreen(view) ? Math.min(view.width, view.height) : view.height;
}

/** Everything behind the picture. An animated background follows `time`. */
export function paintBackdrop(
  context: Canvas2D,
  scene: VideoScene,
  image: CanvasImageSource | null,
  stage: Size,
  time: number,
  fx: FrameEffects | null,
): void {
  const selection = scene.scene.background;
  if (selection.kind !== "animated" || fx?.background(context, selection, stage, time) !== true) {
    fillBackground(context, backgroundPaint(selection), stage, image);
  }
  const overlay = overlayValue(scene.scene);
  if (overlay !== null) {
    context.fillStyle = overlay;
    context.fillRect(0, 0, stage.width, stage.height);
  }
  paintEffects(context, scene.scene.effects, stage);
}

/**
 * Paints one composed frame.
 *
 * This is the only renderer: the live preview draws through it at animation
 * rate and the exporter draws through it per encoded frame. Having a second
 * implementation for export is how "the export doesn't match the preview" bugs
 * happen, so there deliberately isn't one.
 *
 * `fx` adds the effects that need the graphics card. Without it, or when the
 * card is not available, each one is drawn in its plain form.
 */
export function paintFrame(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  stage: Size,
  keyframes: readonly ZoomKeyframe[],
  time: number,
  fx: FrameEffects | null = null,
): void {
  context.save();
  context.clearRect(0, 0, stage.width, stage.height);

  if (scene.scene.backgroundEnabled) paintBackdrop(context, scene, sources.background, stage, sources.backgroundTime ?? time, fx);

  const view = videoView(scene, sources.mediaSize, stage);
  const radius = Math.max(0, scene.scene.cornerRadius);
  const zoom = sources.zoom ?? (scene.zoom.enabled ? zoomAt(keyframes, time, scene.zoom.feel) : { scale: 1, cx: 0.5, cy: 0.5 });

  const tilt = tiltAmount(scene.tilt, zoom.scale);
  if (tilt <= 0.001 || !paintTilted(context, scene, sources, stage, view, radius, zoom, tilt, fx)) {
    const { device, mockup } = view;
    if (mockup === null) {
      paintShadow(context, scene, () => {
        if (device === null) roundedRect(context, view.x, view.y, view.width, view.height, radius);
        else tracePieces(context, silhouetteOnStage(device.art, device.outer));
      });
    } else {
      paintMockupShadow(context, scene, sources.mockup ?? null, mockup.outer, stage);
    }
    paintFramed(context, scene, sources, view, stage, radius, zoom, fx);
  }

  if (scene.camera.show && sources.camera !== null) {
    paintCamera(context, scene, sources.camera, stage);
  }

  if (scene.keystrokes.show && sources.keystrokes.length > 0) {
    paintKeystrokes(context, scene.keystrokes, sources.keystrokes, view.mockup === null ? view : aroundCenter(view.mockup.quad, quadSize(view.mockup.quad)), viewUnit(view));
  }

  context.restore();
}

/**
 * The shadow is painted as its own shape, because a shadow set while drawing
 * the video would also be applied to every later layer.
 */
function paintShadow(context: Canvas2D, scene: VideoScene, trace: () => void): void {
  if (scene.frame.shadow <= 0) return;
  context.save();
  castShadow(context, scene);
  context.fillStyle = "#000000";
  trace();
  context.fill();
  context.restore();
}

/** Gives everything drawn until the next restore the frame's shadow. */
/** `scale` is for a stage of another size than the look was made for. */
export function castShadow(context: Canvas2D, scene: VideoScene, away = 0, scale = 1): void {
  const offset = shadowOffset(scene.frame.shadow, 0, 0);
  context.shadowColor = `rgb(0 0 0 / ${String(Math.round(scene.frame.shadow * 0.65))}%)`;
  context.shadowBlur = (22 + scene.frame.shadow / 2 + scene.frame.shadowSpread * 0.9) * scale;
  context.shadowOffsetX = offset.x * scale + away;
  context.shadowOffsetY = offset.y * scale;
}

/** Follows the outline of the mockup image: it is drawn off the stage and only its shadow falls on it. */
function paintMockupShadow(context: Canvas2D, scene: VideoScene, image: CanvasImageSource | null, outer: Box, stage: Size): void {
  if (scene.frame.shadow <= 0 || image === null) return;
  const away = stage.width * 2;
  context.save();
  castShadow(context, scene, away);
  context.drawImage(image, outer.x - away, outer.y, outer.width, outer.height);
  context.restore();
}

/** The framed picture turned in 3D. Returns false when it has to be drawn flat. */
function paintTilted(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  stage: Size,
  view: VideoView,
  radius: number,
  zoom: Zoom,
  amount: number,
  fx: FrameEffects | null,
): boolean {
  if (fx === null) return false;
  const { mockup } = view;
  const box = mockup?.outer ?? view.device?.outer ?? view;
  // Clear pixels around the picture give the tilted edge something to blend with.
  const margin = Math.ceil(onScreen(view) ? 0 : scene.frame.borderWidth / 2) + 2;
  const outer = { x: box.x - margin, y: box.y - margin, width: box.width + margin * 2, height: box.height + margin * 2 };
  const layer = fx.layer("sheet", outer);
  if (layer === null) return false;
  layer.context.save();
  layer.context.translate(-outer.x, -outer.y);
  paintFramed(layer.context, scene, sources, view, stage, radius, zoom, fx);
  layer.context.restore();

  const corners = projectSheet(outer, scene.tilt.preset, amount);
  if (mockup !== null) {
    context.save();
    // Only the finished sheet knows the outline of the mockup.
    if (scene.frame.shadow > 0) castShadow(context, scene);
    const drawn = fx.sheet(context, layer.canvas, corners, stage);
    context.restore();
    return drawn;
  }
  const pieces = view.device === null
    ? [outline(box, [radius, radius, radius, radius])]
    : silhouetteOnStage(view.device.art, view.device.outer);
  paintShadow(context, scene, () => {
    tracePieces(context, pieces.map((piece) =>
      piece.map((point) => pointOnSheet(corners, (point.x - outer.x) / outer.width, (point.y - outer.y) / outer.height))));
  });
  if (fx.sheet(context, layer.canvas, corners, stage)) return true;
  // The card was lost in this very frame. The shadow already drawn is covered
  // by the flat picture, which is larger than the tilted one.
  return false;
}

function silhouetteOnStage(art: DeviceArt, outer: Box): readonly (readonly Point[])[] {
  const scale = outer.width / art.width;
  return art.silhouette.map((piece) => piece.map((point) => ({ x: outer.x + point.x * scale, y: outer.y + point.y * scale })));
}

/** One path for all pieces, so their shadows do not add up where they meet. */
function tracePieces(context: Canvas2D, pieces: readonly (readonly Point[])[]): void {
  context.beginPath();
  for (const piece of pieces) {
    piece.forEach((point, index) => {
      if (index === 0) context.moveTo(point.x, point.y);
      else context.lineTo(point.x, point.y);
    });
    context.closePath();
  }
}

/** The recording inside its rounded frame, device or mockup, with every effect that belongs to it. */
function paintFramed(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  view: VideoView,
  stage: Size,
  radius: number,
  zoom: Zoom,
  fx: FrameEffects | null,
): void {
  const { x, y, width, height, device, mockup } = view;
  if (mockup !== null) {
    paintMockup(context, scene, sources, view, mockup, stage, zoom, fx);
    return;
  }
  if (device !== null) paintDeviceBack(context, device.art, device.outer);
  context.save();
  if (device === null || !clipToScreen(context, device.art, device.outer)) {
    roundedRect(context, x, y, width, height, device === null ? radius : 0);
    context.clip();
  }
  paintContent(context, scene, sources, view, zoom, fx);
  const glare = device === null ? null : glareShape({ width, height }, device.settings.glare);
  if (glare !== null) {
    context.save();
    context.translate(x, y);
    paintDeviceShape(context, glare);
    context.restore();
  }
  context.restore();

  if (device !== null) {
    paintDeviceFront(context, device.art, device.outer);
  } else if (scene.frame.borderWidth > 0) {
    context.save();
    context.strokeStyle = scene.frame.borderColor;
    context.lineWidth = scene.frame.borderWidth;
    roundedRect(context, x, y, width, height, radius);
    context.stroke();
    context.restore();
  }
}

/** The recording with its effects and pointer. The caller has clipped to the window. */
function paintContent(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  view: VideoView,
  zoom: Zoom,
  fx: FrameEffects | null,
): void {
  const { x, y, width, height } = view;
  if ((view.device ?? view.mockup)?.settings.fit === "fit") {
    context.fillStyle = "#000000";
    context.fillRect(x, y, width, height);
  }

  if (sources.media !== null) {
    const media = sources.media;
    const clicks = scene.cursor.clickHighlight ? sources.clicks : [];
    const bends = bendsPicture(scene.click.effect);
    const bent = bends && clicks.length > 0 && paintWaves(context, scene, sources, media, view, zoom, clicks, fx);
    if (!bent) paintMedia(context, media, view, zoom, sources.zoomBefore ?? null);

    if (scene.effects.noise > 0 || scene.effects.vignette > 0 || scene.effects.texture > 0 || scene.effects.spotlight > 0) {
      context.save();
      context.translate(x, y);
      paintEffects(context, scene.effects, { width, height });
      context.restore();
    }

    if (scene.click.effect === "spotlight") paintSpotlight(context, scene, sources, view, zoom, clicks);
    if (scene.magnifier.show && sources.lens !== undefined && sources.lens !== null) {
      paintMagnifier(context, scene, media, place(sources.lens, sources.mediaSize, view, zoom), view, zoom, sources.cursorOpacity ?? 1);
    }
    if (!bent && scene.click.effect !== "spotlight") paintRings(context, scene, sources, view, zoom, clicks);
    if (scene.cursor.show && sources.cursor !== null) paintCursor(context, scene, sources, view, zoom, fx);
  } else {
    context.fillStyle = "#101210";
    context.fillRect(x, y, width, height);
  }
}

/** The user's mockup image with the recording turned onto its screen. */
function paintMockup(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  view: VideoView,
  mockup: MockupPlace,
  stage: Size,
  zoom: Zoom,
  fx: FrameEffects | null,
): void {
  const { outer, settings, warp, radius } = mockup;
  const image = sources.mockup ?? null;
  const paintImage = (): void => {
    if (image === null) return;
    context.save();
    // Mockups are often several times larger than the stage.
    context.imageSmoothingQuality = "high";
    context.drawImage(image, outer.x, outer.y, outer.width, outer.height);
    context.restore();
  };
  const paintScreen = (target: Canvas2D): void => {
    roundedRect(target, view.x, view.y, view.width, view.height, radius);
    target.clip();
    paintContent(target, scene, sources, view, zoom, fx);
  };

  if (settings.layer === "over") paintImage();
  const sheet = isFlatWarp(warp) ? null : screenSheet(view, mockup);
  const layer = sheet === null ? null : fx?.layer("screen", { width: sheet.box.width * sheet.density, height: sheet.box.height * sheet.density }) ?? null;
  if (sheet === null || layer === null || fx === null) {
    context.save();
    // Without perspective the sides are averaged; for a straight screen that is exact.
    const [a, b, c, d] = mockup.quad;
    const across = { x: (b.x - a.x + c.x - d.x) / 2, y: (b.y - a.y + c.y - d.y) / 2 };
    const down = { x: (d.x - a.x + c.x - b.x) / 2, y: (d.y - a.y + c.y - b.y) / 2 };
    context.translate(view.x + view.width / 2, view.y + view.height / 2);
    context.transform(across.x / view.width, across.y / view.width, down.x / view.height, down.y / view.height, 0, 0);
    context.translate(-view.x - view.width / 2, -view.y - view.height / 2);
    paintScreen(context);
    context.restore();
  } else {
    layer.context.save();
    layer.context.scale(layer.canvas.width / sheet.box.width, layer.canvas.height / sheet.box.height);
    layer.context.translate(-sheet.box.x, -sheet.box.y);
    paintScreen(layer.context);
    layer.context.restore();
    if (!fx.sheet(context, layer.canvas, sheet.corners, stage)) paintMesh(context, layer.canvas, sheet.corners);
  }
  if (settings.layer === "under") paintImage();
}

/** The flat screen with a clear edge around it, and where its corners belong. */
function screenSheet(view: VideoView, { quad, warp }: MockupPlace): { readonly box: Box; readonly density: number; readonly corners: SheetCorners } {
  const margin = 2;
  const across = margin / view.width;
  const down = margin / view.height;
  // The near side of the screen is larger than its average size.
  const [a, b, c, d] = quad;
  const longest = (one: readonly [Point, Point], two: readonly [Point, Point]): number =>
    Math.max(...[one, two].map(([from, to]) => Math.hypot(to.x - from.x, to.y - from.y)));
  const density = Math.min(2, Math.max(1, longest([a, b], [d, c]) / view.width, longest([a, d], [b, c]) / view.height));
  return {
    box: { x: view.x - margin, y: view.y - margin, width: view.width + margin * 2, height: view.height + margin * 2 },
    density,
    corners: [
      warpPoint(warp, -across, -down),
      warpPoint(warp, 1 + across, -down),
      warpPoint(warp, 1 + across, 1 + down),
      warpPoint(warp, -across, 1 + down),
    ],
  };
}

const meshSteps = 10;

/** Perspective without the graphics card: small triangles, each turned on its own. */
export function paintMesh(context: Canvas2D, source: OffscreenCanvas, corners: SheetCorners): void {
  const { width, height } = source;
  type Vertex = { readonly u: number; readonly v: number; readonly x: number; readonly y: number };
  const vertex = (column: number, row: number): Vertex => {
    const u = column / meshSteps;
    const v = row / meshSteps;
    return { u: u * width, v: v * height, ...pointOnSheet(corners, u, v) };
  };
  const triangle = (a: Vertex, b: Vertex, c: Vertex): void => {
    const area = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
    const along = (key: "x" | "y"): readonly [number, number] => [
      ((b[key] - a[key]) * (c.v - a.v) - (c[key] - a[key]) * (b.v - a.v)) / area,
      ((c[key] - a[key]) * (b.u - a.u) - (b[key] - a[key]) * (c.u - a.u)) / area,
    ];
    const [xu, xv] = along("x");
    const [yu, yv] = along("y");
    const middle = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 };
    context.save();
    context.beginPath();
    [a, b, c].forEach((point, index) => {
      // Slightly larger triangles hide the seams between them.
      const far = Math.hypot(point.x - middle.x, point.y - middle.y) || 1;
      const grown = 1 + 0.8 / far;
      const x = middle.x + (point.x - middle.x) * grown;
      const y = middle.y + (point.y - middle.y) * grown;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.closePath();
    context.clip();
    context.transform(xu, yu, xv, yv, a.x - xu * a.u - xv * a.v, a.y - yu * a.u - yv * a.v);
    context.drawImage(source, 0, 0);
    context.restore();
  };
  for (let row = 0; row < meshSteps; row += 1) {
    for (let column = 0; column < meshSteps; column += 1) {
      const a = vertex(column, row);
      const b = vertex(column + 1, row);
      const c = vertex(column + 1, row + 1);
      const d = vertex(column, row + 1);
      triangle(a, b, c);
      triangle(a, c, d);
    }
  }
}

/** Zooming means drawing a larger image and letting the clip crop it. */
function mediaRect(view: VideoView, zoom: Zoom): Box {
  const { media } = view;
  const width = media.width * zoom.scale;
  const height = media.height * zoom.scale;
  const x = view.x + view.width / 2 - width * zoom.cx;
  const y = view.y + view.height / 2 - height * zoom.cy;
  if (!onScreen(view)) return { x, y, width, height };
  // On a screen the recording can rest off centre, showing the part the user
  // kept. The camera leaves from there and never uncovers the screen.
  const toFocus = Math.min(1, Math.max(0, (zoom.scale - 1) / 0.25));
  return {
    x: alongScreen(view.x, view.width, media.x, width, x, zoom.scale, toFocus),
    y: alongScreen(view.y, view.height, media.y, height, y, zoom.scale, toFocus),
    width,
    height,
  };
}

function alongScreen(start: number, length: number, rest: number, size: number, focus: number, scale: number, toFocus: number): number {
  if (size <= length) return start + (length - size) / 2;
  const middle = start + length / 2;
  const resting = middle + (rest - middle) * scale;
  return Math.min(start, Math.max(start + length - size, resting + (focus - resting) * toFocus));
}

/** The part of the recording still visible at a zoom, as a box over the unzoomed one. */
export function visibleArea(view: VideoView, zoom: Zoom): Box {
  const rect = mediaRect(view, zoom);
  const { media } = view;
  const left = Math.max(0, (view.x - rect.x) / rect.width);
  const top = Math.max(0, (view.y - rect.y) / rect.height);
  const right = Math.min(1, (view.x + view.width - rect.x) / rect.width);
  const bottom = Math.min(1, (view.y + view.height - rect.y) / rect.height);
  return { x: media.x + left * media.width, y: media.y + top * media.height, width: (right - left) * media.width, height: (bottom - top) * media.height };
}

/** The recording at its zoom, averaged over the camera's path while it moves fast. */
function paintMedia(context: Canvas2D, media: CanvasImageSource, view: VideoView, zoom: Zoom, before: Zoom | null): void {
  const samples = before === null ? 1 : cameraBlurSamples(before, zoom, view.media);
  for (let index = 0; index < samples; index += 1) {
    const at = samples === 1 || before === null ? 1 : index / (samples - 1);
    const camera = before === null || at === 1 ? zoom : {
      scale: before.scale + (zoom.scale - before.scale) * at,
      cx: before.cx + (zoom.cx - before.cx) * at,
      cy: before.cy + (zoom.cy - before.cy) * at,
    };
    const rect = mediaRect(view, camera);
    // Each copy covers the ones below by 1/n, which leaves an even average.
    if (samples > 1) context.globalAlpha = 1 / (index + 1);
    context.drawImage(media, rect.x, rect.y, rect.width, rect.height);
  }
  if (samples > 1) context.globalAlpha = 1;
}

/** Bends the recording around each click. Returns false when it could not. */
function paintWaves(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  media: CanvasImageSource,
  box: VideoView,
  zoom: Zoom,
  clicks: VideoSources["clicks"],
  fx: FrameEffects | null,
): boolean {
  const layer = fx?.layer("media", box) ?? null;
  if (fx === null || layer === null) return false;
  const local: VideoView = {
    ...box,
    x: 0,
    y: 0,
    media: { ...box.media, x: box.media.x - box.x, y: box.media.y - box.y },
  };
  paintMedia(layer.context, media, local, zoom, sources.zoomBefore ?? null);
  return fx.waves(
    context,
    layer.canvas,
    box,
    clicks.map((click) => ({ ...place(click, sources.mediaSize, local, zoom), progress: click.progress })),
    {
      shockwave: scene.click.effect === "shockwave",
      reach: Math.min(box.width, box.height) * 0.42 * (scene.click.size / 100),
      strength: scene.click.strength / 100,
      color: scene.click.color,
    },
  );
}

/** Dims everything except a circle around the latest click. */
function paintSpotlight(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  box: VideoView,
  zoom: Zoom,
  clicks: VideoSources["clicks"],
): void {
  const click = clicks.at(-1);
  if (click === undefined) return;
  const { x, y } = place(click, sources.mediaSize, box, zoom);
  const shown = Math.min(1, click.progress / 0.18) * Math.min(1, (1 - click.progress) / 0.4);
  const radius = Math.min(box.width, box.height) * 0.2 * (scene.click.size / 100);
  const dark = Math.min(0.9, 0.55 * (scene.click.strength / 100)) * shown;
  const gradient = context.createRadialGradient(x, y, radius * 0.85, x, y, radius * 1.25);
  gradient.addColorStop(0, "rgb(0 0 0 / 0%)");
  gradient.addColorStop(1, `rgb(0 0 0 / ${(dark * 100).toFixed(1)}%)`);
  context.save();
  context.fillStyle = gradient;
  context.fillRect(box.x, box.y, box.width, box.height);
  context.restore();
}

/** Rings that grow out of the pointer, also the stand-in when bending is not possible. */
function paintRings(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  box: VideoView,
  zoom: Zoom,
  clicks: VideoSources["clicks"],
): void {
  const pointer = scene.cursor.show ? sources.cursor : null;
  if (pointer === null && !scene.click.withoutCursor) return;
  const size = pointerSize(scene, zoom) * (scene.click.size / 100);
  // A plain ring stays with the pointer; only the latest click shows one.
  const latest = clicks.at(-1);
  if (latest === undefined) return;
  const rings = scene.click.effect === "double" ? [0, 0.22] : [0];
  for (const delay of rings) {
    const progress = (latest.progress - delay) / (1 - delay);
    if (progress < 0) continue;
    const pulse = 1 - progress;
    const center = place(scene.click.effect === "ring" && pointer !== null ? pointer : latest, sources.mediaSize, box, zoom);
    context.save();
    context.globalAlpha = Math.min(1, pulse * 0.5 * (scene.click.strength / 100));
    context.strokeStyle = scene.click.color;
    context.lineWidth = 2.5;
    context.beginPath();
    context.arc(center.x, center.y, size * (1.2 + progress * 2.2), 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }
}

/** A glass lens around the pointer, showing the recording larger. */
function paintMagnifier(
  context: Canvas2D,
  scene: VideoScene,
  media: CanvasImageSource,
  at: Point,
  box: VideoView,
  zoom: Zoom,
  opacity: number,
): void {
  if (opacity <= 0) return;
  const radius = (viewUnit(box) * scene.magnifier.size) / 200;
  const rect = mediaRect(box, zoom);
  const factor = scene.magnifier.zoom;
  const circle = (r: number): void => {
    context.beginPath();
    context.arc(at.x, at.y, r, 0, Math.PI * 2);
  };
  context.save();
  context.globalAlpha = opacity;

  context.save();
  context.shadowColor = "rgb(0 0 0 / 42%)";
  context.shadowBlur = radius * 0.28;
  context.shadowOffsetY = radius * 0.09;
  context.fillStyle = "#000000";
  circle(radius);
  context.fill();
  context.restore();

  context.save();
  circle(radius);
  context.clip();
  context.drawImage(media, at.x + (rect.x - at.x) * factor, at.y + (rect.y - at.y) * factor, rect.width * factor, rect.height * factor);
  // Glass darkens and brightens near its edge.
  const edge = context.createRadialGradient(at.x, at.y, radius * 0.74, at.x, at.y, radius);
  edge.addColorStop(0, "rgb(255 255 255 / 0%)");
  edge.addColorStop(0.7, "rgb(255 255 255 / 7%)");
  edge.addColorStop(1, "rgb(12 16 24 / 26%)");
  context.fillStyle = edge;
  context.fillRect(at.x - radius, at.y - radius, radius * 2, radius * 2);
  context.restore();

  const rim = context.createLinearGradient(at.x - radius, at.y - radius, at.x + radius, at.y + radius);
  rim.addColorStop(0, "rgb(255 255 255 / 95%)");
  rim.addColorStop(0.5, "rgb(255 255 255 / 30%)");
  rim.addColorStop(1, "rgb(255 255 255 / 75%)");
  context.strokeStyle = rim;
  context.lineWidth = Math.max(1.5, radius * 0.028);
  circle(radius - context.lineWidth / 2);
  context.stroke();
  context.restore();
}

const keystrokeFont = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';

/**
 * Key labels as a centred row of pills over the recorded frame.
 *
 * Sized from the frame, not the stage, so a label covers the same share of the
 * content in a 480p GIF as in a 4K MP4. Painted after the camera so a bubble
 * in the corner never hides a shortcut.
 */
function paintKeystrokes(
  context: Canvas2D,
  settings: VideoScene["keystrokes"],
  chips: VideoSources["keystrokes"],
  media: { x: number; y: number; width: number; height: number },
  unit: number,
): void {
  const fontSize = Math.min(96, Math.max(10, unit * 0.036 * (settings.size / 100)));
  const pillHeight = fontSize * 1.9;
  const paddingX = fontSize * 0.85;
  const gap = fontSize * 0.45;
  const margin = fontSize * 1.3;

  context.save();
  context.font = `600 ${String(Math.round(fontSize))}px ${keystrokeFont}`;
  context.textBaseline = "middle";
  context.textAlign = "left";

  const widths = chips.map((chip) => context.measureText(chip.label).width + paddingX * 2);
  const rowWidth = widths.reduce((total, width) => total + width, 0) + gap * Math.max(0, chips.length - 1);
  let left = media.x + (media.width - rowWidth) / 2;
  const top = settings.position === "top" ? media.y + margin : media.y + media.height - margin - pillHeight;

  chips.forEach((chip, index) => {
    const width = widths[index] ?? 0;
    context.globalAlpha = chip.opacity;
    context.shadowColor = "rgb(0 0 0 / 35%)";
    context.shadowBlur = fontSize * 0.8;
    context.shadowOffsetY = fontSize * 0.15;
    context.fillStyle = "rgb(16 18 16 / 84%)";
    roundedRect(context, left, top, width, pillHeight, fontSize * 0.5);
    context.fill();
    context.shadowColor = "transparent";
    context.strokeStyle = "rgb(255 255 255 / 16%)";
    context.lineWidth = Math.max(1, fontSize * 0.06);
    context.stroke();
    context.fillStyle = "#f5f6f3";
    context.fillText(chip.label, left + paddingX, top + pillHeight / 2);
    left += width + gap;
  });
  context.restore();
}

function pointerSize(scene: VideoScene, zoom: Zoom): number {
  return (scene.cursor.size / 100) * 22 * Math.max(1, zoom.scale * 0.6);
}

/** A jump this long between two moments is a cut, not a fast hand. */
const longestTrail = 400;

/** Draws the smoothed pointer, in stage coordinates, following the zoom. */
function paintCursor(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  box: VideoView,
  zoom: Zoom,
  fx: FrameEffects | null,
): void {
  const { cursor, cursorBefore, mediaSize } = sources;
  const opacity = sources.cursorOpacity ?? 1;
  if (cursor === null || opacity <= 0 || mediaSize.width <= 0 || mediaSize.height <= 0) return;
  const at = place(cursor, mediaSize, box, zoom);
  const size = pointerSize(scene, zoom) * (1 - 0.16 * (scene.cursor.press ? sources.press ?? 0 : 0));
  const { shape, tint } = scene.cursor;

  context.save();
  if (opacity < 1) context.globalAlpha = opacity;
  const moved = cursorBefore !== undefined && cursorBefore !== null
    && Math.hypot(cursorBefore.x - cursor.x, cursorBefore.y - cursor.y) < longestTrail;
  const from = moved ? place(cursorBefore, mediaSize, box, zoom) : at;
  const trail = Math.hypot(at.x - from.x, at.y - from.y);
  const margin = size * 1.5 + 8;
  const left = Math.floor(Math.min(at.x, from.x) - margin);
  const top = Math.floor(Math.min(at.y, from.y) - margin);
  const layer = trail < 3 || fx === null ? null : fx.layer("pointer", {
    width: Math.abs(at.x - from.x) + margin * 2,
    height: Math.abs(at.y - from.y) + margin * 2,
  });
  if (layer === null) {
    drawPointer(context, shape, at.x, at.y, size, tint);
  } else {
    // Adding equal shares of each position is what a camera shutter does.
    const copies = Math.min(12, Math.max(3, Math.ceil(trail / 4)));
    layer.context.save();
    layer.context.globalCompositeOperation = "lighter";
    layer.context.globalAlpha = 1 / copies;
    for (let index = 0; index < copies; index += 1) {
      const along = index / (copies - 1);
      drawPointer(layer.context, shape, from.x + (at.x - from.x) * along - left, from.y + (at.y - from.y) * along - top, size, tint);
    }
    layer.context.restore();
    context.drawImage(layer.canvas, left, top);
  }
  context.restore();
}

function drawPointer(context: Canvas2D, shape: PointerShape, x: number, y: number, size: number, tint: string): void {
  if (shape === "arrow") {
    drawPointerGlyph(context, x, y, size, tint);
    return;
  }
  context.save();
  context.translate(x, y);
  context.scale(size / 22, size / 22);
  context.shadowColor = "rgb(0 0 0 / 38%)";
  context.shadowBlur = 7;
  context.fillStyle = tint;
  if (shape === "dot") {
    context.beginPath();
    context.arc(0, 0, 11, 0, Math.PI * 2);
    context.save();
    context.globalAlpha *= 0.62;
    context.fill();
    context.restore();
    context.shadowBlur = 0;
    context.strokeStyle = tint;
    context.lineWidth = 1.6;
    context.stroke();
  } else {
    // Drawn with a thick round-joined outline, which rounds every corner.
    context.beginPath();
    context.moveTo(1.6, 1.6);
    context.lineTo(17.4, 8.2);
    context.lineTo(10.2, 10.9);
    context.lineTo(7.4, 18);
    context.closePath();
    context.lineJoin = "round";
    context.strokeStyle = "rgb(0 0 0 / 62%)";
    context.lineWidth = 6;
    context.stroke();
    context.shadowBlur = 0;
    context.strokeStyle = tint;
    context.lineWidth = 3.2;
    context.stroke();
    context.fill();
  }
  context.restore();
}

/**
 * The standard arrow silhouette, drawn rather than blitted so it stays crisp
 * at any scale. Shared with the recordings list, which overlays the same
 * cursor Studio paints.
 */
export function drawPointerGlyph(
  context: Canvas2D,
  x: number,
  y: number,
  size: number,
  tint: string,
): void {
  context.save();
  context.translate(x, y);
  context.scale(size / 22, size / 22);
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(0, 20);
  context.lineTo(4.8, 15.4);
  context.lineTo(8.1, 22.4);
  context.lineTo(11.6, 20.8);
  context.lineTo(8.4, 13.9);
  context.lineTo(14.6, 13.4);
  context.closePath();
  context.fillStyle = tint;
  context.strokeStyle = "rgb(0 0 0 / 55%)";
  context.lineWidth = 1.4;
  context.shadowColor = "rgb(0 0 0 / 35%)";
  context.shadowBlur = 6;
  context.fill();
  context.shadowBlur = 0;
  context.stroke();
  context.restore();
}

function paintCamera(context: Canvas2D, scene: VideoScene, camera: CanvasImageSource, stage: Size): void {
  const rect = cameraRect(scene.camera, stage);
  context.save();
  context.shadowColor = "rgb(0 0 0 / 45%)";
  context.shadowBlur = 28;
  context.shadowOffsetY = 10;

  if (scene.camera.shape === "circle") {
    context.beginPath();
    context.arc(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width / 2, 0, Math.PI * 2);
  } else {
    roundedRect(context, rect.x, rect.y, rect.width, rect.height, scene.camera.shape === "rounded" ? rect.width * 0.18 : 0);
  }
  context.fillStyle = "#000000";
  context.fill();
  context.shadowBlur = 0;
  context.clip();

  if (scene.camera.mirrored) {
    context.translate(rect.x + rect.width, rect.y);
    context.scale(-1, 1);
    context.translate(-rect.x, -rect.y);
  }
  // The camera feed is cropped to fill its shape rather than letterboxed.
  drawCoverInto(context, camera, rect);
  context.restore();

  context.save();
  context.strokeStyle = "rgb(255 255 255 / 35%)";
  context.lineWidth = 2;
  if (scene.camera.shape === "circle") {
    context.beginPath();
    context.arc(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width / 2, 0, Math.PI * 2);
  } else {
    roundedRect(context, rect.x, rect.y, rect.width, rect.height, scene.camera.shape === "rounded" ? rect.width * 0.18 : 0);
  }
  context.stroke();
  context.restore();
}

function drawCoverInto(
  context: Canvas2D,
  image: CanvasImageSource,
  rect: { x: number; y: number; width: number; height: number },
): void {
  const source = sourceSize(image);
  if (source.width <= 0 || source.height <= 0) return;
  const scale = Math.max(rect.width / source.width, rect.height / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  context.drawImage(image, rect.x + (rect.width - width) / 2, rect.y + (rect.height - height) / 2, width, height);
}

function sourceSize(image: CanvasImageSource): Size {
  if (typeof HTMLVideoElement !== "undefined" && image instanceof HTMLVideoElement) {
    return { width: image.videoWidth, height: image.videoHeight };
  }
  if (typeof VideoFrame !== "undefined" && image instanceof VideoFrame) {
    return { width: image.displayWidth, height: image.displayHeight };
  }
  const candidate = image as { width?: number; height?: number };
  return { width: candidate.width ?? 0, height: candidate.height ?? 0 };
}

function roundedRect(
  context: Canvas2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const limit = Math.max(0, Math.min(radius, width / 2, height / 2));
  context.beginPath();
  context.moveTo(x + limit, y);
  context.lineTo(x + width - limit, y);
  context.quadraticCurveTo(x + width, y, x + width, y + limit);
  context.lineTo(x + width, y + height - limit);
  context.quadraticCurveTo(x + width, y + height, x + width - limit, y + height);
  context.lineTo(x + limit, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - limit);
  context.lineTo(x, y + limit);
  context.quadraticCurveTo(x, y, x + limit, y);
  context.closePath();
}
