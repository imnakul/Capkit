import { convertFileSrc } from "@tauri-apps/api/core";
import { z } from "zod";
import { captureTargetSchema, type AiContent } from "../domain/ai";
import { readRecorderSettings, recorderSettingsStorageKey, resolveFrameRate } from "../domain/recording";
import { aiPauseRecording, aiScreens, aiShowDashboard, aiStartRecording, aiStopRecording, aiTakeScreenshot } from "../lib/aiTauri";
import { decodeBackgroundImage } from "../lib/backgroundLibrary";
import { announceProjects, liveEditor, whenLive, type DashboardTarget } from "../lib/liveEditors";
import { addToRecordingLibrary } from "../lib/recordingLibrary";
import { recordingStatus } from "../lib/recordingTauri";
import { getSaveDirectory } from "../lib/tauri";
import { canEncodeVideo } from "../lib/videoExport";
import { recordingView } from "./mediaTools";
import { AiError } from "./patch";
import { sourceContent } from "./pictures";
import { defineTool, say, type AiTool } from "./tool";

/* CapKit itself: its state, screenshots, recordings, and showing the user what was made. */

const target = captureTargetSchema.default({ kind: "screen" });
/** A display's own rate isn't known here; the recorder keeps the last frame when nothing moved. */
const usualRate = 60;

export const captureTools: readonly AiTool[] = [
  defineTool({
    name: "capkit_status", title: "CapKit status", hints: { reads: true },
    description: "The screens of this computer, whether something is being recorded, what is open in Studio and Motion, and where exports go. Call this first.",
    input: z.strictObject({}),
    run: async (_, call): Promise<readonly AiContent[]> => {
      const [screens, recording, folder, mp4] = await Promise.all([aiScreens(call.request), recordingStatus(), getSaveDirectory(), canEncodeVideo()]);
      return [say({
        connectedAs: call.client,
        screens: screens.map(({ number, name, bounds, scale, isPrimary }) => ({ number, name, width: bounds.width, height: bounds.height, scale, isPrimary })),
        recording: recording === null ? null : { seconds: recording.elapsedSeconds, paused: recording.paused },
        open: {
          studioImage: liveEditor("image")?.read().media?.path ?? null,
          studioVideo: liveEditor("video")?.id ?? null,
          motion: liveEditor("motion")?.id ?? null,
        },
        exportFolder: `${folder}\\AI exports`,
        canExportMp4: mp4,
      })];
    },
  }),
  defineTool({
    name: "take_screenshot", title: "Take a screenshot", hints: {},
    description: "Takes a picture of a screen, a part of it, or a window, saves it with the user's screenshots and shows it to you. The user is asked first.",
    input: z.strictObject({ target }),
    run: async (args, call): Promise<readonly AiContent[]> => {
      const { path, width, height } = await aiTakeScreenshot(call.request, args.target);
      const bitmap = await decodeBackgroundImage(convertFileSrc(path));
      try { return [say({ path, width, height }), await sourceContent(bitmap, bitmap)]; }
      finally { bitmap.close(); }
    },
  }),
  defineTool({
    name: "start_recording", title: "Start recording", hints: {},
    description: "Records a screen, a part of it, or a window as a video. The user is asked first, sees the recorder, and can stop it at any time. End it with stop_recording.",
    input: z.strictObject({
      target,
      fps: z.union([z.literal(24), z.literal(30), z.literal(60)]).optional().describe("The user's usual rate when left out."),
      computerSound: z.boolean().optional().describe("The user's usual choice when left out."),
      microphone: z.boolean().default(false).describe("Only when the user wants their voice in it."),
    }),
    run: async ({ target: subject, fps, computerSound, microphone }, call): Promise<readonly AiContent[]> => {
      const usual = readRecorderSettings(window.localStorage.getItem(recorderSettingsStorageKey));
      await aiStartRecording(call.request, subject, {
        fps: fps ?? resolveFrameRate(usual.fps, usualRate),
        captureCursor: usual.cursorMode === "system",
        systemAudio: computerSound ?? usual.systemAudio,
        microphone,
        microphoneDeviceId: usual.microphoneDeviceId || null,
        systemAudioDeviceId: usual.systemAudioDeviceId || null,
      });
      return [say("Recording. End it with stop_recording.")];
    },
  }),
  defineTool({
    name: "pause_recording", title: "Pause or resume recording", hints: { repeatable: true },
    description: "Pauses or resumes a recording that was started with start_recording.",
    input: z.strictObject({ paused: z.boolean() }),
    run: async ({ paused }, call): Promise<readonly AiContent[]> => [say(await aiPauseRecording(call.request, paused) ? "Paused." : "Recording.")],
  }),
  defineTool({
    name: "stop_recording", title: "Stop recording", hints: {},
    description: "Ends a recording that was started with start_recording, saves it and returns its id for studio_video_open and motion_create.",
    input: z.strictObject({}),
    run: async (_, call): Promise<readonly AiContent[]> => {
      const recording = await aiStopRecording(call.request);
      addToRecordingLibrary(recording);
      announceProjects();
      return [say(recordingView(recording))];
    },
  }),
  defineTool({
    name: "show_in_capkit", title: "Show in CapKit", hints: { repeatable: true },
    description: "Brings CapKit to the front with the picture, video or film you worked on. Use it when the user wants to see or finish something by hand.",
    input: z.strictObject({
      what: z.enum(["studio_image", "studio_video", "motion"]),
      id: z.string().min(1).optional().describe("Recording id or motion project id. Not needed for studio_image."),
    }),
    run: async ({ what, id }, call): Promise<readonly AiContent[]> => {
      if (what === "studio_video" && id === undefined) throw new AiError("Send the recording id of the video too.");
      const shown: DashboardTarget = what === "studio_image" ? { kind: "image" }
        : what === "motion" ? { kind: "motion", id: id ?? null }
        : { kind: "video", id: id ?? "" };
      const dashboard = await whenLive("dashboard", call.signal);
      dashboard.show(shown);
      await aiShowDashboard(call.request);
      return [say("It is open in CapKit.")];
    },
  }),
];
