import { z } from "zod";
import { recordingArtifactsSchema, type RecordingArtifacts } from "./recording";
import { videoSceneSchema, type VideoScene } from "./videoScene";
import { easeZoom, zoomFeelSettings, type ZoomFeel } from "./studioCamera";
import { clampFocus, zoomAt, zoomKeyframeSchema, type ZoomKeyframe } from "./zoomKeyframes";

const seconds = z.number().nonnegative();
export const zoomBlockSchema = z.object({
  id: z.string(),
  start: seconds,
  end: seconds,
  scale: z.number().min(1).max(3),
  cx: z.number().min(0).max(1),
  cy: z.number().min(0).max(1),
});
export type ZoomBlock = z.infer<typeof zoomBlockSchema>;

const clipSchema = z.object({
  id: z.string(),
  source: recordingArtifactsSchema,
  start: seconds,
  end: seconds,
  autoZoom: z.boolean(),
  zooms: z.array(zoomBlockSchema),
  dismissed: z.array(z.string()),
  dissolve: seconds.max(1),
  legacyZoom: z.array(zoomKeyframeSchema).optional(),
}).refine((clip) => clip.start < clip.end && clip.end <= clip.source.durationSeconds);
export type StudioClip = z.infer<typeof clipSchema>;

export const studioProjectSchema = z.object({
  version: z.literal(1),
  scene: videoSceneSchema,
  clips: z.array(clipSchema).min(1),
  width: z.number().positive(),
  height: z.number().positive(),
  fps: z.number().positive(),
  fadeIn: seconds.max(1),
  fadeOut: seconds.max(1),
});
export type StudioProject = z.infer<typeof studioProjectSchema>;
export const defaultTransitionSeconds = 0.25;
const draftPrefix = "capkit.studio.project.v1.";

export function newClip(source: RecordingArtifacts, id: string): StudioClip {
  return { id, source, start: 0, end: source.durationSeconds, autoZoom: true, zooms: [], dismissed: [], dissolve: 0 };
}

export function newStudioProject(source: RecordingArtifacts, scene: VideoScene): StudioProject {
  const clip = newClip(source, source.id);
  const start = Math.max(0, Math.min(scene.trim.start, clip.end));
  const end = Math.min(clip.end, scene.trim.end);
  return {
    version: 1,
    scene,
    clips: [{ ...clip, ...(end > start ? { start, end } : {}), autoZoom: scene.zoom.enabled, legacyZoom: scene.zoom.manual }],
    width: source.width,
    height: source.height,
    fps: source.fps,
    fadeIn: 0,
    fadeOut: 0,
  };
}

export function readStudioProject(storage: Pick<Storage, "getItem">, id: string): StudioProject | null {
  try {
    const text = storage.getItem(draftPrefix + id);
    if (text === null) return null;
    const result = studioProjectSchema.safeParse(JSON.parse(text) as unknown);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function saveStudioProject(storage: Storage, id: string, project: StudioProject): void {
  storage.setItem(draftPrefix + id, JSON.stringify(project));
}

export type PositionedClip = {
  readonly clip: StudioClip;
  readonly start: number;
  readonly end: number;
  readonly overlap: number;
};

export function positionClips(clips: readonly StudioClip[]): readonly PositionedClip[] {
  const result: PositionedClip[] = [];
  for (const clip of clips) {
    const previous = result.at(-1);
    const duration = clip.end - clip.start;
    const overlap = previous === undefined ? 0 : Math.min(clip.dissolve, duration / 2, (previous.end - previous.start) / 2);
    const start = (previous?.end ?? 0) - overlap;
    result.push({ clip, start, end: start + duration, overlap });
  }
  return result;
}

export function clipDuration(clips: readonly PositionedClip[]): number {
  return clips.at(-1)?.end ?? 0;
}

export function timelineFade(project: StudioProject, clips: readonly PositionedClip[], time: number): number {
  const duration = clipDuration(clips);
  const first = clips.at(0);
  const last = clips.at(-1);
  if (first === undefined || last === undefined) return 1;
  const fadeIn = Math.min(project.fadeIn, (first.end - first.start) / 2);
  const fadeOut = Math.min(project.fadeOut, (last.end - last.start) / 2);
  return Math.max(0, Math.min(1, fadeIn === 0 ? 1 : time / fadeIn, fadeOut === 0 ? 1 : (duration - time) / fadeOut));
}

export type ClipFrame = { readonly clip: StudioClip; readonly time: number; readonly opacity: number };

export function frameAt(clips: readonly PositionedClip[], time: number): readonly ClipFrame[] {
  const last = clips.at(-1);
  const active = clips.filter((entry) => entry.start <= time && (time < entry.end || entry === last));
  return active.map((entry, index) => ({
    clip: entry.clip,
    time: entry.clip.start + Math.max(0, Math.min(time - entry.start, entry.end - entry.start)),
    opacity: index === 0 || entry.overlap === 0 ? 1 : (time - entry.start) / entry.overlap,
  }));
}

export function patchClip(project: StudioProject, id: string, patch: Partial<StudioClip>): StudioProject {
  return { ...project, clips: project.clips.map((clip) => clip.id === id ? { ...clip, ...patch } : clip) };
}

export function appendClip(project: StudioProject, source: RecordingArtifacts, id: string): StudioProject {
  return { ...project, clips: [...project.clips, newClip(source, id)] };
}

/**
 * Points clip `id` at a replacement source, keeping its trim inside the new
 * file. Returns `project` unchanged when the clip no longer exists, so a
 * relink that finishes after the clip was deleted cannot resurrect it.
 */
export function relinkClip(project: StudioProject, id: string, source: RecordingArtifacts): StudioProject {
  const clip = project.clips.find((entry) => entry.id === id);
  if (clip === undefined) return project;
  const end = Math.min(source.durationSeconds, clip.end);
  return patchClip(project, id, { source, end, start: Math.min(clip.start, Math.max(0, end - 1 / source.fps)) });
}

function fixJoins(previous: readonly StudioClip[], next: readonly StudioClip[]): StudioClip[] {
  const priorNeighbors = new Map(previous.map((clip, index) => [clip.id, previous[index - 1]?.id]));
  return next.map((clip, index) => priorNeighbors.get(clip.id) === next[index - 1]?.id ? clip : { ...clip, dissolve: 0 });
}

export function splitClip(project: StudioProject, id: string, time: number, newId: string): StudioProject {
  const left = project.clips.find((clip) => clip.id === id);
  if (left === undefined) return project;
  const minimum = 1 / left.source.fps;
  if (time < left.start + minimum || time > left.end - minimum) return project;
  return {
    ...project,
    clips: project.clips.flatMap((clip) => clip.id === id
      ? [{ ...clip, end: time }, { ...clip, id: newId, start: time, dissolve: 0 }]
      : [clip]),
  };
}

export function removeClip(project: StudioProject, id: string): StudioProject {
  if (project.clips.length <= 1) return project;
  return { ...project, clips: fixJoins(project.clips, project.clips.filter((clip) => clip.id !== id)) };
}

export function moveClip(project: StudioProject, id: string, offset: -1 | 1): StudioProject {
  const clips = [...project.clips];
  const origin = clips.findIndex((clip) => clip.id === id);
  const destination = origin + offset;
  const clip = clips[origin];
  if (clip === undefined || destination < 0 || destination >= clips.length) return project;
  clips.splice(origin, 1);
  clips.splice(destination, 0, clip);
  return { ...project, clips: fixJoins(project.clips, clips) };
}

export function automaticZoomBlocks(frames: readonly ZoomKeyframe[]): readonly ZoomBlock[] {
  const result: ZoomBlock[] = [];
  let start = 0;
  let focus: ZoomKeyframe | undefined;
  for (const frame of frames) {
    if (frame.scale > 1) {
      focus ??= frame;
    } else if (focus === undefined) {
      start = frame.time;
    } else {
      result.push({ id: String(start), start, end: frame.time, cx: focus.cx, cy: focus.cy, scale: focus.scale });
      focus = undefined;
    }
  }
  return result;
}

export function visibleZooms(clip: StudioClip, automatic: readonly ZoomBlock[]): readonly ZoomBlock[] {
  const suggestions = clip.autoZoom ? automatic.filter((block) => !clip.dismissed.includes(block.id)) : [];
  return [...suggestions, ...clip.zooms].filter((block) => block.end > clip.start && block.start < clip.end);
}

export function zoomForClip(
  clip: StudioClip,
  keyframes: readonly ZoomKeyframe[],
  automatic: readonly ZoomBlock[],
  time: number,
  feel: ZoomFeel = "natural",
): ReturnType<typeof zoomAt> {
  const manual = clip.zooms.findLast((item) => item.start <= time && time < item.end);
  const suggested = clip.autoZoom && automatic.some((item) => item.start <= time && time < item.end && !clip.dismissed.includes(item.id));
  const base = suggested || keyframes.some((item) => item.source === "manual")
    ? zoomAt(keyframes, time, feel)
    : { scale: 1, cx: 0.5, cy: 0.5 };
  if (manual === undefined) return base;

  const length = Math.min(zoomFeelSettings[feel].manualTransition, (manual.end - manual.start) / 2);
  const entering = Math.min(1, (time - manual.start) / length);
  const leaving = Math.min(1, (manual.end - time) / length);
  const progress = Math.min(entering, leaving);
  // Natural keeps the curve zooms added by hand have always used.
  const eased = feel === "natural"
    ? progress * progress * (3 - 2 * progress)
    : leaving < entering ? 1 - easeZoom(feel, 1 - leaving) : easeZoom(feel, entering);
  const scale = base.scale + (manual.scale - base.scale) * eased;
  return {
    scale,
    ...clampFocus(base.cx + (manual.cx - base.cx) * eased, base.cy + (manual.cy - base.cy) * eased, scale),
  };
}
