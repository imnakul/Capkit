import { convertFileSrc } from "@tauri-apps/api/core";
import type { AiMedia } from "../domain/ai";
import type { MotionMedia, MotionProject } from "../domain/motionProject";
import type { RecordingArtifacts } from "../domain/recording";
import type { MediaItem, SceneSettings } from "../domain/showcase";
import { aiOpenMedia } from "../lib/aiTauri";
import { announceProjects } from "../lib/liveEditors";
import { openMotionFiles, recordingMedia, reopenMedia } from "../lib/motionMedia";
import { addToRecordingLibrary, readRecordingLibrary } from "../lib/recordingLibrary";
import { importStudioVideo } from "../lib/recordingTauri";
import { svgPath } from "../lib/svgPicture";
import { importMediaFiles } from "../lib/tauri";
import type { AiCall } from "./call";
import { AiError } from "./patch";

/* A picture or video is named by its full path, or by the id CapKit gave a recording. */

function samePath(a: string, b: string): boolean {
  return a.replaceAll("/", "\\").toLowerCase() === b.replaceAll("/", "\\").toLowerCase();
}

export function findRecording(reference: string): RecordingArtifacts | null {
  return readRecordingLibrary().find((entry) => entry.id === reference || samePath(entry.videoPath, reference)) ?? null;
}

export function mediaItem(media: AiMedia): MediaItem {
  return { path: media.path, fileName: media.name, sizeBytes: Math.round(media.sizeBytes), modifiedAt: media.modifiedAt, url: convertFileSrc(svgPath(media.path)) };
}

async function importVideo(media: AiMedia): Promise<RecordingArtifacts> {
  if (!media.path.toLowerCase().endsWith(".mp4")) throw new AiError(`${media.name} can't be edited. Studio and Motion open mp4 videos.`);
  const recording = await importStudioVideo(media.path);
  addToRecordingLibrary(recording);
  announceProjects();
  return recording;
}

/** A recording CapKit knows, or a copy of a video from somewhere else on this computer. */
export async function openVideo(call: AiCall, reference: string): Promise<RecordingArtifacts> {
  const known = findRecording(reference);
  if (known !== null) return known;
  const media = await aiOpenMedia(call.request, reference);
  if (media.kind !== "video") throw new AiError(`${media.name} is a picture. Use studio_image_open for pictures.`);
  return importVideo(media);
}

export async function openMotionReferences(call: AiCall, references: readonly string[]): Promise<readonly MotionMedia[]> {
  const opened: MotionMedia[] = [];
  for (const reference of references) {
    const known = findRecording(reference);
    if (known !== null) { opened.push(recordingMedia(known)); continue; }
    const media = await aiOpenMedia(call.request, reference);
    if (media.kind === "video") opened.push(recordingMedia(await importVideo(media)));
    else opened.push(...await openMotionFiles([media.path]));
  }
  return opened;
}

/** Files from outside CapKit's folders have to be opened again after a restart. */
export async function reopenBackground(scene: SceneSettings): Promise<void> {
  if (scene.background.kind === "image") await importMediaFiles([scene.background.path]).catch(() => undefined);
}

export async function reopenMotion(project: MotionProject): Promise<void> {
  await Promise.all([reopenBackground(project.look.scene), reopenMedia(project)]);
}
