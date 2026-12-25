import { deviceArt, placeOnScreen } from "../domain/devices";
import { compileShot, entranceAt, layoutSlots, multiply, rotation, scaling, sortKeys, subjectBox, translation, type Layer, type Matrix, type Subject } from "../domain/motionCamera";
import { mediaSize, motionAspects, type Keyframe, type MotionMedia, type MotionModel, type MotionModelId, type MotionProject, type Shot } from "../domain/motionProject";
import { shownDevice, shownMockup, type Size } from "../domain/showcase";
import type { VideoScene } from "../domain/videoScene";
import { boxOnStage, videoView } from "./videoCompositor";

/*
 * What stands on the stage: flat pictures ("sheets") painted by Studio's own
 * code, or 3D models with the picture on their screen.
 */

export function aspectOf(project: Pick<MotionProject, "aspect">): number {
  const { width, height } = motionAspects.find((entry) => entry.id === project.aspect) ?? motionAspects[0];
  return width / height;
}

/* -------------------------------------------------------------------------- */
/* Sheets                                                                      */
/* -------------------------------------------------------------------------- */

/** Lengths in the look, such as rounded corners, are meant for a stage this high. */
const lookHeight = 1080;

/** Studio's design without the stage around it: the picture reaches the edges of its own canvas. */
export function sheetScene(look: VideoScene, scale: number): VideoScene {
  return {
    ...look,
    scene: { ...look.scene, backgroundEnabled: false, cornerRadius: look.scene.cornerRadius * scale },
    // The outer half of a border falls outside of the sheet.
    frame: { ...look.frame, shadow: 0, shadowSpread: 0, borderWidth: look.frame.borderWidth * 2 * scale },
    tilt: { ...look.tilt, preset: "none" },
    zoom: { ...look.zoom, enabled: false },
  };
}

function sheetShape(look: VideoScene, media: Size): Size {
  const mockup = shownMockup(look.frame);
  if (mockup !== null) return mockup;
  const device = shownDevice(look.frame);
  return (device === null ? null : deviceArt(device, media)) ?? media;
}

/** Every frame asks for the same few subjects, and a look is replaced when it changes. */
const sheetSubjects = new WeakMap<VideoScene, Map<string, Subject>>();

function sheetSubject(look: VideoScene, media: Size): Subject {
  let known = sheetSubjects.get(look);
  if (known === undefined) {
    known = new Map();
    sheetSubjects.set(look, known);
  }
  const key = `${String(media.width)}x${String(media.height)}`;
  const subject = known.get(key) ?? measureSheet(look, media);
  known.set(key, subject);
  return subject;
}

function measureSheet(look: VideoScene, media: Size): Subject {
  const shape = sheetShape(look, media);
  const stage = { width: (shape.width / shape.height) * lookHeight, height: lookHeight };
  const view = videoView(sheetScene(look, 1), media, stage);
  const points = boxOnStage(view, view.media);
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  return {
    ratio: shape.width / shape.height,
    picture: {
      x: left / stage.width,
      y: top / stage.height,
      width: (Math.max(...points.map((point) => point.x)) - left) / stage.width,
      height: (Math.max(...points.map((point) => point.y)) - top) / stage.height,
    },
  };
}

/** Longest edge of a sheet. Every graphics card this app supports takes twice as much. */
const sheetLimit = 4096;

/** `wanted` is how high the subject gets on the export, in pixels. A sheet is never larger than its picture allows. */
export function sheetSize(look: VideoScene, media: Size, subject: Subject, wanted: number): Size {
  const natural = media.height / subject.picture.height;
  // In steps, so that small changes do not paint everything again.
  const step = Math.pow(2, Math.ceil(Math.log2(Math.max(240, wanted)) * 2) / 2);
  const limit = Math.min(sheetLimit, sheetLimit / subject.ratio);
  // A device or border around a small picture still deserves sharp edges.
  const plain = shownDevice(look.frame) === null && shownMockup(look.frame) === null;
  const height = Math.min(limit, step, plain ? natural : Math.max(natural, 1400));
  return { width: Math.max(2, Math.round(height * subject.ratio)), height: Math.max(2, Math.round(height)) };
}

/** How much larger than the reference stage a sheet is drawn. */
export function sheetScale(sheet: Size, box: Size): number {
  return sheet.height / (box.height * lookHeight);
}

/* -------------------------------------------------------------------------- */
/* Models                                                                      */
/* -------------------------------------------------------------------------- */

type Bounds = { readonly left: number; readonly right: number; readonly bottom: number; readonly top: number };
type ModelShape = Bounds & {
  readonly screen: Bounds;
  /** Depth of the middle of the screen, which the camera turns around. */
  readonly depth: number;
  /** Extra room for parts that come toward the camera, in shares of the height. */
  readonly room: { readonly side: number; readonly top: number; readonly bottom: number };
};

/** Measured from the files, so a shot can be planned before its model is loaded. */
const modelShapes: Readonly<Record<MotionModelId, ModelShape>> = {
  phone: {
    left: -0.3761, right: 0.3761, bottom: 0, top: 1.55, depth: 0.0587,
    screen: { left: -0.3436, right: 0.3436, bottom: 0.028, top: 1.5222 }, room: { side: 0, top: 0, bottom: 0 },
  },
  tablet: {
    left: -0.587, right: 0.587, bottom: 0, top: 1.65, depth: 0.0225,
    screen: { left: -0.5298, right: 0.5259, bottom: 0.0572, top: 1.5888 }, room: { side: 0, top: 0, bottom: 0 },
  },
  laptop: {
    left: -0.85, right: 0.85, bottom: 0, top: 1.14, depth: -0.6,
    screen: { left: -0.8237, right: 0.8237, bottom: 0.1133, top: 1.1152 }, room: { side: 0.2, top: 0.06, bottom: 0.34 },
  },
  monitor: {
    left: -0.875, right: 0.875, bottom: 0, top: 1.4373, depth: 0.1877,
    screen: { left: -0.8453, right: 0.8453, bottom: 0.4595, top: 1.4092 }, room: { side: 0.03, top: 0.03, bottom: 0.05 },
  },
};

/** A quarter turn to the left. */
function turned({ left, right, bottom, top }: Bounds): Bounds {
  return { left: -top, right: -bottom, bottom: left, top: right };
}

function modelShape(model: Pick<MotionModel, "id" | "sideways">): ModelShape {
  const shape = modelShapes[model.id];
  return model.sideways ? { ...shape, ...turned(shape), screen: turned(shape.screen) } : shape;
}

/** The model with its room: what the subject box surrounds. */
function modelFrame(model: Pick<MotionModel, "id" | "sideways">): Bounds {
  const { room, ...shape } = modelShape(model);
  const height = shape.top - shape.bottom;
  return {
    left: shape.left - room.side * height,
    right: shape.right + room.side * height,
    bottom: shape.bottom - room.bottom * height,
    top: shape.top + room.top * height,
  };
}

/** The shape of the screen as the picture sees it. */
export function modelScreen(model: Pick<MotionModel, "id" | "sideways">): Size {
  const { screen } = modelShape(model);
  return { width: screen.right - screen.left, height: screen.top - screen.bottom };
}

export function modelSubject(model: MotionModel, media: Size): Subject {
  const frame = modelFrame(model);
  const { screen } = modelShape(model);
  const width = frame.right - frame.left;
  const height = frame.top - frame.bottom;
  const box = placeOnScreen(media, { x: 0, y: 0, width: screen.right - screen.left, height: screen.top - screen.bottom }, model);
  return {
    ratio: width / height,
    picture: {
      x: (screen.left - frame.left + box.x) / width,
      y: (frame.top - screen.top + box.y) / height,
      width: box.width / width,
      height: box.height / height,
    },
    stands: model.id === "laptop" || model.id === "monitor",
  };
}

/** Takes a point of the file to the subject box, whose middle is 0 and whose height is `height`. */
export function modelMatrix(model: Pick<MotionModel, "id" | "sideways">, height: number): Matrix {
  const frame = modelFrame(model);
  const placed = multiply(
    scaling(height / (frame.top - frame.bottom)),
    translation(-(frame.left + frame.right) / 2, -(frame.top + frame.bottom) / 2, -modelShapes[model.id].depth),
  );
  return model.sideways ? multiply(placed, rotation({ yaw: 0, pitch: 0, roll: 90 })) : placed;
}

/* -------------------------------------------------------------------------- */
/* Shots                                                                       */
/* -------------------------------------------------------------------------- */

const nothing: Subject = { ratio: 16 / 9, picture: { x: 0, y: 0, width: 1, height: 1 } };

export function subjectOf(project: Pick<MotionProject, "look" | "model">, media: MotionMedia | undefined): Subject {
  if (media === undefined) return nothing;
  const size = mediaSize(media);
  return project.model === null ? sheetSubject(project.look, size) : modelSubject(project.model, size);
}

export function mediaById(project: Pick<MotionProject, "media">, id: string | undefined): MotionMedia | undefined {
  return project.media.find((entry) => entry.id === id);
}

/** The sorted keyframes a shot plays, made by the user or by its simple controls. */
export function shotKeys(project: MotionProject, shot: Shot): readonly Keyframe[] {
  return sortKeys(compileShot(shot, subjectOf(project, mediaById(project, shot.media[0])), aspectOf(project), project.size));
}

export function shotBox(project: MotionProject, shot: Shot): Size {
  return subjectBox(subjectOf(project, mediaById(project, shot.media[0])).ratio, aspectOf(project), project.size);
}

export type Instance = {
  readonly media: MotionMedia;
  /** Stage heights. */
  readonly box: Size;
  /** Takes the box, with its middle at 0, to its place on the stage. */
  readonly world: Matrix;
  readonly opacity: number;
};

/** Everything one layer shows. */
export function instancesOf(project: MotionProject, layer: Pick<Layer, "shot" | "local">): readonly Instance[] {
  const { shot, local } = layer;
  const box = shotBox(project, shot);
  const slots = layoutSlots(shot.layout, shot.media.length, box, aspectOf(project));
  return slots.flatMap((slot, order): readonly Instance[] => {
    const media = mediaById(project, shot.media[slot.item % shot.media.length]);
    if (media === undefined) return [];
    const { ratio } = subjectOf(project, media);
    // Pictures of another shape stay within the space of the first one.
    const height = Math.min(box.height, box.width / ratio);
    const entrance = entranceAt(shot.entrance, order, local);
    const y = slot.y + slot.travel * (local / shot.seconds - 0.5) + entrance.y;
    const world = multiply(
      translation(slot.x, y, slot.z),
      multiply(rotation({ yaw: slot.yaw, pitch: entrance.pitch, roll: 0 }), scaling(slot.scale * entrance.scale)),
    );
    return [{ media, box: { width: height * ratio, height }, world, opacity: entrance.opacity }];
  });
}
