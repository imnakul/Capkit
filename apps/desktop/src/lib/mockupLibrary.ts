import { isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useSyncExternalStore } from "react";
import { newMockup, replaceMockup } from "../domain/mockups";
import { mockupLibraryStorageKey, readMockupLibrary, withMockup, type MockupSettings } from "../domain/mockupSettings";
import { findScreen, type FoundScreen } from "../domain/quad";
import { supportedMediaExtensions } from "../domain/showcase";
import { decodeBackgroundImage } from "./backgroundLibrary";
import { importMediaFiles } from "./tauri";

/** Whether this session can show a mockup file. Access is granted again on every launch. */
export type MockupFile =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly url: string }
  | { readonly status: "missing" };

const loading: MockupFile = { status: "loading" };
const missing: MockupFile = { status: "missing" };
/** A screen is still found to a fraction of a percent at this size. */
const searchEdge = 1024;

const files = new Map<string, MockupFile>();
const opening = new Map<string, Promise<string>>();
const listeners = new Set<() => void>();
let library: readonly MockupSettings[] | null = null;

function changed(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return (): void => { listeners.delete(listener); };
}

/** Forgets everything held in memory, as a restart does. */
export function resetMockupLibrary(): void {
  files.clear();
  opening.clear();
  library = null;
  changed();
}

/**
 * The URL of a mockup file, asking for access once per session.
 *
 * @throws (via the promise) when the file is gone or not an image, until it is chosen again.
 */
export function openMockup(path: string): Promise<string> {
  const known = opening.get(path);
  if (known !== undefined) return known;
  const request = importMediaFiles([path]).then(([item]) => {
    if (item === undefined) throw new Error("The mockup file is not available");
    return item.url;
  });
  opening.set(path, request);
  request.then(
    (url) => { if (opening.get(path) === request) { files.set(path, { status: "ready", url }); changed(); } },
    () => { if (opening.get(path) === request) { files.set(path, missing); changed(); } },
  );
  return request;
}

/** Looks at a file again after CapKit downloaded or removed it. */
export function recheckMockup(path: string): void {
  if (!opening.delete(path)) return;
  // A failure is shown through the status.
  openMockup(path).catch(() => undefined);
}

/** For a file that opened but turned out not to be a readable image. */
export function reportMissingMockup(path: string): void {
  if (files.get(path) === missing) return;
  files.set(path, missing);
  changed();
}

export function useMockupFile(path: string | null): MockupFile | null {
  useEffect(() => {
    // A failure is shown through the status.
    if (path !== null) openMockup(path).catch(() => undefined);
  }, [path]);
  return useSyncExternalStore(subscribe, () => path === null ? null : files.get(path) ?? loading);
}

function savedMockups(): readonly MockupSettings[] {
  library ??= readMockupLibrary(window.localStorage.getItem(mockupLibraryStorageKey));
  return library;
}

export function useMockupLibrary(): readonly MockupSettings[] {
  return useSyncExternalStore(subscribe, savedMockups);
}

function saveLibrary(next: readonly MockupSettings[]): void {
  library = next;
  try { window.localStorage.setItem(mockupLibraryStorageKey, JSON.stringify(next)); }
  catch { /* A full storage only costs the list; every design keeps its own copy. */ }
  changed();
}

/** Keeps a mockup and its latest settings in the list. */
export function rememberMockup(mockup: MockupSettings): void {
  saveLibrary(withMockup(savedMockups(), mockup));
}

/** Takes a mockup off the list. The file itself is never touched. */
export function forgetMockup(path: string): void {
  saveLibrary(savedMockups().filter((entry) => entry.path !== path));
}

function searchScreen(bitmap: ImageBitmap): FoundScreen | null {
  const scale = Math.min(1, searchEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (context === null) return null;
  context.drawImage(bitmap, 0, 0, width, height);
  return findScreen(context.getImageData(0, 0, width, height).data, width, height);
}

/**
 * Looks for a see-through screen in a mockup image.
 *
 * @throws when the image cannot be read.
 */
export async function findMockupScreen(url: string): Promise<FoundScreen | null> {
  const bitmap = await decodeBackgroundImage(url);
  try { return searchScreen(bitmap); }
  finally { bitmap.close(); }
}

export type PickedMockup = {
  readonly mockup: MockupSettings;
  /** False when the user still has to say where the screen is. */
  readonly placed: boolean;
};

/**
 * Asks for a mockup image and finds its screen. `replacing` keeps the corners
 * of a mockup whose file moved. Resolves to null when the dialog is dismissed.
 *
 * @throws when the file cannot be opened as an image.
 */
export async function pickMockup(replacing: MockupSettings | null = null): Promise<PickedMockup | null> {
  if (!isTauri()) return null;
  const path = await open({
    multiple: false,
    directory: false,
    title: "Choose a mockup image",
    filters: [{ name: "Image", extensions: [...supportedMediaExtensions] }],
  });
  if (typeof path !== "string") return null;
  // The file may be back, or may have changed, since it was last opened.
  opening.delete(path);
  const bitmap = await decodeBackgroundImage(await openMockup(path));
  try {
    const screen = searchScreen(bitmap);
    const fresh = newMockup({ path, name: path.split(/[\\/]/).at(-1) ?? path, width: bitmap.width, height: bitmap.height }, screen);
    const known = replacing ?? savedMockups().find((entry) => entry.path === path);
    const mockup = known === undefined ? fresh : replaceMockup(known, fresh);
    return { mockup, placed: screen !== null || mockup !== fresh };
  } finally {
    bitmap.close();
  }
}
