import { startingToolIdSchema, type StartingToolId } from "../domain/settings";

const LAST_TOOL_KEY = "capkit.capture-last-tool.v1";

/** The drawing tool picked most recently, or null before the first one. Survives a restart. */
export function lastCaptureTool(): StartingToolId | null {
  try {
    return startingToolIdSchema.safeParse(window.localStorage.getItem(LAST_TOOL_KEY)).data ?? null;
  } catch {
    return null;
  }
}

/** Select isn't remembered: people reach for it to adjust something, then want their drawing tool back. */
export function rememberCaptureTool(tool: StartingToolId | "select"): void {
  if (tool === "select") return;
  try {
    window.localStorage.setItem(LAST_TOOL_KEY, tool);
  } catch {
    // Without storage every capture simply starts with Select.
  }
}
