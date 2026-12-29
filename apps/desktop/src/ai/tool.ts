import { z } from "zod";
import type { AiContent } from "../domain/ai";
import type { AiCall } from "./call";
import { AiError, isJson } from "./patch";

export type ToolHints = {
  /** Changes nothing, neither in CapKit nor on disk. */
  readonly reads?: true;
  /** The same call twice does the same as once. */
  readonly repeatable?: true;
  /** Uses the internet. */
  readonly online?: true;
};

export type AiTool = {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly input: z.ZodType;
  readonly hints: ToolHints;
  readonly run: (args: unknown, call: AiCall) => Promise<readonly AiContent[]>;
};

function explain(error: z.ZodError): string {
  return error.issues.slice(0, 12).map((issue) => `- ${issue.path.map(String).join(".") || "arguments"}: ${issue.message}`).join("\n");
}

export function defineTool<T>(tool: Omit<AiTool, "input" | "run"> & {
  readonly input: z.ZodType<T>;
  readonly run: (args: T, call: AiCall) => Promise<readonly AiContent[]>;
}): AiTool {
  return {
    ...tool,
    run: async (args, call): Promise<readonly AiContent[]> => {
      const parsed = tool.input.safeParse(args ?? {});
      if (!parsed.success) throw new AiError(`Nothing was done. Correct the arguments:\n${explain(parsed.error)}`);
      return tool.run(parsed.data, call);
    },
  };
}

export function say(value: unknown): AiContent {
  return { type: "text", text: typeof value === "string" ? value : JSON.stringify(value) };
}

/** What an edit changed, in the shape it was sent. Undefined when both are the same. */
export function changes(before: unknown, after: unknown): unknown {
  if (JSON.stringify(before) === JSON.stringify(after)) return undefined;
  if (!isJson(before) || !isJson(after)) return after;
  const entries = Object.entries(after).map(([key, value]) => [key, changes(before[key], value)] as const).filter(([, value]) => value !== undefined);
  return Object.fromEntries(entries);
}

export const patchInput = z.record(z.string(), z.unknown());
export const versionInput = z.string().min(1).describe("The version from your last read or edit of this project.");
export const nameInput = z.string().min(1).max(80).optional().describe("File name without its extension. A number is added when it is taken.");
export const timesInput = z.array(z.number().min(0)).min(1).max(6).optional();
export const megabytesInput = z.number().min(0.5).max(4000).optional().describe("Keeps an mp4 below this size. Best quality when left out.");

export function percentOf(seconds: number, shares: readonly number[]): number[] {
  return shares.map((share) => Math.round(seconds * share * 100) / 100);
}
