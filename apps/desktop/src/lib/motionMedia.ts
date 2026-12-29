import { open } from "@tauri-apps/plugin-dialog";
import { isTauri } from "@tauri-apps/api/core";
import type { SavedCapture } from "../domain/capture";
import { newId, newShot, shotLength, type MotionMedia, type MotionProject, type MotionStyle, type Shot } from "../domain/motionProject";
import type { RecordingArtifacts } from "../domain/recording";
import { showcasePresetSchema, showcasePresetStorageKey, supportedMediaExtensions, type ImageSettings, type MediaItem } from "../domain/showcase";
import { readStudioProject, type StudioProject } from "../domain/studioProject";
import { addToRecordingLibrary } from "./recordingLibrary";
import { importStudioVideo } from "./recordingTauri";
import { importMediaFiles } from "./tauri";

/** Pictures and videos on their way into Motion, with the styling they had in Studio. */
export type MotionSeed = {
  readonly id: string;
  readonly name: string;
  readonly media: readonly [MotionMedia, ...MotionMedia[]];
  readonly style: MotionStyle | null;
  readonly origin: MotionProject["origin"];
  /** One shot for each clip of a Studio video, or null when there was nothing to take over. */
  readonly shots: readonly Shot[] | null;
};

/** Reads a Studio design at the moment it is asked for. Null when nothing is open. */
export type ReadDesign = () => MotionSeed | null | Promise<MotionSeed | null>;

type Pixels = { readonly width: number; readonly height: number };

function measure(url: string): Promise<Pixels> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = (): void => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = (): void => reject(new Error("That picture could not be read."));
    image.src = url;
  });
}

async function pictureFrom(item: MediaItem, edits: ImageSettings | null = null): Promise<MotionMedia> {
  const { width, height } = await measure(item.url);
  if (width < 1 || height < 1) throw new Error(`“${item.fileName}” has no size of its own, so it can’t be used here.`);
  return { kind: "image", id: newId(), path: item.path, name: item.fileName, width, height, edits };
}

export function recordingMedia(recording: RecordingArtifacts): MotionMedia {
  const name = recording.videoPath.split(/[\\/]/).at(-1) ?? "Recording";
  return { kind: "video", id: newId(), name, recording };
}

function isVideo(path: string): boolean {
  return path.toLowerCase().endsWith(".mp4");
}

/** Reads files from anywhere on this computer. The originals are never changed. */
export async function openMotionFiles(paths: readonly string[]): Promise<readonly MotionMedia[]> {
  const media: MotionMedia[] = [];
  for (const path of paths) {
    if (isVideo(path)) {
      const recording = await importStudioVideo(path);
      addToRecordingLibrary(recording);
      media.push(recordingMedia(recording));
    } else {
      for (const item of await importMediaFiles([path])) media.push(await pictureFrom(item));
    }
  }
  return media;
}

/** Asks for pictures and videos. Empty when the dialog was closed. */
export async function pickMotionMedia(multiple = true): Promise<readonly MotionMedia[]> {
  if (!isTauri()) return [];
  const chosen = await open({
    multiple,
    directory: false,
    title: multiple ? "Choose pictures and videos" : "Choose a picture or video",
    filters: [{ name: "Pictures and MP4 videos", extensions: [...supportedMediaExtensions, "mp4"] }],
  });
  if (chosen === null) return [];
  return openMotionFiles(Array.isArray(chosen) ? chosen : [chosen]);
}

/** Files outside CapKit's own folders have to be opened again after a restart. Missing ones are found by the renderer. */
export async function reopenMedia(project: MotionProject): Promise<void> {
  const paths = [...new Set(project.media.flatMap((media) => media.kind === "image" ? [media.path] : []))];
  await Promise.allSettled(paths.map((path) => importMediaFiles([path])));
}

export async function captureSeed(capture: SavedCapture): Promise<MotionSeed> {
  const [item] = await importMediaFiles([capture.path]);
  if (item === undefined) throw new Error("That screenshot could not be opened.");
  return { id: newId(), name: capture.fileName, media: [await pictureFrom(item)], style: null, origin: null, shots: null };
}

export function recordingSeed(recording: RecordingArtifacts): MotionSeed {
  const media = recordingMedia(recording);
  return { id: newId(), name: media.name, media: [media], style: null, origin: null, shots: null };
}

/** The current picture of Studio's image side with its design. */
export async function studioImageSeed(item: MediaItem, edits: ImageSettings, style: MotionStyle): Promise<MotionSeed> {
  return {
    id: newId(), name: item.fileName, media: [await pictureFrom(item, edits)],
    style, origin: { kind: "image", id: item.path, style }, shots: null,
  };
}

/** The current edit of Studio's video side: its design, and one shot for each clip. */
export function studioVideoSeed(id: string, project: StudioProject): MotionSeed | null {
  const sources = new Map<string, MotionMedia>();
  for (const { source } of project.clips) if (!sources.has(source.id)) sources.set(source.id, recordingMedia(source));
  const [first, ...others] = [...sources.values()];
  if (first === undefined) return null;
  const style: MotionStyle = { scene: project.scene.scene, frame: project.scene.frame };
  const shots = project.clips.slice(0, 12).map((clip, index) => newShot([sources.get(clip.source.id)?.id ?? first.id], {
    seconds: Math.min(shotLength.max, Math.max(shotLength.min, Math.round((clip.end - clip.start) * 10) / 10)),
    videoStart: clip.start,
    move: index === 0 ? "push" : "drift",
    angle: index % 2 === 0 ? "front" : "left",
    join: index === 0 ? "cut" : "glide",
  }));
  return { id: newId(), name: first.name, media: [first, ...others], style, origin: { kind: "video", id, style }, shots };
}

/** The design this project came from as it is now, or null when it is gone or unchanged. */
export function changedStudioStyle(storage: Pick<Storage, "getItem">, origin: MotionProject["origin"]): MotionStyle | null {
  if (origin === null) return null;
  const now = origin.kind === "video" ? videoStyle(storage, origin.id) : imageStyle(storage);
  return now === null || JSON.stringify(now) === JSON.stringify(origin.style) ? null : now;
}

function videoStyle(storage: Pick<Storage, "getItem">, id: string): MotionStyle | null {
  const project = readStudioProject(storage, id);
  return project === null ? null : { scene: project.scene.scene, frame: project.scene.frame };
}

function imageStyle(storage: Pick<Storage, "getItem">): MotionStyle | null {
  try {
    const parsed = showcasePresetSchema.safeParse(JSON.parse(storage.getItem(showcasePresetStorageKey) ?? "null") as unknown);
    return parsed.success ? { scene: parsed.data.scene, frame: parsed.data.frame } : null;
  } catch {
    return null;
  }
}
