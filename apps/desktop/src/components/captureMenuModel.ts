import type { CaptureToolbarToolId, SnaphubSettings } from "../domain/settings";
import { getToolbarTool, type ToolbarToolDefinition } from "./toolbarCatalog";
import type { PrimaryItem } from "./useToolbarItems";

const toolFamilies: Record<CaptureToolbarToolId, string> = {
  smart: "Shapes",
  rectangle: "Shapes",
  ellipse: "Shapes",
  line: "Shapes",
  arrow: "Shapes",
  "curved-arrow": "Shapes",
  highlighter: "Draw and write",
  pencil: "Draw and write",
  text: "Draw and write",
  blur: "Focus and hide",
  spotlight: "Focus and hide",
  pixelate: "Focus and hide",
  blackout: "Focus and hide",
  counter: "More tools",
  note: "More tools",
  "scrolling-capture": "More tools",
  undo: "History",
  redo: "History",
};

/** Keys the capture screen itself handles, whatever the toolbar layout is. */
const captureKeys: Partial<Record<CaptureToolbarToolId, string>> = { undo: "Ctrl Z", note: "N" };

/** The key that picks a tool right now, or undefined when only the menu reaches it. */
export function toolShortcut(
  toolId: CaptureToolbarToolId,
  toolbar: SnaphubSettings["toolbar"],
  items: readonly PrimaryItem[],
): string | undefined {
  return toolbar.keys[toolId] ?? captureKeys[toolId] ?? items.find((item) => item.toolId === toolId)?.shortcut;
}

export type MenuGroup =
  /** Rows shown directly in the menu: a lone tool, or Undo and Redo. */
  | { kind: "inline"; id: string; tools: readonly ToolbarToolDefinition[] }
  | { kind: "submenu"; id: string; label: string; tools: readonly ToolbarToolDefinition[] };

/** Turns the user's toolbar groups into named menu entries. Groups have no names of their own. */
export function menuGroups(groups: readonly (readonly CaptureToolbarToolId[])[]): MenuGroup[] {
  const usedNames = new Set<string>();
  return groups.flatMap((group, index): MenuGroup[] => {
    const tools = group.map(getToolbarTool);
    const first = tools[0];
    if (first === undefined) return [];
    const id = `group-${String(index)}`;
    if (tools.length === 1 || group.every((toolId) => toolId === "undo" || toolId === "redo")) {
      return [{ kind: "inline", id, tools }];
    }
    const family = toolFamilies[first.id];
    const isOneFamily = group.every((toolId) => toolFamilies[toolId] === family);
    const label = isOneFamily && !usedNames.has(family)
      ? family
      : `${first.label} and ${String(tools.length - 1)} more`;
    usedNames.add(label);
    return [{ kind: "submenu", id, label, tools }];
  });
}
