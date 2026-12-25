import { z } from "zod";

/* What crosses between the page and the service that AI apps talk to. */

export const aiStatusSchema = z.object({
  enabled: z.boolean(),
  state: z.enum(["off", "listening", "error"]),
  error: z.string().nullable(),
  /** Names of the AI apps that are connected right now. */
  clients: z.array(z.string()),
  /** CapKit's own program file, which an AI app starts with `--mcp`. */
  command: z.string(),
});
export type AiStatus = z.infer<typeof aiStatusSchema>;

export const aiRequestSchema = z.object({
  id: z.string().min(1),
  client: z.string(),
  tool: z.string(),
  arguments: z.unknown(),
});
export type AiRequest = z.infer<typeof aiRequestSchema>;

export const aiMediaSchema = z.object({
  path: z.string().min(1),
  name: z.string(),
  kind: z.enum(["image", "video"]),
  sizeBytes: z.number(),
  modifiedAt: z.string(),
});
export type AiMedia = z.infer<typeof aiMediaSchema>;

export const aiFolderSchema = z.object({
  path: z.string(),
  media: z.array(aiMediaSchema),
  folders: z.array(z.string()),
  truncated: z.boolean(),
});
export type AiFolder = z.infer<typeof aiFolderSchema>;

const area = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });

export const aiScreenSchema = z.object({
  number: z.number(),
  name: z.string(),
  bounds: area,
  scale: z.number(),
  isPrimary: z.boolean(),
});
export type AiScreen = z.infer<typeof aiScreenSchema>;

export const aiScreenshotSchema = z.object({ path: z.string().min(1), width: z.number(), height: z.number() });
export type AiScreenshot = z.infer<typeof aiScreenshotSchema>;

export const captureTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("screen"),
    number: z.number().int().positive().optional().describe("Screen number from capkit_status. The main screen when left out."),
    area: area.optional().describe("Part of the screen in physical pixels from its top left corner. The whole screen when left out."),
  }),
  z.object({ kind: z.literal("window"), title: z.string().min(1).describe("All or part of the window's title.") }),
]);
export type CaptureTarget = z.infer<typeof captureTargetSchema>;

export type AiContent =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "image"; readonly mimeType: string; readonly data: string };
