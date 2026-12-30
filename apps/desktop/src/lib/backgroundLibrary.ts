import { isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import {
  showcaseLibrarySchema,
  showcaseLibraryStorageKey,
  supportedMediaExtensions,
  type MediaItem,
  type ShowcaseLibrary,
} from "../domain/showcase";
import { pictureBitmap } from "./svgPicture";
import { importMediaFiles, listFolderImages } from "./tauri";

/**
 * Longest edge a decoded backdrop keeps. Larger photos are downscaled once at
 * decode time so the preview does not resample a 24 MP image on every frame;
 * 3840 still covers a 4K export without visible softening.
 */
export const BACKGROUND_MAX_EDGE = 3840;

function readStoredLibrary(storage: Storage): ShowcaseLibrary {
  const raw = storage.getItem(showcaseLibraryStorageKey);
  if (raw === null) return { folders: [], images: [] };
  try {
    const parsed = showcaseLibrarySchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : { folders: [], images: [] };
  } catch {
    return { folders: [], images: [] };
  }
}

/**
 * Re-registers the background images shared with Showcase and returns them with
 * this session's asset URLs. Files that were moved or deleted are skipped one by
 * one, so a single stale entry never hides the rest of the library.
 *
 * `extraPaths` lets the caller restore an image its saved project still points
 * at, even when it is no longer in the shared library.
 */
export async function loadBackgroundLibrary(storage: Storage, extraPaths: readonly string[] = []): Promise<readonly MediaItem[]> {
  if (!isTauri()) return [];
  const library = readStoredLibrary(storage);
  const paths = [...new Set([...library.images, ...extraPaths])];
  const [imported, folders] = await Promise.all([
    Promise.allSettled(paths.map((path) => importMediaFiles([path]))),
    Promise.allSettled(library.folders.map((path) => listFolderImages(path))),
  ]);
  const items = [
    ...imported.flatMap((result) => result.status === "fulfilled" ? result.value : []),
    ...folders.flatMap((result) => result.status === "fulfilled" ? result.value.images : []),
  ];
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.path)) return false;
    seen.add(item.path);
    return true;
  });
}

/** Adds an image to the library Showcase and Studio share, newest first. */
export function rememberBackgroundImage(storage: Storage, path: string): void {
  const library = readStoredLibrary(storage);
  const next: ShowcaseLibrary = { folders: library.folders, images: [path, ...library.images.filter((entry) => entry !== path)] };
  storage.setItem(showcaseLibraryStorageKey, JSON.stringify(next));
}

/**
 * Opens the system picker for one image and grants the webview access to it.
 * Resolves to null when the dialog is dismissed or outside the desktop shell.
 *
 * @throws when the backend rejects the file (unsupported or unreadable).
 */
export async function pickBackgroundImage(): Promise<MediaItem | null> {
  if (!isTauri()) return null;
  const selected = await open({
    multiple: false,
    directory: false,
    title: "Choose a background image",
    filters: [{ name: "Image", extensions: [...supportedMediaExtensions] }],
  });
  if (typeof selected !== "string") return null;
  const [item] = await importMediaFiles([selected]);
  return item ?? null;
}

/**
 * Decodes a backdrop into a bitmap the compositor can paint on any canvas.
 *
 * The bytes are fetched rather than drawn from an `<img>`: an asset-protocol
 * image taints the canvas, and a tainted canvas cannot feed the video encoder.
 * A fetched blob stays readable once decoded.
 *
 * @throws when the file is missing or is not a decodable image.
 */
export async function decodeBackgroundImage(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Background image request failed (${String(response.status)})`);
  const bitmap = await pictureBitmap(await response.blob(), url);
  const scale = Math.min(1, BACKGROUND_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  if (scale >= 1) return bitmap;
  try {
    return await createImageBitmap(bitmap, {
      resizeWidth: Math.max(1, Math.round(bitmap.width * scale)),
      resizeHeight: Math.max(1, Math.round(bitmap.height * scale)),
      resizeQuality: "high",
    });
  } finally {
    bitmap.close();
  }
}
