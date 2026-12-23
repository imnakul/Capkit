import type { Point, Rect } from "../domain/capture";

export const MIN_SELECTION_SIZE = 8;

export function normalizeRect(start: Point, end: Point): Rect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

export function clampRect(rect: Rect, bounds: Rect): Rect {
  const width = Math.min(rect.width, bounds.width);
  const height = Math.min(rect.height, bounds.height);
  return {
    x: Math.max(bounds.x, Math.min(rect.x, bounds.x + bounds.width - width)),
    y: Math.max(bounds.y, Math.min(rect.y, bounds.y + bounds.height - height)),
    width,
    height,
  };
}

export function containsPoint(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

export type ToolbarPlacement = {
  tools: "top" | "bottom";
  actions: "left" | "right" | "bottom";
};

export function chooseToolbarPlacement(
  selection: Rect,
  viewport: Rect,
  toolbarHeight = 52,
  actionsWidth = 164,
): ToolbarPlacement {
  const roomAbove = selection.y - viewport.y;
  const roomBelow = viewport.y + viewport.height - (selection.y + selection.height);
  const tools = roomBelow >= toolbarHeight || roomBelow >= roomAbove ? "bottom" : "top";

  const roomRight = viewport.x + viewport.width - (selection.x + selection.width);
  const roomLeft = selection.x - viewport.x;
  const actions =
    roomRight >= actionsWidth ? "right" : roomLeft >= actionsWidth ? "left" : "bottom";

  return { tools, actions };
}

export function isUsableSelection(rect: Rect): boolean {
  return rect.width >= MIN_SELECTION_SIZE && rect.height >= MIN_SELECTION_SIZE;
}


export type ToolbarSize = { width: number; height: number };

/** Positions the editing toolbar next to the selection, fully inside the viewport. */
export function toolbarPosition(
  selection: Rect,
  viewport: { width: number; height: number },
  side: "top" | "bottom",
  size: ToolbarSize,
): Point {
  const x = Math.max(16, Math.min(selection.x, viewport.width - size.width - 16));
  const y =
    side === "bottom"
      ? Math.min(viewport.height - size.height - 12, selection.y + selection.height + 10)
      : Math.max(10, selection.y - size.height - 10);
  return { x, y: Math.max(0, y) };
}

export type MenuPlacement = Point & {
  /** The menu corner nearest the pointer, so it can grow out of the click. */
  originX: "left" | "right";
  originY: "top" | "bottom";
};

const MENU_MARGIN = 8;

/**
 * Opens a menu at the pointer: down and right by default, flipped where it would leave the viewport.
 * `gap` keeps it off the pointer, for a menu that wasn't asked for.
 */
export function menuPosition(point: Point, size: ToolbarSize, viewport: ToolbarSize, gap = 0): MenuPlacement {
  const originX = point.x + gap + size.width + MENU_MARGIN > viewport.width && point.x > viewport.width / 2 ? "right" : "left";
  const originY = point.y + gap + size.height + MENU_MARGIN > viewport.height && point.y > viewport.height / 2 ? "bottom" : "top";
  const corner = {
    x: originX === "left" ? point.x + gap : point.x - gap - size.width,
    y: originY === "top" ? point.y + gap : point.y - gap - size.height,
  };
  return { ...keepMenuInside(corner, size, viewport), originX, originY };
}

/** Places a submenu beside its row, on the other side when the right one has no room. */
export function submenuPosition(
  menu: Rect,
  rowTop: number,
  size: ToolbarSize,
  viewport: ToolbarSize,
  gap = 6,
): Point {
  const right = menu.x + menu.width + gap;
  const fitsRight = right + size.width + MENU_MARGIN <= viewport.width;
  return keepMenuInside({ x: fitsRight ? right : menu.x - gap - size.width, y: rowTop }, size, viewport);
}

/** Nudges a menu back inside the viewport; one that is too big keeps its top left corner visible. */
export function keepMenuInside(corner: Point, size: ToolbarSize, viewport: ToolbarSize): Point {
  return {
    x: Math.max(MENU_MARGIN, Math.min(corner.x, viewport.width - size.width - MENU_MARGIN)),
    y: Math.max(MENU_MARGIN, Math.min(corner.y, viewport.height - size.height - MENU_MARGIN)),
  };
}

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

/**
 * Moves the edges named by `handle` by (dx, dy). Edges stop `minSize` short of
 * the opposite edge instead of flipping past it, so a drag never mirrors the
 * content it frames.
 */
export function resizeRectFromHandle(
  initial: Rect,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  minSize: number,
): Rect {
  let left = initial.x;
  let top = initial.y;
  let right = initial.x + initial.width;
  let bottom = initial.y + initial.height;
  if (handle.includes("w")) left = Math.min(left + dx, right - minSize);
  if (handle.includes("e")) right = Math.max(right + dx, left + minSize);
  if (handle.includes("n")) top = Math.min(top + dy, bottom - minSize);
  if (handle.includes("s")) bottom = Math.max(bottom + dy, top + minSize);
  return { x: left, y: top, width: right - left, height: bottom - top };
}
