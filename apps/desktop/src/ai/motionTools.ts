import { z } from "zod";
import type { AiContent } from "../domain/ai";
import {
  defaultTitle, insertShot, layoutRoom, listMotionProjects, mediaForLayout, mediaSize, motionModels, motionProjectSchema, newId, newShot,
  outputSize, placeShots, projectSeconds, readMotionProject, removeMedia, removeShot, replaceMedia, saveMotionProject, shotLimit, shotSchema,
  type MotionMedia, type MotionModelId, type MotionProject, type Shot,
} from "../domain/motionProject";
import { retimeMove } from "../domain/motionCamera";
import { motionTemplates, newMotionProject } from "../domain/motionTemplates";
import { aiBeginExport } from "../lib/aiTauri";
import { announceProjects, liveEditor } from "../lib/liveEditors";
import { exportMotion, previewMotion } from "../lib/motionExport";
import { studioImageSeed, studioVideoSeed, type MotionSeed } from "../lib/motionMedia";
import { loadStudioDraft } from "../lib/studioDraft";
import { listStudioPacks } from "../lib/tauri";
import { canEncodeVideo } from "../lib/videoExport";
import type { AiCall } from "./call";
import { lookRangesAt, rememberStyleFiles, withoutAddresses } from "./design";
import { findRecording, openMotionReferences, reopenMotion } from "./files";
import { completeLook, lookOf, lookSchema, openLookFiles, withLook } from "./look";
import { AiError, applyPatch, checkVersion, isJson, versionOf, type Json } from "./patch";
import { canvasContent, previewEdge } from "./pictures";
import { changes, defineTool, megabytesInput, nameInput, patchInput, say, timesInput, versionInput, type AiTool } from "./tool";

/* Motion: short films with a camera, made of shots. */

export const motionSettingsSchema = motionProjectSchema
  .pick({ name: true, aspect: true, fps: true, uhd: true, model: true, size: true, float: true, motionBlur: true, depth: true, shine: true })
  .extend({ look: lookSchema });
type MotionSettings = z.infer<typeof motionSettingsSchema>;
export const motionRanges = lookRangesAt("look");

const usualModel = { id: "phone", finish: "graphite", sideways: false, fit: "fill", focusX: 50, focusY: 0 } as const;

function settingsOf(project: MotionProject): MotionSettings {
  const { name, aspect, fps, uhd, model, size, float, motionBlur, depth, shine, look } = project;
  return { name, aspect, fps, uhd, model, size, float, motionBlur, depth, shine, look: lookOf(look) };
}

function mediaView(media: MotionMedia): Json {
  const { width, height } = mediaSize(media);
  const { id, kind, name } = media;
  return media.kind === "image"
    ? { id, kind, name, path: media.path, width, height }
    : { id, kind, name, recording: media.recording.id, seconds: media.recording.durationSeconds, width, height };
}

function view(project: MotionProject): Json {
  return { settings: withoutAddresses(settingsOf(project)), shots: project.shots, media: project.media.map(mediaView) };
}

function describeProject(project: MotionProject): Json {
  const shown = view(project);
  return {
    id: project.id, version: versionOf(shown), seconds: projectSeconds(project), output: outputSize(project),
    ...shown,
    shots: placeShots(project.shots).map(({ shot, start }) => ({ startsAt: start, ...shot })),
  };
}

function read(id: string): MotionProject {
  const live = liveEditor("motion");
  const project = live?.id === id ? live.read() : readMotionProject(window.localStorage, id);
  if (project === null) throw new AiError(`There is no motion project “${id}”. motion_list shows them.`);
  return project;
}

function write(project: MotionProject): void {
  const live = liveEditor("motion");
  if (live?.id === project.id) {
    const busy = live.busy();
    if (busy !== null) throw new AiError(busy);
    live.apply(project);
  } else {
    saveMotionProject(window.localStorage, project, Date.now());
  }
  announceProjects();
}

/** Reads, compares, changes and saves without a pause, so the user can't change anything in between. */
function change(id: string, version: string, apply: (project: MotionProject) => MotionProject): { readonly before: MotionProject; readonly after: MotionProject; readonly answer: Json } {
  const before = read(id);
  const old = view(before);
  checkVersion(version, versionOf(old));
  const after = apply(before);
  write(after);
  const now = view(after);
  return { before, after, answer: { version: versionOf(now), seconds: projectSeconds(after), changed: changes(old, now) ?? {} } };
}

/* -------------------------------------------------------------------------- */
/* Shots                                                                       */
/* -------------------------------------------------------------------------- */

function completeKeys(keys: unknown): unknown {
  return Array.isArray(keys) ? keys.map((key: unknown): unknown => isJson(key) ? { id: newId(), ...key } : key) : keys;
}

export function editShot(project: MotionProject, shot: Shot, patch: Json): Shot {
  if ("id" in patch && patch.id !== shot.id) throw new AiError("Nothing was changed. The id of a shot can't be changed.");
  const ready: Record<string, unknown> = { ...patch };
  if ("keys" in patch) ready.keys = completeKeys(patch.keys);
  if (("moveStart" in patch || "moveSeconds" in patch) && patch.pace === undefined) Object.assign(ready, { ...retimeMove(shot, {}), ...ready });
  if (isJson(patch.title) && shot.title === null) ready.title = { ...defaultTitle, ...patch.title };
  let next = applyPatch(shotSchema, shot, ready, {});
  if (patch.layout !== undefined && patch.media === undefined) next = { ...next, media: mediaForLayout(project, next.media, next.layout) };
  const unknown = next.media.find((id) => !project.media.some((media) => media.id === id));
  if (unknown !== undefined) throw new AiError(`Nothing was changed. This project has no media “${unknown}”. Add the file with motion_edit_media first.`);
  const { most } = layoutRoom[next.layout];
  if (next.media.length > most) throw new AiError(`Nothing was changed. The layout “${next.layout}” shows up to ${String(most)} items.`);
  // A focus area lies on the first item, so it makes no sense on another one.
  return next.media[0] !== shot.media[0] && patch.focus === undefined ? { ...next, focus: null } : next;
}

const shotOperation = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("add"), after: z.string().optional().describe("Id of the shot before it. At the end when left out."), shot: patchInput.default({}).describe("Its settings; the usual ones when left out.") }),
  z.strictObject({ op: z.literal("update"), id: z.string(), shot: patchInput.describe("Only the settings to change.") }),
  z.strictObject({ op: z.literal("remove"), id: z.string() }),
  z.strictObject({ op: z.literal("move"), id: z.string(), to: z.number().int().min(1).describe("Its new place. 1 is the first.") }),
]);
type ShotOperation = z.infer<typeof shotOperation>;

export function editShots(project: MotionProject, operations: readonly ShotOperation[]): MotionProject {
  return operations.reduce((current, operation): MotionProject => {
    const find = (id: string): Shot => {
      const shot = current.shots.find((entry) => entry.id === id);
      if (shot === undefined) throw new AiError(`Nothing was changed. There is no shot “${id}”.`);
      return shot;
    };
    switch (operation.op) {
      case "add": {
        if (current.shots.length >= shotLimit) throw new AiError(`Nothing was changed. A film has up to ${String(shotLimit)} shots.`);
        const first = current.media[0];
        if (first === undefined) throw new AiError("Nothing was changed. This project has no pictures or videos yet.");
        const after = operation.after === undefined ? null : find(operation.after).id;
        return insertShot(current, after, editShot(current, newShot([first.id]), operation.shot));
      }
      case "update": {
        const next = editShot(current, find(operation.id), operation.shot);
        return { ...current, shots: current.shots.map((shot) => shot.id === next.id ? next : shot) };
      }
      case "remove":
        find(operation.id);
        if (current.shots.length < 2) throw new AiError("Nothing was changed. A film keeps at least one shot.");
        return removeShot(current, operation.id);
      case "move": {
        const shot = find(operation.id);
        const rest = current.shots.filter((entry) => entry.id !== shot.id);
        return { ...current, shots: [...rest.slice(0, operation.to - 1), shot, ...rest.slice(operation.to - 1)] };
      }
    }
  }, project);
}

/* -------------------------------------------------------------------------- */
/* Tools                                                                       */
/* -------------------------------------------------------------------------- */

async function modelPaths(): Promise<(id: MotionModelId) => string | null> {
  const packs = await listStudioPacks();
  return (id) => {
    const pack = motionModels.find((model) => model.id === id)?.pack;
    return packs.find((entry) => entry.id === pack)?.path ?? null;
  };
}

async function modelNote(project: MotionProject): Promise<Json> {
  const { model } = project;
  if (model === null || (await modelPaths())(model.id) !== null) return {};
  return { note: `The 3D ${model.id} isn't on this computer yet, so a plain one is shown. download_pack {"id":"${motionModels.find(({ id }) => id === model.id)?.pack ?? ""}"} gets it after the user agrees.` };
}

const createInput = z.strictObject({
  template: z.enum(motionTemplates.map(({ id }) => id)).default("spotlight").describe("describe {\"topic\":\"motion\"} explains them. All of it can be changed afterwards."),
  media: z.array(z.string().min(1)).min(1).max(12).optional().describe("Full paths of pictures and mp4 videos, or recording ids. The first one leads."),
  fromStudio: z.string().optional().describe("Instead of media: \"image\" takes the picture and design that are open on Studio's image side; a recording id takes that Studio video with its clips and design."),
  name: z.string().min(1).max(80).optional(),
});

async function studioSeed(source: string): Promise<MotionSeed> {
  if (source !== "image") {
    const recording = findRecording(source);
    const live = liveEditor("video");
    const project = live?.id === source ? live.read() : recording === null ? null : loadStudioDraft(recording);
    const seed = project === null ? null : studioVideoSeed(source, project);
    if (seed === null) throw new AiError(`There is no Studio video “${source}”.`);
    return seed;
  }
  const state = liveEditor("image")?.read();
  if (!state?.media) throw new AiError("No picture is open on Studio's image side. Open one with studio_image_open, or send media.");
  return studioImageSeed(state.media, state.design.image, { scene: state.design.scene, frame: state.design.frame });
}

async function create({ template, media, fromStudio, name }: z.infer<typeof createInput>, call: AiCall): Promise<readonly AiContent[]> {
  if ((media === undefined) === (fromStudio === undefined)) throw new AiError("Nothing was made. Send either media or fromStudio.");
  const chosen = motionTemplates.find(({ id }) => id === template);
  if (chosen === undefined) throw new AiError(`There is no template “${template}”.`);
  const seed = fromStudio === undefined ? null : await studioSeed(fromStudio);
  const [first, ...others] = seed?.media ?? await openMotionReferences(call, media ?? []);
  if (first === undefined) throw new AiError("Nothing was made. None of the files could be opened.");
  const project = newMotionProject({ template: chosen, media: [first, ...others], style: seed?.style ?? null, origin: seed?.origin ?? null, name: name ?? chosen.name });
  const edit = template === "blank" ? seed?.shots ?? null : null;
  const saved = saveMotionProject(window.localStorage, edit === null ? project : { ...project, shots: [...edit] }, Date.now());
  announceProjects();
  return [say(describeProject(saved))];
}

function shotMiddles(project: MotionProject): number[] {
  const middles = placeShots(project.shots).map(({ start, end }) => Math.round((start + end) * 50) / 100);
  const step = Math.max(1, middles.length / 6);
  return Array.from({ length: Math.min(6, middles.length) }, (_, index) => middles[Math.floor(index * step)] ?? 0);
}

const projectId = z.string().min(1).describe("Id from motion_list.");

export const motionTools: readonly AiTool[] = [
  defineTool({
    name: "motion_list", title: "List motion projects", hints: { reads: true },
    description: "The motion projects on this computer, the latest first.",
    input: z.strictObject({}),
    run: (): Promise<readonly AiContent[]> => Promise.resolve([say(listMotionProjects(window.localStorage).slice(0, 60).map((project) => ({
      id: project.id, name: project.name, aspect: project.aspect, seconds: projectSeconds(project), shots: project.shots.length,
      updatedAt: new Date(project.updatedAt).toISOString(),
    })))]),
  }),
  defineTool({
    name: "motion_create", title: "New motion project", hints: {},
    description: "Makes a short film from screenshots, pictures or videos: a camera moves over them, turns, and moves in on details. Starts from a template and returns the whole project.",
    input: createInput,
    run: create,
  }),
  defineTool({
    name: "motion_read", title: "Read motion project", hints: { reads: true },
    description: "All settings, shots and media of a motion project.",
    input: z.strictObject({ id: projectId }),
    run: ({ id }): Promise<readonly AiContent[]> => Promise.resolve([say(describeProject(read(id)))]),
  }),
  defineTool({
    name: "motion_edit", title: "Edit motion project", hints: { repeatable: true },
    description: "Changes what applies to the whole film: name, format, backdrop, device, 3D model, size, float, blur, depth and shine. Send only what to change. describe {\"topic\":\"motion\"} lists every setting.",
    input: z.strictObject({ id: projectId, version: versionInput, settings: patchInput.describe("Settings to change, nested as in motion_read.") }),
    run: async ({ id, version, settings }, call): Promise<readonly AiContent[]> => {
      const opened = await openLookFiles(call, settings);
      const { before, after, answer } = change(id, version, (project) => {
        const current = settingsOf(project);
        const complete = completeLook(current.look, opened);
        const patch = isJson(complete.model) && current.model === null ? { ...complete, model: { ...usualModel, ...complete.model } } : complete;
        const { look, ...next } = applyPatch(motionSettingsSchema, current, patch, motionRanges);
        return { ...project, ...next, look: withLook(project.look, look) };
      });
      rememberStyleFiles(before.look, after.look);
      return [say({ ...answer, ...await modelNote(after) })];
    },
  }),
  defineTool({
    name: "motion_edit_shots", title: "Edit shots", hints: {},
    description: "Adds, changes, removes and orders the shots of a film, all at once or not at all. A shot has a length, layout, camera angle and move, a focus area to move in on, a title, and the way it joins the one before. describe {\"topic\":\"motion_shots\"} lists every setting.",
    input: z.strictObject({ id: projectId, version: versionInput, operations: z.array(shotOperation).min(1).max(60) }),
    run: ({ id, version, operations }): Promise<readonly AiContent[]> =>
      Promise.resolve([say(change(id, version, (project) => editShots(project, operations)).answer)]),
  }),
  defineTool({
    name: "motion_edit_media", title: "Edit media of a film", hints: {},
    description: "Adds pictures and videos to a film, replaces one everywhere it is shown, or takes one out. Files are only read. Shots show added media once you set their media.",
    input: z.strictObject({
      id: projectId,
      version: versionInput,
      operation: z.discriminatedUnion("op", [
        z.strictObject({ op: z.literal("add"), files: z.array(z.string().min(1)).min(1).max(12).describe("Full paths, or recording ids.") }),
        z.strictObject({ op: z.literal("replace"), media: z.string().describe("Id of the item in this project."), file: z.string().min(1).describe("Full path, or recording id.") }),
        z.strictObject({ op: z.literal("remove"), media: z.string() }),
      ]),
    }),
    run: async ({ id, version, operation }, call): Promise<readonly AiContent[]> => {
      const files = operation.op === "add" ? operation.files : operation.op === "replace" ? [operation.file] : [];
      const opened = await openMotionReferences(call, files);
      return [say(change(id, version, (project) => {
        if (operation.op === "add") {
          if (project.media.length + opened.length > 40) throw new AiError("Nothing was changed. A film holds up to 40 pictures and videos.");
          return { ...project, media: [...project.media, ...opened] };
        }
        if (!project.media.some((media) => media.id === operation.media)) throw new AiError(`Nothing was changed. There is no media “${operation.media}” in this project.`);
        if (operation.op === "remove") {
          if (project.media.length < 2) throw new AiError("Nothing was changed. A film keeps at least one picture or video.");
          return removeMedia(project, operation.media);
        }
        const [next] = opened;
        return next === undefined ? project : replaceMedia(project, operation.media, next);
      }).answer)];
    },
  }),
  defineTool({
    name: "motion_preview", title: "Look at motion project", hints: { reads: true },
    description: "Shows single frames of a film, as an export draws them. Send two close moments to judge a movement.",
    input: z.strictObject({ id: projectId, atSeconds: timesInput.describe("Up to 6 moments. The middle of the shots when left out.") }),
    run: async ({ id, atSeconds }, call): Promise<readonly AiContent[]> => {
      const project = read(id);
      const [modelPath] = await Promise.all([modelPaths(), reopenMotion(project)]);
      const times = atSeconds ?? shotMiddles(project);
      const frames = await previewMotion({ project, modelPath, times, edge: previewEdge, signal: call.signal });
      return [say(`Frames at ${times.join(", ")} of ${projectSeconds(project).toFixed(2)} seconds.`), ...await Promise.all(frames.map(canvasContent))];
    },
  }),
  defineTool({
    name: "motion_export", title: "Export motion project", hints: {},
    description: "Writes a film to a new mp4 or gif in the user's folder and returns its path. A gif is smaller in size and has fewer frames. Films have no sound.",
    input: z.strictObject({ id: projectId, format: z.enum(["mp4", "gif"]).default("mp4"), name: nameInput, maxMegabytes: megabytesInput }),
    run: async ({ id, format, name, maxMegabytes }, call): Promise<readonly AiContent[]> => {
      const project = read(id);
      if (format === "mp4" && !await canEncodeVideo()) throw new AiError("This computer can't write mp4 videos. Export a gif instead.");
      const [modelPath] = await Promise.all([modelPaths(), reopenMotion(project)]);
      const { path, size, dimensions } = await exportMotion({
        project, format, modelPath, signal: call.signal,
        destination: () => aiBeginExport(call.request, name ?? project.name, format),
        targetBytes: maxMegabytes === undefined || format === "gif" ? null : maxMegabytes * 1_000_000,
        onProgress: (fraction) => call.progress(fraction, "Exporting the film"),
      });
      return [say({ path, bytes: size, width: dimensions.width, height: dimensions.height, seconds: projectSeconds(project) })];
    },
  }),
];
