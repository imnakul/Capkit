import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { z } from "zod";

const pileSchema = z.object({
  /** Grows with every change, so an update that arrives late can be ignored. */
  revision: z.number().int().nonnegative(),
  /** An open pile can be empty, waiting for its first image. */
  open: z.boolean(),
  /** Oldest first. */
  items: z.array(
    z.object({
      id: z.string().min(1),
      path: z.string().min(1),
      previewPath: z.string().min(1),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    }),
  ),
  canUndo: z.boolean(),
});
export type Pile = z.infer<typeof pileSchema>;
export type PileItem = Pile["items"][number];
export type PileAction = "copy" | "save" | "copy-and-save";

const openedPileSchema = z.object({ glass: z.boolean(), pile: pileSchema });
const finishedPileSchema = z.object({ count: z.number().int().positive(), pile: pileSchema });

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

/** Opens one image large, over the whole screen. */
export async function viewPileImage(id: string): Promise<void> {
  await invoke("pile_view", { id });
}

export async function openPileView(): Promise<z.infer<typeof openedPileSchema>> {
  return openedPileSchema.parse(await invoke<unknown>("pile_view_open"));
}

export async function showPileView(): Promise<void> {
  await invoke("pile_view_show");
}

export async function closePileView(): Promise<void> {
  await invoke("pile_view_close");
}

export async function watchCopiedImages(enabled: boolean): Promise<void> {
  await invoke("pile_watch_copies", { enabled });
}

export async function removeFromPile(id: string): Promise<Pile> {
  return pileSchema.parse(await invoke<unknown>("pile_remove", { id }));
}

/** Starts a native drag, so the image can be dropped into another app. */
export async function dragFromPile(id: string): Promise<void> {
  await invoke("pile_drag", { id });
}

export async function closePile(): Promise<Pile> {
  return pileSchema.parse(await invoke<unknown>("pile_close"));
}

export async function undoClosePile(): Promise<Pile> {
  return pileSchema.parse(await invoke<unknown>("pile_undo_close"));
}

export async function finishPile(action: PileAction): Promise<z.infer<typeof finishedPileSchema>> {
  return finishedPileSchema.parse(await invoke<unknown>("pile_finish", { action }));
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
