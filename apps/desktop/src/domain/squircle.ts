/**
 * Continuous-curvature rounded rectangles, ported from openbezels (MIT,
 * Copyright (c) 2026 Aryan Patil). See THIRD-PARTY-NOTICES.md.
 *
 * A plain rounded rectangle jumps from straight to curved where the edge meets
 * the arc. Real devices ease into the bend, so the curvature here ramps up,
 * holds, and ramps down again. `smoothing` is the share of the corner spent
 * ramping: 0 is a circular arc.
 */

/** Top-left, top-right, bottom-right, bottom-left. */
export type Corners = readonly [number, number, number, number];

type CurvePoint = { readonly x: number; readonly y: number; readonly angle: number };
type Corner = { readonly points: readonly CurvePoint[]; readonly extent: number };
type Cubic = readonly [number, number, number, number, number, number];
type Drawn = { readonly length: number; readonly cubics: readonly Cubic[] };

const steps = 240;
const segments = 8;
const unitCorners = new Map<number, Corner>();

export function formatNumber(value: number): string {
  return String(Math.round(value * 1000) / 1000 || 0);
}

export function insetCorners(outer: Corners, gap: number): Corners {
  return [Math.max(0, outer[0] - gap), Math.max(0, outer[1] - gap), Math.max(0, outer[2] - gap), Math.max(0, outer[3] - gap)];
}

/** A corner for a radius of one, integrated from its curvature. */
function traceCorner(smoothing: number): Corner {
  const ramp = Math.min(1, Math.max(0, smoothing)) / 2;
  const area = 1 - ramp;
  const angleAt = (t: number): number => {
    const up = (u: number): number => (u < ramp ? (u * u) / (2 * ramp) : u - ramp / 2);
    return (((t <= 0.5 ? up(t) : area - up(1 - t)) / area) * Math.PI) / 2;
  };
  const points: CurvePoint[] = [{ x: 0, y: 0, angle: 0 }];
  let x = 0;
  let y = 0;
  let half = 1;
  for (let index = 0; index < steps; index += 1) {
    const middle = angleAt((index + 0.5) / steps);
    x += Math.cos(middle) / steps;
    y += Math.sin(middle) / steps;
    points.push({ x, y, angle: angleAt((index + 1) / steps) });
    if (index + 1 === steps / 2) half = y;
  }
  // Every smoothing passes through the same 45 degree point as a true circle.
  const scale = (1 - Math.SQRT1_2) / half;
  return { points: points.map((point) => ({ x: point.x * scale, y: point.y * scale, angle: point.angle })), extent: x * scale };
}

/** The smoothest corner up to `wanted` that takes no more than `limit` radii. */
function fitCorner(wanted: number, limit: number): Corner {
  let full = unitCorners.get(wanted);
  if (full === undefined) {
    full = traceCorner(wanted);
    unitCorners.set(wanted, full);
  }
  if (full.extent <= limit) return full;
  let low = 0;
  let high = wanted;
  for (let index = 0; index < 14; index += 1) {
    const middle = (low + high) / 2;
    if (traceCorner(middle).extent <= limit) low = middle;
    else high = middle;
  }
  return traceCorner(low);
}

function drawCorner(radius: number, smoothing: number, reference: number, limit: number): Drawn {
  const outer = Math.min(radius, limit);
  if (outer <= 0) return { length: 0, cubics: [] };
  // Offsetting inward past the tightest bend would fold the curve over itself.
  const base = reference > 0 ? Math.min(reference, outer) : outer;
  const gap = outer - base;
  const { points, extent } = fitCorner(smoothing, (limit - gap) / base);
  const at = (index: number): CurvePoint => {
    const point = points[Math.round((index / segments) * steps)] ?? { x: 0, y: 0, angle: 0 };
    return {
      x: point.x * base + gap * Math.sin(point.angle),
      y: point.y * base + gap * (1 - Math.cos(point.angle)),
      angle: point.angle,
    };
  };
  const cubics: Cubic[] = [];
  for (let index = 0; index < segments; index += 1) {
    const a = at(index);
    const b = at(index + 1);
    const handle = Math.hypot(b.x - a.x, b.y - a.y) / 3 / Math.cos((b.angle - a.angle) / 4) ** 2;
    cubics.push([
      a.x + handle * Math.cos(a.angle), a.y + handle * Math.sin(a.angle),
      b.x - handle * Math.cos(b.angle), b.y - handle * Math.sin(b.angle),
      b.x, b.y,
    ]);
  }
  return { length: extent * base + gap, cubics };
}

/**
 * SVG path data for the shape.
 *
 * `reference` is the radius of the contour this one runs parallel to. Contours
 * that share a reference keep an even gap all the way round.
 */
export function squirclePath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: Corners,
  smoothing: number,
  reference: Corners = radius,
): string {
  const f = formatNumber;
  if (radius.every((value) => value <= 0)) return `M${f(x)} ${f(y)}h${f(width)}v${f(height)}h${f(-width)}z`;
  const limit = Math.min(width, height) / 2;
  const corner = (index: 0 | 1 | 2 | 3): Drawn => drawCorner(radius[index], smoothing, reference[index], limit);
  const [topLeft, topRight, bottomRight, bottomLeft] = [corner(0), corner(1), corner(2), corner(3)];
  // The same corner a quarter turn at a time, clockwise from the top right.
  const placed: readonly (readonly [Drawn, number, number, number, number])[] = [
    [topRight, x + width - topRight.length, y, 1, 0],
    [bottomRight, x + width, y + height - bottomRight.length, 0, 1],
    [bottomLeft, x + bottomLeft.length, y + height, -1, 0],
    [topLeft, x, y + topLeft.length, 0, -1],
  ];
  const path = placed.map(([drawn, left, top, cos, sin], index) => {
    const turned = (px: number, py: number): string => `${f(left + px * cos - py * sin)} ${f(top + px * sin + py * cos)}`;
    const curves = drawn.cubics.map((c) => `C${turned(c[0], c[1])} ${turned(c[2], c[3])} ${turned(c[4], c[5])}`);
    return `${index === 0 ? "M" : "L"}${f(left)} ${f(top)}${curves.join("")}`;
  });
  return `${path.join("")}z`;
}

/** SVG path data for a rectangle with circular corners. */
export function roundedPath(x: number, y: number, width: number, height: number, radius: number | Corners): string {
  const f = formatNumber;
  const [tl, tr, br, bl] = typeof radius === "number" ? [radius, radius, radius, radius] : radius;
  // Corners that would meet shrink together, as they do in CSS.
  const share = Math.min(1, width / (tl + tr), width / (bl + br), height / (tl + bl), height / (tr + br));
  const [a, b, c, d] = [tl * share, tr * share, br * share, bl * share];
  const arc = (r: number, dx: number, dy: number): string => (r > 0 ? `a${f(r)} ${f(r)} 0 0 1 ${f(dx)} ${f(dy)}` : "");
  return `M${f(x + a)} ${f(y)}H${f(x + width - b)}${arc(b, b, b)}V${f(y + height - c)}${arc(c, -c, c)}H${f(x + d)}${arc(d, -d, -d)}V${f(y + a)}${arc(a, a, -a)}z`;
}
