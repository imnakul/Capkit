import { useEffect, useRef } from "react";
import type { ToolId } from "../domain/annotations";
import type { CaptureToolbarToolId, SnaphubSettings } from "../domain/settings";
import { SelectPointer, type CapkitIconComponent } from "./icons";
import type { RailItem } from "./captureActions";
import { getToolbarTool, runToolbarTool, toolbarCatalog, type ToolbarToolDefinition } from "./toolbarCatalog";

export type PrimaryItem = {
  id: string;
  groupIndex?: number;
  /** The tool this button runs: the only one in individual mode, the group's current one in group mode. */
  toolId?: CaptureToolbarToolId;
  label: string;
  icon: CapkitIconComponent;
  active: boolean;
  disabled: boolean;
  shortcut?: string;
  tools: readonly ToolbarToolDefinition[];
  showStyleControls: boolean;
  onSelect: () => void;
};

type ToolbarItemsOptions = {
  activeTool: ToolId;
  canUndo: boolean;
  canRedo: boolean;
  toolbar: SnaphubSettings["toolbar"];
  lastToolByGroup: Readonly<Partial<Record<number, CaptureToolbarToolId>>>;
  openGroupIndex: number | null;
  actionItems: readonly RailItem[];
  /** False while the capture is busy; V, the number keys and own keys do nothing. */
  keyboardEnabled: boolean;
  onToolChange: (tool: ToolId) => void;
  onUndo: () => void;
  onRedo: () => void;
  onScrollCapture: () => void;
  onGroupToolUsed: (groupIndex: number, toolId: CaptureToolbarToolId) => void;
  onOpenGroupChange: (groupIndex: number | null) => void;
};

/**
 * The tools the current layout offers, in slot order, plus their keyboard shortcuts. Shared by the
 * toolbar and the right-click menu so the same keys work whether or not anything is on screen.
 */
export function useToolbarItems({
  activeTool,
  canUndo,
  canRedo,
  toolbar,
  lastToolByGroup,
  openGroupIndex,
  actionItems,
  keyboardEnabled,
  onToolChange,
  onUndo,
  onRedo,
  onScrollCapture,
  onGroupToolUsed,
  onOpenGroupChange,
}: ToolbarItemsOptions): { items: readonly PrimaryItem[]; runTool: (toolId: CaptureToolbarToolId) => void } {
  function runTool(toolId: CaptureToolbarToolId): void {
    runToolbarTool(toolId, { onToolChange, onScrollCapture, onUndo, onRedo });
  }

  const groups = toolbar.mode === "individual" ? [] : toolbar.groups;

  // A tool picked by shortcut also becomes its group's remembered tool.
  useEffect(() => {
    groups.forEach((group, index) => {
      const used = group.find((toolId) => getToolbarTool(toolId).annotationTool === activeTool);
      if (used !== undefined && lastToolByGroup[index] !== used) onGroupToolUsed(index, used);
    });
  }, [activeTool, groups, lastToolByGroup, onGroupToolUsed]);

  const items: PrimaryItem[] = [{
    id: "select",
    label: "Select",
    icon: SelectPointer,
    shortcut: "V",
    active: activeTool === "select",
    disabled: false,
    tools: [],
    showStyleControls: false,
    onSelect: (): void => {
      onToolChange("select");
      onOpenGroupChange(null);
    },
  }];

  if (toolbar.mode === "individual") {
    for (const tool of toolbarCatalog) {
      if (!toolbar.individual[tool.id] || toolbar.verticalTools.includes(tool.id)) continue;
      const active = tool.annotationTool === activeTool;
      items.push({
        id: `tool-${tool.id}`,
        toolId: tool.id,
        label: tool.label,
        icon: tool.icon,
        ...(tool.shortcut === undefined ? {} : { shortcut: tool.shortcut }),
        active,
        disabled: tool.id === "undo" ? !canUndo : tool.id === "redo" ? !canRedo : false,
        tools: [],
        showStyleControls: tool.supportsStyle,
        onSelect: () => runTool(tool.id),
      });
    }
  } else {
    groups.forEach((group, index) => {
      const tools = group.map(getToolbarTool);
      const remembered = lastToolByGroup[index];
      const shown = tools.find((tool) => tool.id === remembered) ?? tools[0];
      if (shown === undefined) return;
      const opensRow = tools.length > 1 || tools.some((tool) => tool.supportsStyle);
      items.push({
        id: `group-${String(index)}`,
        groupIndex: index,
        toolId: shown.id,
        label: `${shown.label} group`,
        icon: shown.icon,
        ...(shown.shortcut === undefined ? {} : { shortcut: shown.shortcut }),
        active: tools.some((tool) => tool.annotationTool === activeTool),
        disabled: false,
        tools,
        showStyleControls: tools.some((tool) => tool.supportsStyle),
        onSelect: () => {
          if (openGroupIndex === index) {
            onOpenGroupChange(null);
            return;
          }
          runTool(shown.id);
          onGroupToolUsed(index, shown.id);
          onOpenGroupChange(opensRow ? index : null);
        },
      });
    });
  }

  // Tools and groups (not finishing actions, which have their own letters) take 1–9, then 0.
  // A tool with its own key keeps it; the rest take the digits nobody claimed, in order.
  const ownKeys = new Map<string, string>(Object.entries(toolbar.keys));
  const claimed = new Set(ownKeys.values());
  const freeNumberKeys = numberKeys.filter((key) => !claimed.has(key));
  let nextNumber = 0;
  for (const item of items.slice(1)) {
    const own = item.toolId === undefined ? undefined : ownKeys.get(item.toolId);
    const key = own ?? freeNumberKeys[nextNumber++];
    if (key !== undefined) item.shortcut = key;
  }

  /** Own keys reach every enabled tool, including the ones behind a group and the ones in the side rail. */
  const ownBindings: { key: string; disabled: boolean; run: () => void }[] = [];
  if (toolbar.mode !== "individual") {
    groups.forEach((group, index) => {
      const opensRow = group.length > 1 || group.some((toolId) => getToolbarTool(toolId).supportsStyle);
      for (const toolId of group) {
        const key = ownKeys.get(toolId);
        if (key === undefined) continue;
        ownBindings.push({
          key,
          disabled: toolId === "undo" ? !canUndo : toolId === "redo" ? !canRedo : false,
          run: () => {
            runTool(toolId);
            onGroupToolUsed(index, toolId);
            onOpenGroupChange(opensRow ? index : null);
          },
        });
      }
    });
  } else {
    for (const tool of toolbarCatalog) {
      const key = ownKeys.get(tool.id);
      if (key === undefined || !toolbar.individual[tool.id]) continue;
      ownBindings.push({
        key,
        disabled: tool.id === "undo" ? !canUndo : tool.id === "redo" ? !canRedo : false,
        run: () => runTool(tool.id),
      });
    }
  }
  const shortcutBindings = useRef(ownBindings);
  useEffect(() => {
    shortcutBindings.current = ownBindings;
  });

  for (const action of actionItems) {
    items.push({
      id: action.id,
      label: action.label,
      icon: action.icon,
      ...(action.shortcut === undefined ? {} : { shortcut: action.shortcut }),
      active: false,
      disabled: action.disabled ?? false,
      tools: [],
      showStyleControls: false,
      onSelect: action.onSelect,
    });
  }

  const shortcutItems = useRef(items);
  useEffect(() => {
    shortcutItems.current = items;
  });

  useEffect(() => {
    if (!keyboardEnabled) return undefined;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (isTypingTarget(event.target)) return;
      const key = event.key.toUpperCase();
      const own = shortcutBindings.current.find((candidate) => candidate.key === key);
      if (own !== undefined) {
        event.preventDefault();
        if (!own.disabled) own.run();
        return;
      }
      const item = shortcutItems.current.find((candidate) => candidate.shortcut === key && !candidate.id.startsWith("action-"));
      if (item === undefined || item.disabled) return;
      event.preventDefault();
      item.onSelect();
    }
    window.addEventListener("keydown", onKeyDown);
    return (): void => window.removeEventListener("keydown", onKeyDown);
  }, [keyboardEnabled]);

  return { items, runTool };
}

const numberKeys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"] as const;

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || (target instanceof HTMLElement && target.isContentEditable);
}
