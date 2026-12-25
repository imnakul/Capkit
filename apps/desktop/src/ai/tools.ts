import { z } from "zod";
import type { AiContent } from "../domain/ai";
import type { AiCall } from "./call";
import { captureTools } from "./captureTools";
import { describeTools } from "./describe";
import { imageTools } from "./imageTools";
import { mediaTools } from "./mediaTools";
import { motionTools } from "./motionTools";
import { AiError } from "./patch";
import type { AiTool } from "./tool";
import { videoTools } from "./videoTools";

export const aiTools: readonly AiTool[] = [
  ...captureTools, ...describeTools, ...mediaTools, ...imageTools, ...videoTools, ...motionTools,
];

/** The list that ships in `src-tauri/ai-tools.json`, which AI apps see even while CapKit is closed. */
export function toolList(): readonly unknown[] {
  return aiTools.map(({ name, title, description, input, hints }) => ({
    name, title, description,
    inputSchema: z.toJSONSchema(input, { io: "input", reused: "inline" }),
    annotations: {
      title,
      readOnlyHint: hints.reads === true,
      // Nothing is ever deleted or written over, and every edit names the state it worked from.
      destructiveHint: false,
      idempotentHint: hints.reads === true || hints.repeatable === true,
      openWorldHint: hints.online === true,
    },
  }));
}

/** @throws {AiError} with a reason written for the AI app. */
export async function runAiTool(name: string, args: unknown, call: AiCall): Promise<readonly AiContent[]> {
  const tool = aiTools.find((entry) => entry.name === name);
  if (tool === undefined) throw new AiError(`This version of CapKit has no tool “${name}”. Restart your connection to CapKit to get its current tools.`);
  return tool.run(args, call);
}
