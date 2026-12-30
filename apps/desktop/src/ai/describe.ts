import { z } from "zod";
import type { AiContent } from "../domain/ai";
import { animatedStyles, backgroundPalettes } from "../domain/animatedBackgrounds";
import { deviceCatalogue } from "../domain/devices";
import { shotSchema } from "../domain/motionProject";
import { motionTemplates } from "../domain/motionTemplates";
import { backgroundPresets } from "../domain/showcase";
import { imageRanges } from "./design";
import { designSchema } from "./imageTools";
import { motionRanges, motionSettingsSchema } from "./motionTools";
import { outline } from "./outline";
import { defineTool, say, type AiTool } from "./tool";
import { videoRanges, videoSettingsSchema } from "./videoTools";

const topics = ["studio_image", "studio_video", "motion", "motion_shots", "choices"] as const;
type Topic = (typeof topics)[number];

const styling = `Send only what changes, nested as below. Colours are written like #1b1836.
Files are named by their full path: scene.background {"kind":"image","path":"C:\\\\…"} or frame.mockup {"path":"C:\\\\…"}. CapKit fills in the rest of a new device, mockup or animated background.
Use either frame.device or frame.mockup. null takes it away. describe {"topic":"choices"} lists devices, finishes and backgrounds.`;

function choices(): string {
  return [
    "Backgrounds, scene.background {\"kind\":\"preset\",\"id\":…}:",
    ...backgroundPresets.map(({ id, label }) => `- ${id}: ${label}`),
    "Moving backgrounds, scene.background {\"kind\":\"animated\",\"id\":…,\"colors\":[4 colours]}:",
    ...animatedStyles.map(({ id, label }) => `- ${id}: ${label}`),
    "Palettes for them:",
    ...backgroundPalettes.map(({ label, colors }) => `- ${label}: ${JSON.stringify(colors)}`),
    "Devices, frame.device {\"id\":…,\"finish\":…}:",
    ...deviceCatalogue.map(({ id, name, finishes }) => `- ${id}: ${name}. Finishes: ${finishes.map((finish) => finish.id).join(", ")}`),
    "Photos of devices and 3D devices: list_packs.",
  ].join("\n");
}

function describeTopic(topic: Topic): string {
  switch (topic) {
    case "studio_image": return `${styling}\n\nSettings of studio_image_edit, in \`design\`:\n${outline(designSchema, imageRanges)}`;
    case "studio_video": return `${styling}\n\nSettings of studio_video_edit; everything under \`look\` goes in its \`look\` argument:\n${outline(videoSettingsSchema, videoRanges)}`;
    case "motion": return [
      "Templates for motion_create:",
      ...motionTemplates.map(({ id, description, aspect, media, loops }) => `- ${id}: ${description} ${aspect}, made for ${String(media)} ${media === 1 ? "item" : "items"}${loops ? ", repeats without a jump" : ""}.`),
      "", styling, "`model` shows the first item on a 3D device instead of a flat one; null takes it away.",
      "", "Settings of motion_edit, in `settings`:", outline(motionSettingsSchema, motionRanges),
    ].join("\n");
    case "motion_shots": return [
      "A shot in motion_edit_shots, in `shot`. Send only what differs.",
      "media: ids of the project's media; the first one leads. focus: the part of the first item the camera moves in on, as shares of it (0 to 1); null for none.",
      "moveStart and moveSeconds: when the camera sets off to the focus area (or stands up, with rise) and how long it takes. null follows the length of the shot, so a longer shot moves slower. joinLength: seconds a glide or dissolve takes; null for the usual.",
      "pace: smooth is the usual one. fixed is the short, quick move of older films; it ignores moveStart and moveSeconds.",
      "keys: exact camera positions in place of angle, move and feel; null to let those decide. through: the camera passes that position without stopping.",
      "Leave id out. A new title needs only its text; null takes it away.", "", outline(shotSchema),
    ].join("\n");
    case "choices": return choices();
  }
}

export const describeTools: readonly AiTool[] = [
  defineTool({
    name: "describe", title: "Describe settings", hints: { reads: true },
    description: "Every setting of one kind of project with its choices and limits. Read it once before your first edit of that kind.",
    input: z.strictObject({ topic: z.enum(topics) }),
    run: ({ topic }): Promise<readonly AiContent[]> => Promise.resolve([say(describeTopic(topic))]),
  }),
];
