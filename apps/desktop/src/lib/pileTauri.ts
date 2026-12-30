import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { z } from "zod";
import { asciiJson } from "./asciiJson";

const pileSchema = z.object({
  /** Grows with every change, so an update that arrives late can be ignored. */
  revision: z.number().int().nonnegative(),
  /** An open pile can be empty, waiting for its first image. */
  open: z.boolean(),
  /** Put away with its images; nothing copied joins until it is back. */
  hidden: z.boolean(),
  /** Oldest first. */
  items: z.array(
    z.object({
      id: z.string().min(1),
      path: z.string().min(1),
      previewPath: z.string().min(1),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      /** Ticked: Copy and Save act on the ticked images, or on all without any. */
      selected: z.boolean(),
      /** Parts of it are see-through, so it needs a background it stands out from. */
      clear: z.boolean(),
    }),
  ),
  canUndo: z.boolean(),
});
export type Pile = z.infer<typeof pileSchema>;
export type PileItem = Pile["items"][number];
export type PileAction = "copy" | "save" | "copy-and-save";

const openedPileSchema = z.object({ glass: z.boolean(), pile: pileSchema });
const pileViewSchema = z.object({
  /** Tells a new request from a repeated one. */
  turn: z.number().int().positive(),
  id: z.string().min(1),
  /** The tray on this screen, in CSS pixels. */
  origin: z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }),
});
export type PileView = z.infer<typeof pileViewSchema>;
const openedViewSchema = openedPileSchema.extend({ view: pileViewSchema.nullable() });
const finishedPileSchema = z.object({
  count: z.number().int().positive(),
  /** Of those, the ones that were not saved again. */
  alreadySaved: z.number().int().nonnegative(),
  pile: pileSchema,
});
export type FinishedPile = z.infer<typeof finishedPileSchema>;

const pileDrawingSchema = z.object({ name: z.string().min(1), svg: z.string() });
export type PileDrawing = z.infer<typeof pileDrawingSchema>;

const trayPositionSchema = z.object({ x: z.number().int(), y: z.number().int() });
export type TrayPosition = z.infer<typeof trayPositionSchema>;

const positionKey = "snaphub.pile.position.v1";

export async function openPile(): Promise<z.infer<typeof openedPileSchema>> {
  return openedPileSchema.parse(await invoke<unknown>("pile_open"));
}

/** Slides the tray in; resolves once it has arrived. */
export async function showPile(position: TrayPosition | null, reducedMotion: boolean): Promise<void> {
  await invoke("pile_show", { position, reducedMotion });
}

/** Opens the large view at one image. */
export async function viewPileImage(id: string): Promise<void> {
  await invoke("pile_view", { id });
}

export async function openPileView(): Promise<z.infer<typeof openedViewSchema>> {
  return openedViewSchema.parse(await invoke<unknown>("pile_view_open"));
}

export async function showPileView(turn: number): Promise<void> {
  await invoke("pile_view_show", { turn });
}

export async function closePileView(): Promise<void> {
  await invoke("pile_view_close");
}

export async function watchCopiedImages(enabled: boolean): Promise<void> {
  await invoke("pile_watch_copies", { enabled });
}

export async function selectInPile(ids: readonly string[], selected: boolean): Promise<Pile> {
  return pileSchema.parse(await invoke<unknown>("pile_select", { ids, selected }));
}

/** Adds one dropped image. The tray hears about it like any other change. */
export async function dropIntoPile(name: string, bytes: Uint8Array): Promise<void> {
  await invoke("pile_drop", bytes, { headers: { "x-capkit-name": asciiJson(name) } });
}

/** Adds a drawn SVG that was copied in File Explorer, unless the pile closed meanwhile. */
export async function addCopiedDrawing(name: string, png: Uint8Array): Promise<void> {
  await invoke("pile_drop", png, { headers: { "x-capkit-name": asciiJson(name), "x-capkit-copied": "true" } });
}

/** Hides the tray and keeps its images. */
export async function hidePile(): Promise<void> {
  await invoke("pile_hide");
}

export async function removeFromPile(id: string): Promise<Pile> {
  return pileSchema.parse(await invoke<unknown>("pile_remove", { id }));
}

/** Drags the image into another app. Resolves when the drag is over. */
export async function dragFromPile(id: string): Promise<void> {
  await invoke("pile_drag", { id });
}

export async function closePile(): Promise<Pile> {
  return pileSchema.parse(await invoke<unknown>("pile_close"));
}

export async function undoClosePile(): Promise<Pile> {
  return pileSchema.parse(await invoke<unknown>("pile_undo_close"));
}

export async function finishPile(action: PileAction, keepOpen: boolean): Promise<FinishedPile> {
  return finishedPileSchema.parse(await invoke<unknown>("pile_finish", { action, keepOpen }));
}

/** Slides the tray out and ends it, unless the pile was filled or restored meanwhile. */
export async function dismissPile(reducedMotion: boolean): Promise<void> {
  await invoke("pile_dismiss", { reducedMotion });
}

export async function listenForPileChanges(handler: (pile: Pile) => void): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  return listen<unknown>("capkit://pile-changed", (event) => {
    const parsed = pileSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}

/** Asks the large view to show an image. */
export async function listenForPileViews(handler: (view: PileView) => void): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  return listen<unknown>("capkit://pile-view", (event) => {
    const parsed = pileViewSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}

/** An SVG was copied in File Explorer. Only a page can draw it. */
export async function listenForPileDrawings(handler: (drawing: PileDrawing) => void): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  return listen<unknown>("capkit://pile-drawing", (event) => {
    const parsed = pileDrawingSchema.safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}

/** Why something copied didn't join the pile. */
export async function listenForPileNotices(handler: (message: string) => void): Promise<UnlistenFn> {
  if (!isTauri()) return () => undefined;
  return listen<unknown>("capkit://pile-notice", (event) => {
    const parsed = z.string().min(1).safeParse(event.payload);
    if (parsed.success) handler(parsed.data);
  });
}

export function pileImageUrl(item: PileItem): string {
  return convertFileSrc(item.previewPath);
}

export function pileFullImageUrl(item: PileItem): string {
  return convertFileSrc(item.path);
}

export function dragTray(): Promise<void> {
  return getCurrentWindow().startDragging();
}

export async function moveTray(dx: number, dy: number): Promise<void> {
  const tray = getCurrentWindow();
  const position = await tray.outerPosition();
  await tray.setPosition(new PhysicalPosition(position.x + dx, position.y + dy));
}

export function listenForTrayMoves(handler: (position: TrayPosition) => void): Promise<UnlistenFn> {
  return getCurrentWindow().onMoved(({ payload }) => handler({ x: payload.x, y: payload.y }));
}

export function savedTrayPosition(): TrayPosition | null {
  try {
    const parsed = trayPositionSchema.safeParse(JSON.parse(window.localStorage.getItem(positionKey) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveTrayPosition(position: TrayPosition): void {
  window.localStorage.setItem(positionKey, JSON.stringify(position));
}
