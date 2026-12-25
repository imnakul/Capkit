import { backgroundPaint, fillBackground, paintEffects } from "../domain/scene";
import { containScale, overlayValue, shadowOffset, type Size } from "../domain/showcase";
import { bendsPicture } from "../domain/clickEffects";
import { cameraBlurSamples, pointOnSheet, projectSheet, tiltAmount, type SheetCorners } from "../domain/studioCamera";
import { cameraRect, type PointerShape, type VideoScene, type VideoSources } from "../domain/videoScene";
import { zoomAt, type ZoomKeyframe } from "../domain/zoomKeyframes";
import type { FrameEffects } from "./studioGl";

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function videoBounds(scene: VideoScene, mediaSize: Size, stage: Size): {
  x: number; y: number; width: number; height: number;
} {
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

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
type Point = { readonly x: number; readonly y: number };
type Zoom = { readonly scale: number; readonly cx: number; readonly cy: number };

/** Stage position of a source pixel under the current zoom. */
function place(point: Point, mediaSize: Size, box: Box, zoom: Zoom): Point {
  return {
    x: box.x + box.width / 2 + (point.x / mediaSize.width - zoom.cx) * box.width * zoom.scale,
    y: box.y + box.height / 2 + (point.y / mediaSize.height - zoom.cy) * box.height * zoom.scale,
  };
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

  if (scene.scene.backgroundEnabled) {
    const selection = scene.scene.background;
    if (selection.kind !== "animated" || fx?.background(context, selection, stage, sources.backgroundTime ?? time) !== true) {
      fillBackground(context, backgroundPaint(selection), stage, sources.background);
    }
    const overlay = overlayValue(scene.scene);
    if (overlay !== null) {
      context.fillStyle = overlay;
      context.fillRect(0, 0, stage.width, stage.height);
    }
    paintEffects(context, scene.scene.effects, stage);
  }

  const box = videoBounds(scene, sources.mediaSize, stage);
  const radius = Math.max(0, scene.scene.cornerRadius);
  const zoom = sources.zoom ?? (scene.zoom.enabled ? zoomAt(keyframes, time, scene.zoom.feel) : { scale: 1, cx: 0.5, cy: 0.5 });

  const tilt = tiltAmount(scene.tilt, zoom.scale);
  if (tilt <= 0.001 || !paintTilted(context, scene, sources, stage, box, radius, zoom, tilt, fx)) {
    paintShadow(context, scene, () => { roundedRect(context, box.x, box.y, box.width, box.height, radius); });
    paintFramed(context, scene, sources, box, radius, zoom, fx);
  }

  if (scene.camera.show && sources.camera !== null) {
    paintCamera(context, scene, sources.camera, stage);
  }

  if (scene.keystrokes.show && sources.keystrokes.length > 0) {
    paintKeystrokes(context, scene.keystrokes, sources.keystrokes, box);
  }

  context.restore();
}

/**
 * The shadow is painted as its own shape, because a shadow set while drawing
 * the video would also be applied to every later layer.
 */
function paintShadow(context: Canvas2D, scene: VideoScene, trace: () => void): void {
  if (scene.frame.shadow <= 0) return;
  const offset = shadowOffset(scene.frame.shadow, 0, 0);
  context.save();
  context.shadowColor = `rgb(0 0 0 / ${String(Math.round(scene.frame.shadow * 0.65))}%)`;
  context.shadowBlur = 22 + scene.frame.shadow / 2 + scene.frame.shadowSpread * 0.9;
  context.shadowOffsetX = offset.x;
  context.shadowOffsetY = offset.y;
  context.fillStyle = "#000000";
  trace();
  context.fill();
  context.restore();
}

/** The framed picture turned in 3D. Returns false when it has to be drawn flat. */
function paintTilted(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  stage: Size,
  box: Box,
  radius: number,
  zoom: Zoom,
  amount: number,
  fx: FrameEffects | null,
): boolean {
  if (fx === null) return false;
  // Clear pixels around the picture give the tilted edge something to blend with.
  const margin = Math.ceil(scene.frame.borderWidth / 2) + 2;
  const outer = { x: box.x - margin, y: box.y - margin, width: box.width + margin * 2, height: box.height + margin * 2 };
  const layer = fx.layer("sheet", outer);
  if (layer === null) return false;
  layer.context.save();
  layer.context.translate(-outer.x, -outer.y);
  paintFramed(layer.context, scene, sources, box, radius, zoom, fx);
  layer.context.restore();

  const corners = projectSheet(outer, scene.tilt.preset, amount);
  paintShadow(context, scene, () => { tracedSheet(context, corners, outer, box, radius); });
  if (fx.sheet(context, layer.canvas, corners, stage)) return true;
  // The card was lost in this very frame. The shadow already drawn is covered
  // by the flat picture, which is larger than the tilted one.
  return false;
}

/** Outline of the rounded picture as it lands on the stage. */
function tracedSheet(context: Canvas2D, corners: SheetCorners, outer: Box, box: Box, radius: number): void {
  const limit = Math.max(0, Math.min(radius, box.width / 2, box.height / 2));
  const steps = 6;
  context.beginPath();
  const arcs = [
    [box.x + limit, box.y + limit, Math.PI],
    [box.x + box.width - limit, box.y + limit, -Math.PI / 2],
    [box.x + box.width - limit, box.y + box.height - limit, 0],
    [box.x + limit, box.y + box.height - limit, Math.PI / 2],
  ] as const;
  for (const [cx, cy, from] of arcs) {
    for (let step = 0; step <= steps; step += 1) {
      const angle = from + (step / steps) * (Math.PI / 2);
      const point = pointOnSheet(
        corners,
        (cx + Math.cos(angle) * limit - outer.x) / outer.width,
        (cy + Math.sin(angle) * limit - outer.y) / outer.height,
      );
      context.lineTo(point.x, point.y);
    }
  }
  context.closePath();
}

/** The recording inside its rounded frame, with every effect that belongs to it. */
function paintFramed(
  context: Canvas2D,
  scene: VideoScene,
  sources: VideoSources,
  box: Box,
  radius: number,
  zoom: Zoom,
  fx: FrameEffects | null,
): void {
  const { x, y, width, height } = box;
  context.save();
  roundedRect(context, x, y, width, height, radius);
  context.clip();

  if (sources.media !== null) {
    const media = sources.media;
    const clicks = scene.cursor.clickHighlight ? sources.clicks : [];
    const bends = bendsPicture(scene.click.effect);
    const bent = bends && clicks.length > 0 && paintWaves(context, scene, sources, media, box, zoom, clicks, fx);
    if (!bent) paintMedia(context, media, box, zoom, sources.zoomBefore ?? null);

    if (scene.effects.noise > 0 || scene.effects.vignette > 0 || scene.effects.texture > 0 || scene.effects.spotlight > 0) {
      context.save();
      context.translate(x, y);
      paintEffects(context, scene.effects, { width, height });
      context.restore();
    }

    if (scene.click.effect === "spotlight") paintSpotlight(context, scene, sources, box, zoom, clicks);
    if (scene.magnifier.show && sources.lens !== undefined && sources.lens !== null) {
      paintMagnifier(context, scene, media, place(sources.lens, sources.mediaSize, box, zoom), box, zoom, sources.cursorOpacity ?? 1);
    }
    if (!bent && scene.click.effect !== "spotlight") paintRings(context, scene, sources, box, zoom, clicks);
    if (scene.cursor.show && sources.cursor !== null) paintCursor(context, scene, sources, box, zoom, fx);
  } else {
    context.fillStyle = "#101210";
    context.fillRect(x, y, width, height);
  }
  context.restore();

  if (scene.frame.borderWidth > 0) {
    context.save();
    context.strokeStyle = scene.frame.borderColor;
    context.lineWidth = scene.frame.borderWidth;
    roundedRect(context, x, y, width, height, radius);
    context.stroke();
    context.restore();
  }
}

/** Zooming means drawing a larger image and letting the clip crop it. */
function mediaRect(box: Box, zoom: Zoom): Box {
  const width = box.width * zoom.scale;
  const height = box.height * zoom.scale;
  return { x: box.x + box.width / 2 - width * zoom.cx, y: box.y + box.height / 2 - height * zoom.cy, width, height };
}

/** The recording at its zoom, averaged over the camera's path while it moves fast. */
function paintMedia(context: Canvas2D, media: CanvasImageSource, box: Box, zoom: Zoom, before: Zoom | null): void {
  const samples = before === null ? 1 : cameraBlurSamples(before, zoom, box);
  for (let index = 0; index < samples; index += 1) {
    const at = samples === 1 || before === null ? 1 : index / (samples - 1);
    const view = before === null || at === 1 ? zoom : {
      scale: before.scale + (zoom.scale - before.scale) * at,
      cx: before.cx + (zoom.cx - before.cx) * at,
      cy: before.cy + (zoom.cy - before.cy) * at,
    };
    const rect = mediaRect(box, view);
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
  box: Box,
  zoom: Zoom,
  clicks: VideoSources["clicks"],
  fx: FrameEffects | null,
): boolean {
  const layer = fx?.layer("media", box) ?? null;
  if (fx === null || layer === null) return false;
  const local = { x: 0, y: 0, width: box.width, height: box.height };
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
  box: Box,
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
  box: Box,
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
  box: Box,
  zoom: Zoom,
  opacity: number,
): void {
  if (opacity <= 0) return;
  const radius = (box.height * scene.magnifier.size) / 200;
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
): void {
  const fontSize = Math.min(96, Math.max(10, media.height * 0.036 * (settings.size / 100)));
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
  box: Box,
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
