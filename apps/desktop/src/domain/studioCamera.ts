import { z } from "zod";
import type { Size } from "./showcase";

/* -------------------------------------------------------------------------- */
/* Zoom feel                                                                   */
/* -------------------------------------------------------------------------- */

export const zoomFeels = ["calm", "natural", "snappy"] as const;
export type ZoomFeel = (typeof zoomFeels)[number];

type Easing = (progress: number) => number;

const quadInOut: Easing = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
const smootherstep: Easing = (p) => p * p * p * (p * (p * 6 - 15) + 10);
const expoOut: Easing = (p) => (p >= 1 ? 1 : 1 - Math.pow(2, -9 * p) * (1 - p));

export const zoomFeelSettings: Readonly<Record<ZoomFeel, {
  readonly label: string;
  /** Seconds an automatic zoom takes to arrive. */
  readonly transition: number;
  /** Seconds a zoom added by hand takes to arrive and leave. */
  readonly manualTransition: number;
  readonly ease: Easing;
}>> = {
  calm: { label: "Calm", transition: 0.9, manualTransition: 0.8, ease: smootherstep },
  natural: { label: "Natural", transition: 0.45, manualTransition: 0.35, ease: quadInOut },
  snappy: { label: "Snappy", transition: 0.32, manualTransition: 0.28, ease: expoOut },
};

/**
 * Eased progress of a camera move. Pulling out plays the same curve, so a
 * snappy zoom leaves as quickly as it arrives.
 */
export function easeZoom(feel: ZoomFeel, progress: number): number {
  return zoomFeelSettings[feel].ease(Math.min(1, Math.max(0, progress)));
}

/* -------------------------------------------------------------------------- */
/* 3D tilt                                                                     */
/* -------------------------------------------------------------------------- */

export const tiltPresets = ["none", "left", "right", "back", "corner"] as const;
export type TiltPreset = (typeof tiltPresets)[number];

export const tiltSettingsSchema = z.object({
  preset: z.enum(tiltPresets),
  /** Percent of the preset's angle. */
  strength: z.number(),
  /** Turns the picture to face the viewer while it is zoomed in. */
  flattenOnZoom: z.boolean(),
});

export type TiltSettings = z.infer<typeof tiltSettingsSchema>;

export const defaultTiltSettings: TiltSettings = { preset: "none", strength: 60, flattenOnZoom: true };

/** Degrees at full strength. */
const tiltAngles: Readonly<Record<TiltPreset, { readonly x: number; readonly y: number; readonly z: number }>> = {
  none: { x: 0, y: 0, z: 0 },
  left: { x: 5, y: 30, z: 0 },
  right: { x: 5, y: -30, z: 0 },
  back: { x: 36, y: 0, z: 0 },
  corner: { x: 26, y: -24, z: 9 },
};

export type SheetCorner = {
  /** Stage pixels. */
  readonly x: number;
  readonly y: number;
  /** Depth: greater is farther away. 1 is the plane of the stage. */
  readonly w: number;
};

/** Top left, top right, bottom right, bottom left. */
export type SheetCorners = readonly [SheetCorner, SheetCorner, SheetCorner, SheetCorner];

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/** How much of the tilt shows at a zoom level, from 1 (all) to 0 (flat). */
export function tiltAmount(settings: TiltSettings, zoomScale: number): number {
  if (settings.preset === "none" || settings.strength <= 0) return 0;
  const flat = settings.flattenOnZoom ? Math.min(1, Math.max(0, (zoomScale - 1) / 0.5)) : 0;
  return (settings.strength / 100) * (1 - flat);
}

/**
 * Turns a rectangle in 3D and returns where its corners land on the stage.
 *
 * The result is scaled back to fit the space the flat rectangle had, so a
 * tilted picture never runs off the stage or into the padding.
 */
export function projectSheet(box: Box, preset: TiltPreset, amount: number): SheetCorners {
  const angles = tiltAngles[preset];
  const radians = (degrees: number): number => (degrees * amount * Math.PI) / 180;
  const ax = radians(angles.x);
  const ay = radians(angles.y);
  const az = radians(angles.z);
  const distance = Math.max(box.width, box.height) * 1.9;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  const turn = (px: number, py: number): SheetCorner => {
    const x1 = px * Math.cos(az) - py * Math.sin(az);
    const y1 = px * Math.sin(az) + py * Math.cos(az);
    const x2 = x1 * Math.cos(ay);
    const z2 = -x1 * Math.sin(ay);
    const y3 = y1 * Math.cos(ax) - z2 * Math.sin(ax);
    const z3 = y1 * Math.sin(ax) + z2 * Math.cos(ax);
    // Leaning back moves the top edge away from the viewer.
    const w = (distance - z3) / distance;
    return { x: x2 / w, y: y3 / w, w };
  };
  const halfWidth = box.width / 2;
  const halfHeight = box.height / 2;
  const corners = [turn(-halfWidth, -halfHeight), turn(halfWidth, -halfHeight), turn(halfWidth, halfHeight), turn(-halfWidth, halfHeight)] as const;

  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const fit = Math.min(1, box.width / Math.max(1, right - left), box.height / Math.max(1, bottom - top));
  const place = (corner: SheetCorner): SheetCorner => ({
    x: cx + (corner.x - (left + right) / 2) * fit,
    y: cy + (corner.y - (top + bottom) / 2) * fit,
    w: corner.w,
  });
  return [place(corners[0]), place(corners[1]), place(corners[2]), place(corners[3])];
}

/** Where a point of the flat picture lands on the tilted sheet; u and v run 0 to 1. */
export function pointOnSheet(corners: SheetCorners, u: number, v: number): { readonly x: number; readonly y: number } {
  const [a, b, c, d] = corners;
  const weights = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v];
  let x = 0;
  let y = 0;
  let w = 0;
  [a, b, c, d].forEach((corner, index) => {
    const weight = weights[index] ?? 0;
    x += corner.x * corner.w * weight;
    y += corner.y * corner.w * weight;
    w += corner.w * weight;
  });
  return { x: x / w, y: y / w };
}

/* -------------------------------------------------------------------------- */
/* Glass magnifier                                                             */
/* -------------------------------------------------------------------------- */

export const magnifierSettingsSchema = z.object({
  show: z.boolean(),
  /** Diameter as a percentage of the picture's height. */
  size: z.number(),
  zoom: z.number(),
});

export type MagnifierSettings = z.infer<typeof magnifierSettingsSchema>;

export const defaultMagnifierSettings: MagnifierSettings = { show: false, size: 34, zoom: 1.8 };

/** Camera blur samples and how far apart they are, or 1 sample when it would not show. */
export function cameraBlurSamples(
  before: { readonly scale: number; readonly cx: number; readonly cy: number },
  now: { readonly scale: number; readonly cx: number; readonly cy: number },
  size: Size,
): number {
  // The farthest any edge travels between the two moments, in pixels.
  const travel = Math.max(
    Math.abs(before.scale * before.cx - now.scale * now.cx) * size.width,
    Math.abs(before.scale * before.cy - now.scale * now.cy) * size.height,
    Math.abs(before.scale * (1 - before.cx) - now.scale * (1 - now.cx)) * size.width,
    Math.abs(before.scale * (1 - before.cy) - now.scale * (1 - now.cy)) * size.height,
  );
  return travel < 2 ? 1 : Math.min(8, Math.max(2, Math.ceil(travel / 3)));
}
