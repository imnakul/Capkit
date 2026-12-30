import { z } from "zod";
import type { AiContent } from "../domain/ai";
import {
  cropForRatio, cropRatios, frameSettingsSchema, imageSettingsSchema, sceneSettingsSchema, textSettingsSchema,
} from "../domain/showcase";
import { aiOpenMedia, aiSaveImage } from "../lib/aiTauri";
import { whenLive, type ImageDesign, type LiveImage } from "../lib/liveEditors";
import type { AiCall } from "./call";
import { completeStyle, imageRanges, openStyleFiles, rememberStyleFiles, withoutAddresses } from "./design";
import { mediaItem, reopenBackground } from "./files";
import { AiError, applyPatch, checkVersion, isJson, versionOf, type Json } from "./patch";
import { blobContent } from "./pictures";
import { changes, defineTool, nameInput, patchInput, say, versionInput, type AiTool } from "./tool";

/* Studio's image side. It draws with the page itself, so it works through the open editor. */

export const designSchema = z.object({ image: imageSettingsSchema, scene: sceneSettingsSchema, frame: frameSettingsSchema, text: textSettingsSchema });

type ImageState = ReturnType<LiveImage["read"]>;

async function editor(call: AiCall): Promise<LiveImage> {
  (await whenLive("dashboard", call.signal)).needImageEditor();
  return whenLive("image", call.signal);
}

function version(state: ImageState): string {
  return versionOf([state.media?.path ?? null, withoutAddresses(state.design)]);
}

function describeState(state: ImageState): Json {
  return {
    picture: state.media === null ? null : { path: state.media.path, ...(state.size ?? {}) },
    version: version(state),
    design: withoutAddresses(state.design),
  };
}

function ready(live: LiveImage): ImageState {
  const state = live.read();
  if (state.media === null) throw new AiError("No picture is open in Studio. Open one with studio_image_open.");
  const busy = live.busy();
  if (busy !== null) throw new AiError(busy);
  return state;
}

function completeCrop(state: ImageState, patch: Json): Json {
  const { image } = patch;
  if (!isJson(image)) return patch;
  if (isJson(image.crop)) return { ...patch, image: { cropRatio: "free", ...image } };
  const ratio = cropRatios.find(({ id }) => id === image.cropRatio)?.ratio ?? null;
  return ratio === null || state.size === null ? patch : { ...patch, image: { ...image, crop: cropForRatio(state.size, ratio) } };
}

export function editDesign(state: ImageState, patch: Json): ImageDesign {
  return applyPatch(designSchema, state.design, completeCrop(state, completeStyle(state.design, patch)), imageRanges);
}

async function draw(live: LiveImage, format: "png" | "jpeg", scale: 1 | 2 | 3, signal: AbortSignal): Promise<Blob> {
  await reopenBackground(ready(live).design.scene);
  ready(live);
  return live.render({ format, scale, signal });
}

export const imageTools: readonly AiTool[] = [
  defineTool({
    name: "studio_image_read", title: "Read Studio image", hints: { reads: true },
    description: "The picture that is open on Studio's image side and all settings of its design.",
    input: z.strictObject({}),
    run: async (_, call): Promise<readonly AiContent[]> => [say(describeState((await editor(call)).read()))],
  }),
  defineTool({
    name: "studio_image_open", title: "Open picture in Studio", hints: { repeatable: true },
    description: "Opens a picture from anywhere on this computer on Studio's image side, in the design that is set there. The file itself is never changed.",
    input: z.strictObject({ path: z.string().min(1).describe("Full path of a png, jpg, webp, bmp, gif, avif or svg file.") }),
    run: async ({ path }, call): Promise<readonly AiContent[]> => {
      const media = await aiOpenMedia(call.request, path);
      if (media.kind !== "image") throw new AiError(`${media.name} is a video. Use studio_video_open for videos.`);
      const live = await editor(call);
      const busy = live.busy();
      if (busy !== null) throw new AiError(busy);
      await live.open(mediaItem(media), call.signal);
      return [say(describeState(live.read()))];
    },
  }),
  defineTool({
    name: "studio_image_edit", title: "Edit Studio image", hints: { repeatable: true },
    description: "Changes the design of the open picture: crop, turn, colour, backdrop, padding, corners, shadow, device or mockup, and text. Send only the settings to change. The user sees the change at once and can undo it. describe {\"topic\":\"studio_image\"} lists every setting.",
    input: z.strictObject({ version: versionInput, design: patchInput.describe("Settings to change, nested as in studio_image_read, such as {\"scene\":{\"cornerRadius\":20}}.") }),
    run: async (args, call): Promise<readonly AiContent[]> => {
      const live = await editor(call);
      const opened = await openStyleFiles(call, args.design);
      const state = ready(live);
      checkVersion(args.version, version(state));
      const next = editDesign(state, opened);
      live.apply(next);
      rememberStyleFiles(state.design, next);
      return [say({ version: version(live.read()), changed: withoutAddresses(changes(state.design, next)) ?? {} })];
    },
  }),
  defineTool({
    name: "studio_image_preview", title: "Look at Studio image", hints: { reads: true },
    description: "Shows the open picture with its design, as an export draws it.",
    input: z.strictObject({}),
    run: async (_, call): Promise<readonly AiContent[]> => [await blobContent(await draw(await editor(call), "jpeg", 1, call.signal))],
  }),
  defineTool({
    name: "studio_image_export", title: "Export Studio image", hints: {},
    description: "Saves the open picture with its design as a new file in the user's folder and returns its path. Nothing is replaced.",
    input: z.strictObject({
      format: z.enum(["png", "jpeg"]).default("png"),
      scale: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2).describe("Size of the picture. 2 is sharp on every screen."),
      name: nameInput,
    }),
    run: async ({ format, scale, name }, call): Promise<readonly AiContent[]> => {
      const live = await editor(call);
      const blob = await draw(live, format, scale, call.signal);
      const fallback = live.read().media?.fileName.replace(/\.[^.]+$/, "") ?? "Studio";
      const path = await aiSaveImage(call.request, name ?? fallback, format === "png" ? "png" : "jpg", new Uint8Array(await blob.arrayBuffer()));
      return [say({ path, bytes: blob.size })];
    },
  }),
];
