import { deviceFont, screenPath, type DeviceArt, type DeviceBox, type DeviceShape } from "../domain/devices";

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const outlines = new WeakMap<DeviceShape, Path2D>();

function outlineOf(shape: DeviceShape & { readonly type: "path" }): Path2D | null {
  if (typeof Path2D === "undefined") return null;
  let path = outlines.get(shape);
  if (path === undefined) {
    path = new Path2D(shape.d);
    outlines.set(shape, path);
  }
  return path;
}

export function paintDeviceShape(context: Canvas2D, shape: DeviceShape): void {
  if (shape.type === "text") {
    context.font = `500 ${String(shape.size)}px ${deviceFont}`;
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.fillStyle = shape.color;
    context.fillText(shape.text, shape.x, shape.y);
    return;
  }
  const path = outlineOf(shape);
  if (path === null) return;
  context.save();
  context.globalAlpha *= shape.opacity;
  if (shape.fill !== undefined) {
    if (typeof shape.fill === "string") {
      context.fillStyle = shape.fill;
    } else {
      const gradient = context.createLinearGradient(0, shape.fill.from, 0, shape.fill.to);
      for (const stop of shape.fill.stops) gradient.addColorStop(stop.at, stop.color);
      context.fillStyle = gradient;
    }
    context.fill(path, shape.evenOdd ? "evenodd" : "nonzero");
  }
  if (shape.stroke !== undefined) {
    context.strokeStyle = shape.stroke.color;
    context.lineWidth = shape.stroke.width;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke(path);
  }
  context.restore();
}

function paintShapes(context: Canvas2D, art: DeviceArt, shapes: readonly DeviceShape[], outer: DeviceBox): void {
  context.save();
  context.translate(outer.x, outer.y);
  context.scale(outer.width / art.width, outer.height / art.height);
  context.translate(art.origin.x, art.origin.y);
  if (art.turned) context.rotate(-Math.PI / 2);
  for (const shape of shapes) paintDeviceShape(context, shape);
  context.restore();
}

/** The part behind the picture. */
export function paintDeviceBack(context: Canvas2D, art: DeviceArt, outer: DeviceBox): void {
  paintShapes(context, art, art.under, outer);
}

const fronts = new WeakMap<object, { readonly key: string; readonly canvas: OffscreenCanvas }>();

/**
 * The part in front of the picture.
 *
 * It is the same in every frame, so each canvas keeps a finished copy instead
 * of drawing some thirty shapes sixty times a second.
 */
export function paintDeviceFront(context: Canvas2D, art: DeviceArt, outer: DeviceBox): void {
  if (typeof OffscreenCanvas === "undefined") {
    paintShapes(context, art, art.over, outer);
    return;
  }
  const width = Math.max(1, Math.ceil(outer.width));
  const height = Math.max(1, Math.ceil(outer.height));
  const key = `${art.key}@${String(width)}x${String(height)}`;
  let front = fronts.get(context.canvas);
  if (front?.key !== key) {
    const canvas = new OffscreenCanvas(width, height);
    const target = canvas.getContext("2d");
    if (target === null) {
      paintShapes(context, art, art.over, outer);
      return;
    }
    paintShapes(target, art, art.over, { x: 0, y: 0, width: outer.width, height: outer.height });
    front = { key, canvas };
    fronts.set(context.canvas, front);
  }
  context.drawImage(front.canvas, outer.x, outer.y);
}

/** Limits drawing to the screen. Returns false when exact outlines are not available. */
export function clipToScreen(context: Canvas2D, art: DeviceArt, outer: DeviceBox): boolean {
  if (typeof Path2D === "undefined") return false;
  const scale = outer.width / art.width;
  const x = outer.x + art.screen.x * scale;
  const y = outer.y + art.screen.y * scale;
  context.translate(x, y);
  context.clip(screenClip(art, outer.width));
  context.translate(-x, -y);
  return true;
}

let lastClip: { readonly art: DeviceArt; readonly width: number; readonly path: Path2D } | null = null;

function screenClip(art: DeviceArt, width: number): Path2D {
  if (lastClip?.art !== art || lastClip.width !== width) lastClip = { art, width, path: new Path2D(screenPath(art, width)) };
  return lastClip.path;
}
