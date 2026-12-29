import type { z } from "zod";
import { zoomFeelSettings, zoomFeels } from "../domain/studioCamera";
import { videoSceneSchema, zoomSettingsSchema, type VideoScene } from "../domain/videoScene";
import type { AiCall } from "./call";
import { completeStyle, openStyleFiles } from "./design";
import { isJson, type Json } from "./patch";

/* The design of a video or a motion film, without what only older projects use. */

export const lookSchema = videoSceneSchema.omit({ version: true, trim: true }).extend({ zoom: zoomSettingsSchema.omit({ manual: true }) });
export type LookView = z.infer<typeof lookSchema>;

export function lookOf(scene: VideoScene): LookView {
  return lookSchema.parse(scene);
}

export function withLook(scene: VideoScene, look: LookView): VideoScene {
  return { ...scene, ...look, zoom: { ...scene.zoom, ...look.zoom } };
}

/** Opens the files that `patch.look` names. */
export async function openLookFiles(call: AiCall, patch: Json): Promise<Json> {
  return isJson(patch.look) ? { ...patch, look: await openStyleFiles(call, patch.look) } : patch;
}

export function completeLook(current: LookView, patch: Json): Json {
  const { look } = patch;
  if (!isJson(look)) return patch;
  const styled = completeStyle(current, look);
  const { zoom } = styled;
  const feel = isJson(zoom) ? zoomFeels.find((entry) => entry === zoom.feel) : undefined;
  return {
    ...patch,
    look: isJson(zoom) && feel !== undefined ? { ...styled, zoom: { transitionSeconds: zoomFeelSettings[feel].transition, ...zoom } } : styled,
  };
}
