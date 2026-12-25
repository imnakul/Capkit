import { z } from "zod";
import type { AiContent } from "../domain/ai";
import type { RecordingArtifacts } from "../domain/recording";
import { clipDuration, newClip, positionClips, saveStudioProject, type StudioClip, type StudioProject } from "../domain/studioProject";
import { aiBeginExport } from "../lib/aiTauri";
import { announceProjects, liveEditor } from "../lib/liveEditors";
import { loadStudioDraft } from "../lib/studioDraft";
import { exportStudio, previewStudio } from "../lib/studioExport";
import { canEncodeVideo } from "../lib/videoExport";
import type { AiCall } from "./call";
import { lookRangesAt, rememberStyleFiles, withoutAddresses } from "./design";
import { findRecording, openVideo, reopenBackground } from "./files";
import { completeLook, lookOf, lookSchema, openLookFiles, withLook } from "./look";
import { AiError, applyPatch, checkVersion, versionOf, type Json } from "./patch";
import { canvasContent, previewEdge } from "./pictures";
import { changes, defineTool, megabytesInput, nameInput, patchInput, percentOf, say, timesInput, versionInput, type AiTool } from "./tool";

/* Studio's video side. A project belongs to the recording it started from and has its id. */

const seconds = z.number().min(0);
const zoomInput = z.strictObject({
  id: z.string().optional(),
  start: seconds.describe("Seconds into the source video."),
  end: seconds,
  scale: z.number().min(1).max(3),
  cx: z.number().min(0).max(1).describe("Middle of the zoom, as a share of the picture's width."),
  cy: z.number().min(0).max(1),
});
export const clipInput = z.strictObject({
  id: z.string().optional().describe("Keep the id of a clip you change. Leave it out for a new clip."),
  recording: z.string().optional().describe("Recording id or full path of an mp4, for a new clip."),
  start: seconds.optional().describe("Seconds into the source video."),
  end: seconds.optional(),
  autoZoom: z.boolean().optional().describe("Zooms where the user clicked or typed."),
  zooms: z.array(zoomInput).max(100).optional().describe("Zooms of your own, in seconds of the source video."),
  dissolve: z.number().min(0).max(1).optional().describe("Seconds this clip fades over the one before."),
});
type ClipInput = z.infer<typeof clipInput>;

export const videoSettingsSchema = z.object({ look: lookSchema, fadeIn: z.number().min(0).max(1), fadeOut: z.number().min(0).max(1) });
export const videoRanges = lookRangesAt("look");

function clipView(clip: StudioClip): Json {
  const { id, source, start, end, autoZoom, zooms, dissolve } = clip;
  return { id, recording: source.id, sourceSeconds: source.durationSeconds, start, end, autoZoom, zooms, dissolve };
}

function view(project: StudioProject): Json {
  return {
    look: withoutAddresses(lookOf(project.scene)),
    clips: project.clips.map(clipView),
    fadeIn: project.fadeIn,
    fadeOut: project.fadeOut,
  };
}

function lengthOf(project: StudioProject): number {
  return clipDuration(positionClips(project.clips));
}

function describeProject(id: string, project: StudioProject): Json {
  const { width, height, fps } = project;
  const shown = view(project);
  return { id, version: versionOf(shown), seconds: lengthOf(project), width, height, fps, ...shown };
}

function read(id: string): StudioProject {
  const live = liveEditor("video");
  if (live?.id === id) return live.read();
  const recording = findRecording(id);
  if (recording === null) throw new AiError(`There is no video project “${id}”. Open a recording or an mp4 with studio_video_open.`);
  return loadStudioDraft(recording);
}

function write(id: string, project: StudioProject): void {
  const live = liveEditor("video");
  if (live?.id === id) {
    const busy = live.busy();
    if (busy !== null) throw new AiError(busy);
    live.apply(project);
  } else {
    saveStudioProject(window.localStorage, id, project);
  }
  announceProjects();
}

export function editClips(project: StudioProject, inputs: readonly ClipInput[], sources: ReadonlyMap<string, RecordingArtifacts>): readonly StudioClip[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const clips = inputs.flatMap((input, index): readonly StudioClip[] => {
    const at = `clips.${String(index)}`;
    const current = project.clips.find((clip) => clip.id === input.id);
    if (input.id !== undefined && (current === undefined || seen.has(input.id))) problems.push(`${at}.id: ${current === undefined ? "there is no such clip" : "used twice"}`);
    if (input.id !== undefined) seen.add(input.id);
    const source = input.recording === undefined ? current?.source : sources.get(input.recording);
    if (source === undefined) {
      problems.push(`${at}.recording: a new clip needs a recording`);
      return [];
    }
    const started = current?.source.id === source.id ? current : newClip(source, current?.id ?? crypto.randomUUID());
    const clip: StudioClip = {
      ...started,
      start: input.start ?? started.start,
      end: input.end ?? started.end,
      autoZoom: input.autoZoom ?? started.autoZoom,
      zooms: input.zooms?.map((zoom) => ({ ...zoom, id: zoom.id ?? crypto.randomUUID() })) ?? started.zooms,
      dissolve: input.dissolve ?? started.dissolve,
    };
    if (clip.start >= clip.end || clip.end > source.durationSeconds) problems.push(`${at}: start and end should lie in order within 0 to ${String(source.durationSeconds)} seconds`);
    clip.zooms.forEach((zoom, place) => {
      if (zoom.start >= zoom.end || zoom.end > source.durationSeconds) problems.push(`${at}.zooms.${String(place)}: start and end should lie in order within the source video`);
    });
    return [clip];
  });
  if (problems.length > 0) throw new AiError(`Nothing was changed. Correct these clips and send them again:\n${problems.map((line) => `- ${line}`).join("\n")}`);
  return clips;
}

const editInput = z.strictObject({
  id: z.string().min(1),
  version: versionInput,
  look: patchInput.optional().describe("Design settings to change, nested as in studio_video_read, such as {\"scene\":{\"cornerRadius\":20}}."),
  clips: z.array(clipInput).min(1).max(200).optional().describe("The whole timeline in order. Clips you leave out are taken off it; settings you leave out of a clip stay."),
  fadeIn: z.number().min(0).max(1).optional(),
  fadeOut: z.number().min(0).max(1).optional(),
});

async function edit({ id, version, clips, ...settings }: z.infer<typeof editInput>, call: AiCall): Promise<readonly AiContent[]> {
  const opened = await openLookFiles(call, Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined)));
  const sources = new Map<string, RecordingArtifacts>();
  for (const { recording } of clips ?? []) {
    if (recording !== undefined && !sources.has(recording)) sources.set(recording, await openVideo(call, recording));
  }
  // From here on nothing waits, so the user can't change anything in between.
  const project = read(id);
  const before = view(project);
  checkVersion(version, versionOf(before));
  const current = { look: lookOf(project.scene), fadeIn: project.fadeIn, fadeOut: project.fadeOut };
  const next = applyPatch(videoSettingsSchema, current, completeLook(current.look, opened), videoRanges);
  const edited: StudioProject = {
    ...project,
    scene: withLook(project.scene, next.look),
    fadeIn: next.fadeIn,
    fadeOut: next.fadeOut,
    clips: clips === undefined ? project.clips : [...editClips(project, clips, sources)],
  };
  write(id, edited);
  rememberStyleFiles(project.scene, edited.scene);
  const after = view(edited);
  return [say({ version: versionOf(after), seconds: lengthOf(edited), changed: changes(before, after) ?? {} })];
}

export const videoTools: readonly AiTool[] = [
  defineTool({
    name: "studio_video_open", title: "Open video in Studio", hints: {},
    description: "Opens a recording, or any mp4 on this computer, as a Studio video project and returns it. A video from outside CapKit is copied first and never changed. Use the recording id for videos you opened before.",
    input: z.strictObject({ source: z.string().min(1).describe("Recording id from list_media, or full path of an mp4.") }),
    run: async ({ source }, call): Promise<readonly AiContent[]> => {
      const recording = await openVideo(call, source);
      return [say(describeProject(recording.id, read(recording.id)))];
    },
  }),
  defineTool({
    name: "studio_video_read", title: "Read Studio video", hints: { reads: true },
    description: "All settings, clips and zooms of a Studio video project.",
    input: z.strictObject({ id: z.string().min(1).describe("Recording id.") }),
    run: ({ id }): Promise<readonly AiContent[]> => Promise.resolve([say(describeProject(id, read(id)))]),
  }),
  defineTool({
    name: "studio_video_edit", title: "Edit Studio video", hints: {},
    description: "Changes a Studio video project: cut, order and join clips, zooms, backdrop, device or mockup, pointer, click effects, camera, key labels, sound and fades. Send only what to change. describe {\"topic\":\"studio_video\"} lists every setting.",
    input: editInput,
    run: edit,
  }),
  defineTool({
    name: "studio_video_preview", title: "Look at Studio video", hints: { reads: true },
    description: "Shows single frames of a Studio video project, as an export draws them.",
    input: z.strictObject({ id: z.string().min(1), atSeconds: timesInput.describe("Up to 6 moments on the timeline. Three spread moments when left out.") }),
    run: async ({ id, atSeconds }, call): Promise<readonly AiContent[]> => {
      const project = read(id);
      await reopenBackground(project.scene.scene);
      const times = atSeconds ?? percentOf(lengthOf(project), [0.15, 0.5, 0.85]);
      const frames = await previewStudio({ project, times, edge: previewEdge, signal: call.signal });
      return [say(`Frames at ${times.join(", ")} of ${lengthOf(project).toFixed(2)} seconds.`), ...await Promise.all(frames.map(canvasContent))];
    },
  }),
  defineTool({
    name: "studio_video_export", title: "Export Studio video", hints: {},
    description: "Writes a Studio video project to a new mp4 or gif in the user's folder and returns its path. Takes roughly as long as the video, sometimes longer. A gif has no sound.",
    input: z.strictObject({ id: z.string().min(1), format: z.enum(["mp4", "gif"]).default("mp4"), name: nameInput, maxMegabytes: megabytesInput }),
    run: async ({ id, format, name, maxMegabytes }, call): Promise<readonly AiContent[]> => {
      const project = read(id);
      if (format === "mp4" && !await canEncodeVideo()) throw new AiError("This computer can't write mp4 videos. Export a gif instead.");
      await reopenBackground(project.scene.scene);
      const { path, size, dimensions } = await exportStudio({
        project, format, signal: call.signal,
        destination: () => aiBeginExport(call.request, name ?? "Studio video", format),
        targetBytes: maxMegabytes === undefined || format === "gif" ? null : maxMegabytes * 1_000_000,
        onProgress: (fraction) => call.progress(fraction, "Exporting the video"),
      });
      return [say({ path, bytes: size, width: dimensions.width, height: dimensions.height, seconds: lengthOf(project) })];
    },
  }),
];
