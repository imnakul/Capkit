import { convertFileSrc } from "@tauri-apps/api/core";
import { animatedBackground, animatedBackgroundIds } from "../domain/animatedBackgrounds";
import { defaultDeviceSettings } from "../domain/deviceSettings";
import { deviceEntry } from "../domain/devices";
import { findMockupPhoto, photoMockup } from "../domain/mockupPacks";
import { newMockup } from "../domain/mockups";
import { mockupSettingsSchema } from "../domain/mockupSettings";
import { maxCropInset, type FrameSettings, type SceneSettings } from "../domain/showcase";
import { aiOpenMedia } from "../lib/aiTauri";
import { decodeBackgroundImage, rememberBackgroundImage } from "../lib/backgroundLibrary";
import { findMockupScreen, rememberMockup } from "../lib/mockupLibrary";
import { svgPath } from "../lib/svgPicture";
import { listStudioPacks } from "../lib/tauri";
import type { AiCall } from "./call";
import { AiError, isJson, mergeJson, type Json, type Range, type Ranges } from "./patch";

/* What Studio's image side, its video side and Motion have in common: the backdrop and the frame. */

const percent: Range = [0, 100];

function under(prefix: string, ranges: Ranges): Ranges {
  return Object.fromEntries(Object.entries(ranges).map(([path, range]) => [`${prefix}.${path}`, range]));
}

const effects: Ranges = { "effects.noise": percent, "effects.texture": percent, "effects.vignette": percent, "effects.spotlight": percent };

const sceneRanges: Ranges = {
  backgroundBlur: [0, 40], overlayStrength: [0, 90], cornerRadius: [0, 64],
  paddingTop: [0, 200], paddingRight: [0, 200], paddingBottom: [0, 200], paddingLeft: [0, 200],
  customAspectWidth: [1, 64], customAspectHeight: [1, 64], ...effects,
};

const frameRanges: Ranges = { borderWidth: [0, 24], shadow: percent, shadowSpread: percent };

/** The limits of Studio's own sliders. */
export const imageRanges: Ranges = {
  ...under("image", {
    zoom: [40, 220], offsetX: [-200, 200], offsetY: [-200, 200], straighten: [-15, 15], tiltX: [-30, 30], tiltY: [-30, 30],
    brightness: [50, 160], contrast: [50, 160], saturation: [0, 200],
    "crop.top": [0, maxCropInset], "crop.right": [0, maxCropInset], "crop.bottom": [0, maxCropInset], "crop.left": [0, maxCropInset],
    ...effects,
  }),
  ...under("scene", sceneRanges),
  ...under("frame", frameRanges),
};

const lookRanges: Ranges = {
  ...under("scene", sceneRanges),
  ...under("frame", frameRanges),
  ...effects,
  "cursor.size": [60, 220], "cursor.smoothing": [0, 95], "cursor.motionBlur": percent,
  "camera.size": [10, 45], "camera.margin": [0, 200], "camera.position.x": [0, 1], "camera.position.y": [0, 1],
  "zoom.scale": [1.1, 3], "zoom.leadSeconds": [0, 1], "zoom.holdSeconds": [0, 3], "zoom.bridgeSeconds": [0, 5], "zoom.transitionSeconds": [0.1, 2], "zoom.motionBlur": percent,
  "click.size": [40, 250], "click.strength": [20, 200], "click.duration": [0.2, 2],
  "tilt.strength": [10, 100], "magnifier.size": [15, 70], "magnifier.zoom": [1.2, 4], "keystrokes.size": [60, 200],
  "audio.systemVolume": [0, 150], "audio.microphoneVolume": [0, 150],
};

export function lookRangesAt(key: string): Ranges {
  return under(key, lookRanges);
}

/** Addresses of files only work inside this page, so they are left out of what an AI app reads. */
export function withoutAddresses(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutAddresses);
  if (!isJson(value)) return value;
  const inner = value.kind === "image" && "url" in value ? Object.entries(value).filter(([key]) => key !== "url") : Object.entries(value);
  return Object.fromEntries(inner.map(([key, entry]) => [key, withoutAddresses(entry)]));
}

type Style = { readonly scene: SceneSettings; readonly frame: FrameSettings };

/* -------------------------------------------------------------------------- */
/* Files                                                                       */
/* -------------------------------------------------------------------------- */

async function picture(call: AiCall, path: string, what: string): Promise<{ path: string; name: string; url: string; width: number; height: number }> {
  const media = await aiOpenMedia(call.request, path);
  if (media.kind !== "image") throw new AiError(`${what} has to be a picture, and ${media.name} is a video.`);
  const url = convertFileSrc(svgPath(media.path));
  const bitmap = await decodeBackgroundImage(url).catch(() => { throw new AiError(`${media.name} could not be read as a picture.`); });
  const { width, height } = bitmap;
  bitmap.close();
  return { path: media.path, name: media.name, url, width, height };
}

async function mockupBase(call: AiCall, path: string, placed: boolean): Promise<Json> {
  const file = await picture(call, path, "A mockup");
  const pack = (await listStudioPacks()).find((item) => item.path !== null && item.path.toLowerCase() === file.path.toLowerCase());
  const photo = findMockupPhoto(pack?.id ?? null);
  if (photo !== null) return photoMockup(photo, file.path);
  const screen = await findMockupScreen(file.url);
  if (screen === null && !placed) {
    throw new AiError("This mockup has no see-through screen to find. Look at it with view_media and send frame.mockup.corners too: the top left, top right, bottom right and bottom left corners of its screen as {x, y} shares of the picture (0 to 1).");
  }
  return newMockup({ path: file.path, name: file.name, width: file.width, height: file.height }, screen);
}

/**
 * Opens the files a style names, so the rest of the edit can happen at once.
 * Takes and returns a patch with `scene` and `frame`.
 */
export async function openStyleFiles(call: AiCall, patch: Json): Promise<Json> {
  let ready = patch;
  const { scene, frame } = patch;
  const background = isJson(scene) ? scene.background : undefined;
  if (isJson(background) && typeof background.path === "string") {
    const file = await picture(call, background.path, "A background");
    ready = { ...ready, scene: { ...(isJson(scene) ? scene : {}), background: { kind: "image", path: file.path, url: file.url } } };
  }
  const mockup = isJson(frame) ? frame.mockup : undefined;
  if (isJson(mockup) && typeof mockup.path === "string") {
    const base = await mockupBase(call, mockup.path, mockup.corners !== undefined);
    ready = { ...ready, frame: { ...(isJson(frame) ? frame : {}), mockup: mergeJson(base, { ...mockup, path: base.path }) } };
  }
  return ready;
}

/** Keeps the files of an edit in Studio's own lists, as choosing them by hand does. */
export function rememberStyleFiles(before: Style, after: Style): void {
  const { background } = after.scene;
  const old = before.scene.background;
  if (background.kind === "image" && (old.kind !== "image" || old.path !== background.path)) rememberBackgroundImage(window.localStorage, background.path);
  const { mockup } = after.frame;
  if (mockup !== null && mockup.path !== before.frame.mockup?.path) rememberMockup(mockup);
}

/* -------------------------------------------------------------------------- */
/* Completing an edit                                                          */
/* -------------------------------------------------------------------------- */

const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const gradient = /^(?:repeating-)?(?:linear|radial|conic)-gradient\(/i;

function completeBackground(current: SceneSettings["background"], patch: Json): Json {
  const kind = patch.kind ?? current.kind;
  const { value } = patch;
  if (kind === "color" && typeof value === "string" && !hex.test(value)) throw new AiError("Nothing was changed. scene.background.value should be a colour like #1b1836.");
  // Anything that loads from an address stays out: a style never reaches the internet.
  if (kind === "gradient" && typeof value === "string" && (!gradient.test(value) || /url\s*\(|image\s*\(|image-set|[;{}\\]/i.test(value))) {
    throw new AiError("Nothing was changed. scene.background.value should be one CSS gradient, such as linear-gradient(135deg, #1b1836, #5b4bd6).");
  }
  if (kind !== "animated") return patch;
  const id = animatedBackgroundIds.find((entry) => entry === patch.id);
  if (id === undefined || (current.kind === "animated" && current.id === id)) return patch;
  return { ...animatedBackground(id), ...patch };
}

function completeDevice(current: FrameSettings["device"], patch: Json): Json {
  const id = typeof patch.id === "string" ? patch.id : current?.id ?? defaultDeviceSettings.id;
  const entry = deviceEntry(id);
  if (entry === null) throw new AiError(`Nothing was changed. There is no device “${id}”. describe {"topic":"choices"} lists them.`);
  const finish = patch.finish ?? (current?.id === id ? current.finish : "");
  if (finish !== "" && !entry.finishes.some((item) => item.id === finish)) {
    throw new AiError(`Nothing was changed. ${entry.name} comes in: ${entry.finishes.map((item) => item.id).join(", ")}.`);
  }
  return { ...(current ?? defaultDeviceSettings), ...patch, id, finish };
}

/** Fills in what a control would fill in: a new device's usual settings, an animated background's palette. */
export function completeStyle(current: Style, patch: Json): Json {
  let ready = patch;
  const { scene, frame } = patch;
  if (isJson(scene) && isJson(scene.background)) {
    ready = { ...ready, scene: { ...scene, backgroundEnabled: true, ...scene, background: completeBackground(current.scene.background, scene.background) } };
  }
  if (isJson(frame) && (isJson(frame.device) || isJson(frame.mockup))) {
    const { device, mockup } = frame;
    if (isJson(device) && isJson(mockup)) throw new AiError("Nothing was changed. Use either frame.device or frame.mockup, not both.");
    if (isJson(mockup) && mockup.path === undefined && current.frame.mockup === null) throw new AiError("Nothing was changed. frame.mockup needs the path of a mockup picture.");
    if (isJson(mockup)) {
      const checked = mockupSettingsSchema.safeParse(mergeJson(current.frame.mockup, mockup));
      if (!checked.success) throw new AiError(`Nothing was changed. frame.mockup: ${checked.error.issues.map((issue) => `${issue.path.map(String).join(".")} ${issue.message}`).join("; ")}`);
    }
    ready = {
      ...ready,
      frame: {
        frameEnabled: true, ...frame,
        ...(isJson(device) ? { device: completeDevice(current.frame.device, device), mockup: null } : { mockup, device: null }),
      },
    };
  }
  return ready;
}
