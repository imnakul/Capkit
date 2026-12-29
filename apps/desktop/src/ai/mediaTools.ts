import { convertFileSrc } from "@tauri-apps/api/core";
import { z } from "zod";
import type { AiContent } from "../domain/ai";
import { findMockupPhoto, mockupPhotos } from "../domain/mockupPacks";
import { motionModels } from "../domain/motionProject";
import type { RecordingArtifacts } from "../domain/recording";
import { aiDownloadPack, aiListFolder, aiOpenMedia } from "../lib/aiTauri";
import { decodeBackgroundImage } from "../lib/backgroundLibrary";
import { adoptPack } from "../lib/mockupPacks";
import { readRecordingLibrary } from "../lib/recordingLibrary";
import { awaitMedia, createVideo, releaseMedia } from "../lib/studioMedia";
import { getSaveDirectory, listSavedCaptures, listStudioPacks } from "../lib/tauri";
import { seekAll } from "../lib/videoExport";
import { findRecording } from "./files";
import { AiError, type Json } from "./patch";
import { sourceContent } from "./pictures";
import { defineTool, percentOf, say, timesInput, type AiTool } from "./tool";

/* Finding and looking at pictures and videos, and CapKit's optional devices. */

const recent = 20;

export function recordingView(recording: RecordingArtifacts): Json {
  const { id, videoPath, durationSeconds, width, height } = recording;
  return { id, path: videoPath, seconds: durationSeconds, width, height };
}

async function lookAtVideo(path: string, atSeconds: readonly number[] | undefined, signal: AbortSignal): Promise<readonly AiContent[]> {
  const video = createVideo(path);
  try {
    await awaitMedia(video, signal);
    const length = Number.isFinite(video.duration) ? video.duration : 0;
    const size = { width: video.videoWidth, height: video.videoHeight };
    const times = (atSeconds ?? percentOf(length, [0.1, 0.5, 0.9])).map((time) => Math.min(time, length));
    const frames: AiContent[] = [];
    for (const time of times) {
      await seekAll({ video, camera: null }, time, signal);
      frames.push(await sourceContent(video, size));
    }
    return [say({ path, seconds: length, ...size, framesAt: times }), ...frames];
  } finally {
    releaseMedia(video);
  }
}

async function lookAtPicture(path: string, name: string): Promise<readonly AiContent[]> {
  const bitmap = await decodeBackgroundImage(convertFileSrc(path)).catch(() => { throw new AiError(`${name} could not be read as a picture.`); });
  try { return [say({ path }), await sourceContent(bitmap, bitmap)]; }
  finally { bitmap.close(); }
}

function packView(id: string, path: string | null): Json {
  const photo = findMockupPhoto(id);
  const model = motionModels.find((entry) => entry.pack === id);
  const base = { id, onThisComputer: path !== null };
  if (photo !== null) {
    return { ...base, name: photo.name, kind: "mockup photo", ...(path === null ? {} : { use: { frame: { mockup: { path } } } }) };
  }
  return model === undefined ? base : { ...base, name: `${model.name} in 3D`, kind: "3D device for Motion", use: { model: { id: model.id } } };
}

export const mediaTools: readonly AiTool[] = [
  defineTool({
    name: "list_media", title: "List pictures and videos", hints: { reads: true },
    description: "The latest screenshots and recordings in CapKit, or the pictures, videos and folders inside any folder on this computer.",
    input: z.strictObject({ folder: z.string().min(1).optional().describe("Full path of a folder. CapKit's own latest work when left out.") }),
    run: async ({ folder }, call): Promise<readonly AiContent[]> => {
      if (folder !== undefined) return [say(await aiListFolder(call.request, folder))];
      const [captures, screenshotFolder] = await Promise.all([listSavedCaptures(), getSaveDirectory()]);
      return [say({
        screenshotFolder,
        screenshots: captures.slice(0, recent).map(({ path, width, height, modifiedAt }) => ({ path, width, height, modifiedAt })),
        recordings: readRecordingLibrary().slice(0, recent).map(recordingView),
      })];
    },
  }),
  defineTool({
    name: "view_media", title: "Look at a picture or video", hints: { reads: true },
    description: "Shows a picture, or single frames of a video, from anywhere on this computer. The file is only read.",
    input: z.strictObject({
      path: z.string().min(1).describe("Full path of a file, or a recording id."),
      atSeconds: timesInput.describe("For a video: up to 6 moments. Three spread moments when left out."),
    }),
    run: async ({ path, atSeconds }, call): Promise<readonly AiContent[]> => {
      const media = await aiOpenMedia(call.request, findRecording(path)?.videoPath ?? path);
      return media.kind === "image" ? lookAtPicture(media.path, media.name) : lookAtVideo(media.path, atSeconds, call.signal);
    },
  }),
  defineTool({
    name: "list_packs", title: "List optional devices", hints: { reads: true },
    description: "Mockup photos for Studio and 3D devices for Motion that can be downloaded, and which are already on this computer. `use` is the setting that shows one.",
    input: z.strictObject({}),
    run: async (): Promise<readonly AiContent[]> => [say((await listStudioPacks()).map(({ id, path }) => packView(id, path)))],
  }),
  defineTool({
    name: "download_pack", title: "Download a device", hints: { repeatable: true, online: true },
    description: "Downloads one optional device from list_packs. The user is asked first.",
    input: z.strictObject({ id: z.enum([...mockupPhotos.map(({ id }) => id), ...motionModels.map(({ pack }) => pack)]) }),
    run: async ({ id }, call): Promise<readonly AiContent[]> => {
      const known = (await listStudioPacks()).find((pack) => pack.id === id)?.path ?? null;
      const path = known ?? await aiDownloadPack(call.request, id);
      if (path === null) throw new AiError("The download did not finish.");
      if (known === null) adoptPack(id, path);
      return [say(packView(id, path))];
    },
  }),
];
