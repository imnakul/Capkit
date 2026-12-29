import { z } from "zod";
import { recordingArtifactsSchema } from "./recording";
import { frameSettingsSchema, imageSettingsSchema, sceneSettingsSchema, type Size } from "./showcase";
import { videoSceneSchema } from "./videoScene";

/*
 * A Motion project: a list of shots of screenshots and recordings.
 *
 * The user edits shots. `motionCamera.ts` turns each one into keyframes.
 */

export const motionAspects = [
  { id: "16:9", label: "Wide", hint: "Websites, YouTube", width: 1920, height: 1080 },
  { id: "1:1", label: "Square", hint: "Feeds", width: 1080, height: 1080 },
  { id: "4:5", label: "Portrait", hint: "Instagram", width: 1080, height: 1350 },
  { id: "9:16", label: "Tall", hint: "Reels, Shorts", width: 1080, height: 1920 },
] as const;

const aspectSchema = z.enum(["16:9", "1:1", "4:5", "9:16"]);
export type MotionAspect = z.infer<typeof aspectSchema>;

export const motionLayouts = ["single", "pair", "trio", "stack", "wall"] as const;
export type MotionLayout = (typeof motionLayouts)[number];

/** How many different items each arrangement can show, and how many it needs to look full. */
export const layoutRoom: Readonly<Record<MotionLayout, { readonly most: number; readonly full: number }>> = {
  single: { most: 1, full: 1 },
  pair: { most: 2, full: 2 },
  trio: { most: 3, full: 3 },
  stack: { most: 5, full: 3 },
  wall: { most: 12, full: 6 },
};

export const motionAngles = ["front", "left", "right", "hero", "low", "side", "tabletop", "isometric"] as const;
export type MotionAngle = (typeof motionAngles)[number];

export const motionMoves = ["still", "push", "pull", "orbit", "sway", "drift", "rise"] as const;
export type MotionMove = (typeof motionMoves)[number];

export const motionFeels = ["calm", "natural", "snappy"] as const;
export type MotionFeel = (typeof motionFeels)[number];

export const motionEases = ["steady", "glide", "soft", "swift", "calm", "natural", "snappy"] as const;
export type MotionEase = (typeof motionEases)[number];

/** `fixed` is the timing films had before it could be set. They keep it, so they still look the way they were saved. */
export const motionPaces = ["fixed", "smooth"] as const;

export const motionJoins = ["cut", "dissolve", "glide"] as const;
export type MotionJoin = (typeof motionJoins)[number];

export const motionEntrances = ["none", "rise", "pop"] as const;
export type MotionEntrance = (typeof motionEntrances)[number];

export const titlePlaces = ["top", "center", "bottom"] as const;
export const titleMotions = ["rise", "words", "type", "fade"] as const;

export const motionModels = [
  { id: "phone", pack: "model-phone", name: "Phone", turn: "portrait" },
  { id: "tablet", pack: "model-tablet", name: "Tablet", turn: "portrait" },
  { id: "laptop", pack: "model-laptop", name: "Laptop", turn: "landscape" },
  { id: "monitor", pack: "model-monitor", name: "Monitor", turn: "landscape" },
] as const;
export type MotionModelId = (typeof motionModels)[number]["id"];

export const modelFinishes = ["graphite", "silver", "sand", "blue"] as const;
export type ModelFinish = (typeof modelFinishes)[number];

export const shotLength = { min: 0.5, max: 30 } as const;
/** Seconds. */
export const shortestMove = 0.2;
export const shotLimit = 40;
export const zoomRange = { min: 0.3, max: 8 } as const;

const share = z.number().min(0).max(1);
const percent = z.number().min(0).max(100);

export const poseSchema = z.object({
  /** Degrees. Positive turns the right edge away. */
  yaw: z.number().min(-180).max(180),
  /** Degrees. Positive leans the top away. */
  pitch: z.number().min(-85).max(85),
  roll: z.number().min(-180).max(180),
  zoom: z.number().min(zoomRange.min).max(zoomRange.max),
  /** The point in the middle of the stage, as a share of the first item. It may lie outside of it. */
  x: z.number().min(-4).max(5),
  y: z.number().min(-4).max(5),
});
export type Pose = z.infer<typeof poseSchema>;

export const keyframeSchema = z.object({
  id: z.string().min(1),
  /** Share of the shot. */
  at: share,
  pose: poseSchema,
  /** How the camera travels here from the keyframe before. */
  ease: z.enum(motionEases),
  /** The camera moves on through this one instead of stopping at it. */
  through: z.boolean().default(false),
});
export type Keyframe = z.infer<typeof keyframeSchema>;

export const focusSchema = z.object({ x: share, y: share, width: z.number().min(0.02).max(1), height: z.number().min(0.02).max(1) });
/** A part of the picture, in shares of it. */
export type FocusArea = z.infer<typeof focusSchema>;

export const shotTitleSchema = z.object({
  text: z.string().max(120),
  note: z.string().max(200),
  place: z.enum(titlePlaces),
  motion: z.enum(titleMotions),
  color: z.string(),
  /** Percent of the usual size. */
  size: z.number().min(40).max(200),
});
export type ShotTitle = z.infer<typeof shotTitleSchema>;

export const shotSchema = z.object({
  id: z.string().min(1),
  seconds: z.number().min(shotLength.min).max(shotLength.max),
  /** The first one leads: the focus area lies on it. */
  media: z.array(z.string()).min(1).max(12),
  layout: z.enum(motionLayouts),
  angle: z.enum(motionAngles),
  move: z.enum(motionMoves),
  focus: focusSchema.nullable(),
  feel: z.enum(motionFeels),
  pace: z.enum(motionPaces).default("fixed"),
  /** Seconds before the camera sets off to the focus area, or stands up. Null follows the length of the shot. */
  moveStart: z.number().min(0).max(shotLength.max).nullable().default(null),
  /** Seconds that move takes. Null fills most of the shot. */
  moveSeconds: z.number().min(shortestMove).max(shotLength.max).nullable().default(null),
  join: z.enum(motionJoins),
  /** Seconds the join takes, up to half of either shot. Null for the usual length. */
  joinLength: z.number().min(shortestMove).max(shotLength.max / 2).nullable().default(null),
  entrance: z.enum(motionEntrances),
  title: shotTitleSchema.nullable(),
  /** Seconds into the video, or null to continue where it stopped. */
  videoStart: z.number().min(0).nullable(),
  /** Null while the simple controls decide the camera. */
  keys: z.array(keyframeSchema).min(1).max(60).nullable(),
});
export type Shot = z.infer<typeof shotSchema>;

export const motionMediaSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("image"),
    id: z.string().min(1),
    path: z.string().min(1),
    name: z.string(),
    width: z.number().positive(),
    height: z.number().positive(),
    /** Crop, turn and colour from Studio. */
    edits: imageSettingsSchema.nullable(),
  }),
  z.object({ kind: z.literal("video"), id: z.string().min(1), name: z.string(), recording: recordingArtifactsSchema }),
]);
export type MotionMedia = z.infer<typeof motionMediaSchema>;

export const motionStyleSchema = z.object({ scene: sceneSettingsSchema, frame: frameSettingsSchema });
export type MotionStyle = z.infer<typeof motionStyleSchema>;

export const motionProjectSchema = z.object({
  version: z.literal(1),
  id: z.string().min(1),
  name: z.string().max(80),
  updatedAt: z.number(),
  /** Grows with every save, so an outdated change can be told apart. */
  revision: z.number().int().nonnegative(),
  aspect: aspectSchema,
  fps: z.union([z.literal(30), z.literal(60)]),
  /** Twice the pixels on each side. */
  uhd: z.boolean(),
  /** Studio's whole design: backdrop, device or mockup, pointer, clicks. */
  look: videoSceneSchema,
  model: z.object({
    id: z.enum(["phone", "tablet", "laptop", "monitor"]),
    finish: z.enum(modelFinishes),
    /** Lying on its long side. Phones and tablets only. */
    sideways: z.boolean(),
    fit: z.enum(["fill", "fit"]),
    focusX: percent,
    focusY: percent,
  }).nullable(),
  media: z.array(motionMediaSchema).max(40),
  shots: z.array(shotSchema).min(1).max(shotLimit),
  /** Percent of the stage the first item fills. */
  size: z.number().min(30).max(120),
  float: percent,
  motionBlur: percent,
  depth: percent,
  shine: percent,
  /** The Studio design this came from, to offer its later changes. */
  origin: z.object({ kind: z.enum(["image", "video"]), id: z.string(), style: motionStyleSchema }).nullable(),
});
export type MotionProject = z.infer<typeof motionProjectSchema>;
export type MotionModel = NonNullable<MotionProject["model"]>;

export const projectPrefix = "capkit.motion.project.v1.";

export function newId(): string {
  return crypto.randomUUID();
}

export function mediaSize(media: MotionMedia): Size {
  if (media.kind === "video") return { width: media.recording.width, height: media.recording.height };
  const { edits } = media;
  if (edits === null) return { width: media.width, height: media.height };
  const width = media.width * Math.max(0.05, 1 - edits.crop.left - edits.crop.right);
  const height = media.height * Math.max(0.05, 1 - edits.crop.top - edits.crop.bottom);
  return edits.quarterTurns % 2 === 1 ? { width: height, height: width } : { width, height };
}

export function outputSize(project: Pick<MotionProject, "aspect" | "uhd">): Size {
  const { width, height } = motionAspects.find((entry) => entry.id === project.aspect) ?? motionAspects[0];
  const scale = project.uhd ? 2 : 1;
  return { width: width * scale, height: height * scale };
}

export function newShot(media: readonly string[], patch: Partial<Shot> = {}): Shot {
  return {
    id: newId(),
    seconds: 4,
    media: [...media],
    layout: "single",
    angle: "front",
    move: "push",
    focus: null,
    feel: "natural",
    pace: "smooth",
    moveStart: null,
    moveSeconds: null,
    join: "cut",
    joinLength: null,
    entrance: "none",
    title: null,
    videoStart: null,
    keys: null,
    ...patch,
  };
}

/** The items of a shot after its arrangement changed: the ones it had, then others from the project while there is room. */
export function mediaForLayout(project: Pick<MotionProject, "media">, current: readonly string[], layout: MotionLayout): string[] {
  const { most, full } = layoutRoom[layout];
  const others = project.media.map((media) => media.id).filter((id) => !current.includes(id));
  return [...current, ...others.slice(0, Math.max(0, full - current.length))].slice(0, most);
}

export const defaultTitle: ShotTitle = { text: "", note: "", place: "top", motion: "rise", color: "#ffffff", size: 100 };

/* -------------------------------------------------------------------------- */
/* Time                                                                        */
/* -------------------------------------------------------------------------- */

export type PlacedShot = { readonly shot: Shot; readonly start: number; readonly end: number };

export function placeShots(shots: readonly Shot[]): readonly PlacedShot[] {
  let start = 0;
  return shots.map((shot) => {
    const placed = { shot, start, end: start + shot.seconds };
    start = placed.end;
    return placed;
  });
}

export function projectSeconds(project: Pick<MotionProject, "shots">): number {
  return project.shots.reduce((total, shot) => total + shot.seconds, 0);
}

export function shotIndexAt(placed: readonly PlacedShot[], time: number): number {
  const index = placed.findIndex((entry) => time < entry.end);
  return index < 0 ? Math.max(0, placed.length - 1) : index;
}

/** Seconds into a video at `local` seconds into a shot. The last frame holds after the end. */
export function videoTime(project: Pick<MotionProject, "shots" | "media">, shotIndex: number, mediaId: string, local: number): number {
  const media = project.media.find((entry) => entry.id === mediaId);
  if (media?.kind !== "video") return 0;
  let from = 0;
  for (let index = shotIndex; index >= 0; index -= 1) {
    const shot = project.shots[index];
    if (shot?.media.includes(mediaId) !== true) continue;
    if (index < shotIndex) from += shot.seconds;
    if (shot.videoStart !== null) { from += shot.videoStart; break; }
  }
  // The very last frame often cannot be decoded.
  const last = Math.max(0, media.recording.durationSeconds - 1 / Math.max(1, media.recording.fps));
  return Math.min(last, Math.max(0, from + local));
}

/* -------------------------------------------------------------------------- */
/* Editing                                                                     */
/* -------------------------------------------------------------------------- */

export function patchShot(project: MotionProject, id: string, patch: Partial<Shot>): MotionProject {
  return { ...project, shots: project.shots.map((shot) => shot.id === id ? { ...shot, ...patch } : shot) };
}

export function insertShot(project: MotionProject, after: string | null, shot: Shot): MotionProject {
  if (project.shots.length >= shotLimit) return project;
  const index = project.shots.findIndex((entry) => entry.id === after);
  const at = index < 0 ? project.shots.length : index + 1;
  return { ...project, shots: [...project.shots.slice(0, at), shot, ...project.shots.slice(at)] };
}

/** A project always keeps one shot. */
export function removeShot(project: MotionProject, id: string): MotionProject {
  return project.shots.length < 2 ? project : { ...project, shots: project.shots.filter((shot) => shot.id !== id) };
}

export function moveShot(project: MotionProject, id: string, by: -1 | 1): MotionProject {
  const from = project.shots.findIndex((shot) => shot.id === id);
  const to = from + by;
  const shot = project.shots[from];
  if (shot === undefined || to < 0 || to >= project.shots.length) return project;
  const rest = project.shots.filter((entry) => entry.id !== id);
  return { ...project, shots: [...rest.slice(0, to), shot, ...rest.slice(to)] };
}

/** Takes media out of the project. Shots that only showed it fall back to the first one left. */
export function removeMedia(project: MotionProject, id: string): MotionProject {
  const media = project.media.filter((entry) => entry.id !== id);
  const [first] = media;
  if (first === undefined) return project;
  return {
    ...project,
    media,
    shots: project.shots.map((shot) => {
      if (!shot.media.includes(id)) return shot;
      const left = shot.media.filter((entry) => entry !== id);
      return { ...shot, media: left.length === 0 ? [first.id] : left, focus: shot.media[0] === id ? null : shot.focus };
    }),
  };
}

/** Swaps the file behind a media item, wherever it is used. */
export function replaceMedia(project: MotionProject, id: string, next: MotionMedia): MotionProject {
  return { ...project, media: project.media.map((entry) => entry.id === id ? { ...next, id } : entry) };
}

/* -------------------------------------------------------------------------- */
/* Storage                                                                     */
/* -------------------------------------------------------------------------- */

function parseProject(raw: string | null): MotionProject | null {
  if (raw === null) return null;
  try {
    const parsed = motionProjectSchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function readMotionProject(storage: Pick<Storage, "getItem">, id: string): MotionProject | null {
  return parseProject(storage.getItem(projectPrefix + id));
}

/** Newest first. An entry that cannot be read is left alone and not listed. */
export function listMotionProjects(storage: Storage): readonly MotionProject[] {
  const projects: MotionProject[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key?.startsWith(projectPrefix) !== true) continue;
    const project = parseProject(storage.getItem(key));
    if (project !== null) projects.push(project);
  }
  return projects.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** @throws when the storage is full. */
export function saveMotionProject(storage: Pick<Storage, "setItem">, project: MotionProject, now: number): MotionProject {
  const saved = { ...project, updatedAt: now, revision: project.revision + 1 };
  storage.setItem(projectPrefix + project.id, JSON.stringify(saved));
  return saved;
}

export function deleteMotionProject(storage: Pick<Storage, "removeItem">, id: string): void {
  storage.removeItem(projectPrefix + id);
}
