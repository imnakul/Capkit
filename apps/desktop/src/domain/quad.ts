/*
 * A flat picture placed on a screen seen at an angle. Four corners decide the
 * whole transform (a homography), which images apply with CSS and video with
 * the graphics card.
 */

type Size = { readonly width: number; readonly height: number };

export type QuadPoint = { readonly x: number; readonly y: number };

/** Top left, top right, bottom right, bottom left of the picture. */
export type Quad = readonly [QuadPoint, QuadPoint, QuadPoint, QuadPoint];

/**
 * Maps the unit square onto four corners:
 * x = (a·u + b·v + c) / w, y = (d·u + e·v + f) / w, w = g·u + h·v + 1.
 */
export type Warp = {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly e: number;
  readonly f: number;
  readonly g: number;
  readonly h: number;
};

/** Twice the area of the triangle at each corner; all positive for a convex, unmirrored quad. */
function cornerAreas(quad: Quad): readonly number[] {
  const [a, b, c, d] = quad;
  const turn = (from: QuadPoint, at: QuadPoint, to: QuadPoint): number =>
    (at.x - from.x) * (to.y - at.y) - (at.y - from.y) * (to.x - at.x);
  return [turn(d, a, b), turn(a, b, c), turn(b, c, d), turn(c, d, a)];
}

/** Opposite corners split the quad in two triangles. */
function doubleArea(areas: readonly number[]): number {
  return (areas[0] ?? 0) + (areas[2] ?? 0);
}

/** False for corners that cross, mirror the picture or lie almost on one line. Corners are shares of the image. */
export function isUsableQuad(quad: Quad): boolean {
  const areas = cornerAreas(quad);
  const area = doubleArea(areas);
  return area >= 0.0005 && areas.every((part) => part >= area * 0.04);
}

export function warpOnto(quad: Quad): Warp {
  const [p0, p1, p2, p3] = quad;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dx2 = p3.x - p2.x;
  const dy2 = p3.y - p2.y;
  const determinant = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / determinant;
  const h = (dx1 * sy - sx * dy1) / determinant;
  return {
    a: p1.x - p0.x + g * p1.x,
    b: p3.x - p0.x + h * p3.x,
    c: p0.x,
    d: p1.y - p0.y + g * p1.y,
    e: p3.y - p0.y + h * p3.y,
    f: p0.y,
    g,
    h,
  };
}

/** Where a point of the picture lands; `w` is its depth, greater is farther away. */
export function warpPoint(warp: Warp, u: number, v: number): QuadPoint & { readonly w: number } {
  const w = warp.g * u + warp.h * v + 1;
  return { x: (warp.a * u + warp.b * v + warp.c) / w, y: (warp.d * u + warp.e * v + warp.f) / w, w };
}

/** The point of the picture that lands on `at`. */
export function unwarpPoint(warp: Warp, at: QuadPoint): QuadPoint {
  const { a, b, c, d, e, f, g, h } = warp;
  const a1 = a - g * at.x;
  const b1 = b - h * at.x;
  const a2 = d - g * at.y;
  const b2 = e - h * at.y;
  const c1 = at.x - c;
  const c2 = at.y - f;
  const determinant = a1 * b2 - b1 * a2;
  return { x: (c1 * b2 - b1 * c2) / determinant, y: (a1 * c2 - c1 * a2) / determinant };
}

/** True when opposite sides are parallel, so no perspective is needed. */
export function isFlatWarp(warp: Warp): boolean {
  return Math.abs(warp.g) < 0.0005 && Math.abs(warp.h) < 0.0005;
}

/** The same transform for an element of `size` whose transform origin is its top left corner. */
export function warpTransform(warp: Warp, size: Size): string {
  const { width, height } = size;
  const values = [
    warp.a / width, warp.d / width, 0, warp.g / width,
    warp.b / height, warp.e / height, 0, warp.h / height,
    0, 0, 1, 0,
    warp.c, warp.f, 0, 1,
  ];
  return `matrix3d(${values.map((value) => String(Number(value.toFixed(10)))).join(",")})`;
}

/** The size the picture has on average along its sides. */
export function quadSize(quad: Quad): Size {
  const [a, b, c, d] = quad;
  const length = (from: QuadPoint, to: QuadPoint): number => Math.hypot(to.x - from.x, to.y - from.y);
  return { width: (length(a, b) + length(d, c)) / 2, height: (length(a, d) + length(b, c)) / 2 };
}

/** The same screen with the picture turned a quarter to the right. */
export function turnQuad(quad: Quad): Quad {
  return [quad[1], quad[2], quad[3], quad[0]];
}

/* -------------------------------------------------------------------------- */
/* Finding a see-through screen                                                */
/* -------------------------------------------------------------------------- */

export type FoundScreen = {
  /** Shares of the image. */
  readonly corners: Quad;
  /** Percent of the screen's short side, 0 to 50. */
  readonly radius: number;
};

/** A hole smaller than this share of the image is a gap in the drawing, not a screen. */
const smallestScreen = 0.01;

/**
 * Finds the largest see-through area that does not reach the edge of the image.
 * `pixels` is RGBA. Returns null when there is none or it has no four sides.
 */
export function findScreen(pixels: Uint8ClampedArray, width: number, height: number): FoundScreen | null {
  const labels = labelHoles(pixels, width, height);
  if (labels === null) return null;
  const { map, hole, area } = labels;
  if (area < width * height * smallestScreen) return null;

  const edge: QuadPoint[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let left = -1;
    let right = -1;
    for (let x = 0; x < width; x += 1) {
      if (map[row + x] !== hole) continue;
      if (left < 0) left = x;
      right = x;
    }
    if (left < 0) continue;
    edge.push({ x: left, y }, { x: left, y: y + 1 }, { x: right + 1, y }, { x: right + 1, y: y + 1 });
  }
  const quad = fourSides(convexHull(edge));
  if (quad === null) return null;
  const corners = quad.map((point) => ({ x: point.x / width, y: point.y / height })) as unknown as Quad; // map keeps the four entries
  if (!isUsableQuad(corners) || corners.some((point) => Math.abs(point.x - 0.5) > 0.55 || Math.abs(point.y - 0.5) > 0.55)) return null;
  // A ring, a letter or a plant fills its four sides far less than a screen does.
  if (area < doubleArea(cornerAreas(quad)) * 0.5 * 0.7) return null;
  return { corners, radius: holeRadius(quad, (x, y) => x >= 0 && y >= 0 && x < width && y < height && map[Math.floor(y) * width + Math.floor(x)] === hole) };
}

/** Numbers every see-through area. The ones reaching the edge are outside the mockup. */
function labelHoles(pixels: Uint8ClampedArray, width: number, height: number): { map: Int32Array; hole: number; area: number } | null {
  const map = new Int32Array(width * height);
  const stack: number[] = [];
  const open = (index: number): boolean => map[index] === 0 && (pixels[index * 4 + 3] ?? 255) < 128;
  const flood = (start: number, label: number): number => {
    let count = 0;
    map[start] = label;
    stack.push(start);
    for (let index = stack.pop(); index !== undefined; index = stack.pop()) {
      count += 1;
      const x = index % width;
      const neighbours = [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index - width, index + width];
      for (const next of neighbours) {
        if (next < 0 || next >= map.length || !open(next)) continue;
        map[next] = label;
        stack.push(next);
      }
    }
    return count;
  };

  for (let x = 0; x < width; x += 1) {
    for (const index of [x, (height - 1) * width + x]) if (open(index)) flood(index, -1);
  }
  for (let y = 0; y < height; y += 1) {
    for (const index of [y * width, y * width + width - 1]) if (open(index)) flood(index, -1);
  }
  let hole = 0;
  let area = 0;
  let label = 0;
  for (let index = 0; index < map.length; index += 1) {
    if (!open(index)) continue;
    label += 1;
    const count = flood(index, label);
    if (count > area) { hole = label; area = count; }
  }
  return hole === 0 ? null : { map, hole, area };
}

/** Clockwise on screen, where y points down. */
function convexHull(points: readonly QuadPoint[]): readonly QuadPoint[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (ordered: readonly QuadPoint[]): QuadPoint[] => {
    const chain: QuadPoint[] = [];
    for (const point of ordered) {
      for (let last = chain.at(-1), before = chain.at(-2); last !== undefined && before !== undefined; last = chain.at(-1), before = chain.at(-2)) {
        if ((last.x - before.x) * (point.y - before.y) - (last.y - before.y) * (point.x - before.x) > 0) break;
        chain.pop();
      }
      chain.push(point);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/**
 * Drops the side that matters least until four are left, extending its
 * neighbours until they meet. Rounded corners disappear into the corner the
 * straight sides point at.
 */
function fourSides(hull: readonly QuadPoint[]): Quad | null {
  const points = [...hull];
  while (points.length > 4) {
    let best: { index: number; corner: QuadPoint; cost: number } | null = null;
    const at = (index: number): QuadPoint => points[(index + points.length) % points.length] ?? { x: 0, y: 0 };
    for (let index = 0; index < points.length; index += 1) {
      const before = at(index - 1);
      const from = at(index);
      const to = at(index + 1);
      const after = at(index + 2);
      const d1 = { x: from.x - before.x, y: from.y - before.y };
      const d2 = { x: to.x - after.x, y: to.y - after.y };
      const cross = d1.x * d2.y - d1.y * d2.x;
      if (cross >= 0) continue;
      const along = ((to.x - from.x) * d2.y - (to.y - from.y) * d2.x) / cross;
      const corner = { x: from.x + d1.x * along, y: from.y + d1.y * along };
      const cost = Math.abs((to.x - from.x) * (corner.y - from.y) - (to.y - from.y) * (corner.x - from.x));
      if (along >= 0 && (best === null || cost < best.cost)) best = { index, corner, cost };
    }
    if (best === null) return null;
    const next = (best.index + 1) % points.length;
    points[best.index] = best.corner;
    points.splice(next, 1);
  }
  const [a, b, c, d] = points;
  if (a === undefined || b === undefined || c === undefined || d === undefined) return null;
  const corners = [a, b, c, d];
  const first = corners.reduce((lowest, point, index) => {
    const current = corners[lowest] ?? a;
    return point.x + point.y < current.x + current.y ? index : lowest;
  }, 0);
  const from = (offset: number): QuadPoint => corners[(first + offset) % 4] ?? a;
  return [from(0), from(1), from(2), from(3)];
}

/** Reads how round the corners are from where the diagonal enters the hole. */
function holeRadius(quad: Quad, inside: (x: number, y: number) => boolean): number {
  const size = quadSize(quad);
  const short = Math.min(size.width, size.height);
  const warp = warpOnto(quad);
  const starts = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  const distances = starts.map(([u, v]) => {
    for (let step = 0.5; step < short * 0.2; step += 0.5) {
      const across = step / size.width;
      const down = step / size.height;
      const point = warpPoint(warp, u === 0 ? across : 1 - across, v === 0 ? down : 1 - down);
      if (inside(point.x, point.y)) return step;
    }
    return short * 0.2;
  });
  // The first pixel or two are the edge itself. Rounding down keeps the picture
  // under the frame instead of leaving a gap inside it.
  const inset = Math.max(0, Math.min(...distances) - 1.5);
  return Math.min(50, Math.floor((inset / (1 - Math.SQRT1_2) / short) * 100));
}
