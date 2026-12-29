import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { z } from "zod";
import {
  aiFolderSchema,
  aiMediaSchema,
  aiRequestSchema,
  aiScreenSchema,
  aiScreenshotSchema,
  aiStatusSchema,
  type AiContent,
  type AiFolder,
  type AiMedia,
  type AiRequest,
  type AiScreen,
  type AiScreenshot,
  type AiStatus,
  type CaptureTarget,
} from "../domain/ai";
import { recordingArtifactsSchema, type RecordingArtifacts } from "../domain/recording";

/* The page's side of AI control. Every call names the request it belongs to,
 * and the service refuses it once that request has ended. */

const offStatus: AiStatus = { enabled: false, state: "off", error: null, clients: [], command: "" };

export async function readAiStatus(): Promise<AiStatus> {
  if (!isTauri()) return offStatus;
  return aiStatusSchema.parse(await invoke("ai_status"));
}

export async function setAiEnabled(enabled: boolean): Promise<AiStatus> {
  return aiStatusSchema.parse(await invoke("ai_set_enabled", { enabled }));
}

export async function listenForAiStatus(handler: (status: AiStatus) => void): Promise<UnlistenFn> {
  if (!isTauri()) return (): void => undefined;
  return listen<unknown>("capkit://ai-status", ({ payload }) => {
    const parsed = aiStatusSchema.safeParse(payload);
    if (parsed.success) handler(parsed.data);
  });
}

/** Tells the service that this page is listening for requests. */
export async function aiReady(): Promise<void> {
  await invoke("ai_ready");
}

export async function listenForAiRequests(
  onRequest: (request: AiRequest) => void,
  onCancel: (id: string) => void,
): Promise<UnlistenFn> {
  const stops = await Promise.all([
    listen<unknown>("capkit://ai-request", ({ payload }) => {
      const parsed = aiRequestSchema.safeParse(payload);
      if (parsed.success) onRequest(parsed.data);
    }),
    listen<unknown>("capkit://ai-cancel", ({ payload }) => {
      if (typeof payload === "string") onCancel(payload);
    }),
  ]);
  return (): void => { for (const stop of stops) stop(); };
}

export async function aiRespond(request: string, isError: boolean, content: readonly AiContent[]): Promise<void> {
  await invoke("ai_respond", { request, isError, content });
}

export async function aiProgress(request: string, fraction: number, message: string): Promise<void> {
  await invoke("ai_progress", { request, fraction, message });
}

export async function aiShowDashboard(request: string): Promise<void> {
  await invoke("ai_show_dashboard", { request });
}

/** Lets this page show one picture or video. The file is only read. */
export async function aiOpenMedia(request: string, path: string): Promise<AiMedia> {
  return aiMediaSchema.parse(await invoke("ai_open_media", { request, path }));
}

export async function aiListFolder(request: string, folder: string): Promise<AiFolder> {
  return aiFolderSchema.parse(await invoke("ai_list_folder", { request, folder }));
}

/** Request headers only carry plain ASCII. */
function asciiJson(text: string): string {
  return JSON.stringify(text).replace(/[^\x20-\x7e]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** Saves a picture under a new name in the user's own folder. Returns where it went. */
export async function aiSaveImage(request: string, name: string, type: "png" | "jpg", bytes: Uint8Array): Promise<string> {
  return z.string().parse(await invoke("ai_save_image", bytes, {
    headers: { "x-capkit-request": request, "x-capkit-name": asciiJson(name), "x-capkit-type": type },
  }));
}

/** Begins writing a film under a new name in the user's own folder. Returns the id of the export. */
export async function aiBeginExport(request: string, name: string, format: "mp4" | "gif"): Promise<string> {
  return z.string().parse(await invoke("ai_begin_export", { request, name, format }));
}

const packItemSchema = z.object({ id: z.string(), path: z.string().nullable() });

/** Asks the user first. */
export async function aiDownloadPack(request: string, id: string): Promise<string | null> {
  return packItemSchema.parse(await invoke("ai_download_pack", { request, id })).path;
}

export async function aiScreens(request: string): Promise<readonly AiScreen[]> {
  return z.array(aiScreenSchema).parse(await invoke("ai_screens", { request }));
}

/** Asks the user first. */
export async function aiTakeScreenshot(request: string, target: CaptureTarget): Promise<AiScreenshot> {
  return aiScreenshotSchema.parse(await invoke("ai_take_screenshot", { request, target }));
}

export type AiRecordingOptions = {
  readonly fps: number;
  readonly captureCursor: boolean;
  readonly systemAudio: boolean;
  readonly microphone: boolean;
  readonly microphoneDeviceId: string | null;
  readonly systemAudioDeviceId: string | null;
};

/** Asks the user first. */
export async function aiStartRecording(request: string, target: CaptureTarget, options: AiRecordingOptions): Promise<void> {
  await invoke("ai_start_recording", { request, target, options });
}

export async function aiStopRecording(request: string): Promise<RecordingArtifacts> {
  return recordingArtifactsSchema.parse(await invoke("ai_stop_recording", { request }));
}

export async function aiPauseRecording(request: string, paused: boolean): Promise<boolean> {
  return z.boolean().parse(await invoke("ai_pause_recording", { request, paused }));
}
