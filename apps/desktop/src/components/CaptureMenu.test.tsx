import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultAnnotationStyle, type AnnotationStyle, type ToolId } from "../domain/annotations";
import { defaultSnaphubSettings, type CaptureToolbarToolId, type SnaphubSettings } from "../domain/settings";
import type { RailItem } from "./captureActions";
import { CaptureMenu, type CaptureMenuRequest } from "./CaptureMenu";
import { menuGroups } from "./captureMenuModel";
import { SelectPointer } from "./icons";

const byMouse: CaptureMenuRequest = { point: { x: 200, y: 150 }, byKeyboard: false };
const byKeyboard: CaptureMenuRequest = { ...byMouse, byKeyboard: true };
const onCopy = vi.fn();
const onClose = vi.fn();
const onToolChange = vi.fn<(tool: ToolId) => void>();
const onStyleChange = vi.fn<(style: AnnotationStyle) => void>();
const onUndo = vi.fn();
const copyAction: RailItem = { id: "action-copy", label: "Copy", icon: SelectPointer, shortcut: "C", onSelect: onCopy };

type HarnessProps = {
  request?: CaptureMenuRequest | null;
  menuStyle?: "panel" | "list";
  toolbar?: Partial<SnaphubSettings["toolbar"]>;
  initialTool?: ToolId;
};

function Harness({ request = byMouse, menuStyle = "panel", toolbar = {}, initialTool = "select" }: HarnessProps): React.JSX.Element {
  const [activeTool, setActiveTool] = useState<ToolId>(initialTool);
  const [last, setLast] = useState<Partial<Record<number, CaptureToolbarToolId>>>({});
  return (
    <CaptureMenu
      actionItems={[copyAction]}
      activeTool={activeTool}
      canRedo={false}
      canUndo
      keyboardEnabled
      lastToolByGroup={last}
      palette={defaultSnaphubSettings.palette}
      request={request}
      style={defaultAnnotationStyle}
      toolbar={{ ...defaultSnaphubSettings.toolbar, mode: "menu", menuStyle, ...toolbar }}
      viewport={{ width: 1280, height: 720 }}
      onClose={onClose}
      onGroupToolUsed={(index, toolId) => setLast((current) => ({ ...current, [index]: toolId }))}
      onRedo={() => undefined}
      onScrollCapture={() => undefined}
      onStyleChange={onStyleChange}
      onToolChange={(tool) => {
        setActiveTool(tool);
        onToolChange(tool);
      }}
      onUndo={onUndo}
    />
  );
}

afterEach(() => cleanup());

describe("CaptureMenu", () => {
  it("shows nothing while closed but keeps the tool keys working", () => {
    const { container } = render(<Harness request={null} toolbar={{ keys: { arrow: "A" } }} />);
    expect(container).toBeEmptyDOMElement();
    fireEvent.keyDown(window, { key: "a" });
    expect(onToolChange).toHaveBeenLastCalledWith("arrow");
    fireEvent.keyDown(window, { key: "v" });
    expect(onToolChange).toHaveBeenLastCalledWith("select");
  });

  it("closes on a left press beside it, and only a press on the selection carries on", () => {
    const onPress = vi.fn();
    render(
      <div onPointerDown={onPress}>
        <div data-capture-interactive="true" data-testid="selection" />
        <div data-testid="backdrop" />
        <Harness />
      </div>,
    );
    const selection = screen.getByTestId("selection");
    fireEvent.pointerDown(screen.getByRole("dialog", { name: "Capture menu" }), { button: 0 });
    fireEvent.pointerDown(selection, { button: 2 });
    expect(onClose).not.toHaveBeenCalled();
    onPress.mockClear();
    fireEvent.pointerDown(selection, { button: 0 });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(screen.getByTestId("backdrop"), { button: 0 });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it.each(["panel", "list"] as const)("leaves out every style option in the %s look when they are off", (menuStyle) => {
    const view = render(<Harness menuStyle={menuStyle} />);
    const styleOptions = (): HTMLElement | null => menuStyle === "panel"
      ? screen.queryByRole("group", { name: "Tool properties" })
      : screen.queryByRole("menuitem", { name: "Color and size" });
    expect(styleOptions()).not.toBeNull();
    view.rerender(<Harness menuStyle={menuStyle} toolbar={{ menuStyleOptions: false }} />);
    expect(styleOptions()).toBeNull();
  });

  it("leaves focus alone when the closing press already moved it", () => {
    const text = document.createElement("textarea");
    document.body.append(text);
    const view = render(<Harness />);
    text.focus();
    view.rerender(<Harness request={null} />);
    expect(text).toHaveFocus();
    text.remove();
  });

  it("returns focus to where it was when it closes", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    const view = render(<Harness request={byKeyboard} />);
    expect(screen.getByRole("button", { name: "Select" })).toHaveFocus();
    view.rerender(<Harness request={null} />);
    expect(outside).toHaveFocus();
    outside.remove();
  });
});

describe("Icon panel", () => {
  it("shows actions, every configured tool and the style controls at once", () => {
    render(<Harness initialTool="rectangle" />);
    const menu = within(screen.getByRole("dialog", { name: "Capture menu" }));
    fireEvent.click(menu.getByRole("button", { name: "Copy" }));
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(menu.getByRole("button", { name: "Rectangle" })).toHaveAttribute("aria-pressed", "true");
    expect(menu.getByRole("button", { name: "Redo" })).toBeDisabled();
    fireEvent.click(menu.getByRole("button", { name: "Arrow" }));
    expect(onToolChange).toHaveBeenLastCalledWith("arrow");
    fireEvent.click(menu.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("moves through the items with the arrow keys", () => {
    render(<Harness request={byKeyboard} />);
    const copy = screen.getByRole("button", { name: "Copy" });
    const select = screen.getByRole("button", { name: "Select" });
    fireEvent.keyDown(select, { key: "ArrowUp" });
    expect(copy).toHaveFocus();
    fireEvent.keyDown(copy, { key: "ArrowRight" });
    expect(select).toHaveFocus();
    fireEvent.keyDown(select, { key: "Tab", shiftKey: true });
    expect(copy).toHaveFocus();
  });

  it("puts the finishing actions last", () => {
    render(<Harness />);
    expect(within(screen.getByRole("dialog", { name: "Capture menu" })).getAllByRole("button").at(-1)).toHaveAccessibleName("Copy");
  });

  it("names an icon in a tooltip as soon as it is pointed at", () => {
    render(<Harness />);
    expect(screen.queryByTestId("capture-menu-tooltip")).toBeNull();
    const copy = screen.getByRole("button", { name: "Copy" });
    fireEvent.pointerEnter(copy);
    expect(screen.getByTestId("capture-menu-tooltip")).toHaveTextContent("CopyC");
    fireEvent.pointerLeave(copy);
    expect(screen.queryByTestId("capture-menu-tooltip")).toBeNull();
  });
});

describe("List with submenus", () => {
  it("opens a group beside the menu and picks a tool from it", () => {
    render(<Harness menuStyle="list" />);
    const row = screen.getByRole("menuitem", { name: "Shapes" });
    expect(row).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(row);
    const submenu = screen.getByRole("menu", { name: "Shapes" });
    expect(screen.getByRole("menu", { name: "Capture menu" })).not.toContainElement(submenu);
    fireEvent.click(within(submenu).getByRole("menuitemradio", { name: "Rectangle" }));
    expect(onToolChange).toHaveBeenLastCalledWith("rectangle");
  });

  it("enters and leaves a submenu with the arrow keys", () => {
    render(<Harness menuStyle="list" request={byKeyboard} />);
    const row = screen.getByRole("menuitem", { name: "Shapes" });
    row.focus();
    fireEvent.keyDown(row, { key: "ArrowRight" });
    const first = within(screen.getByRole("menu", { name: "Shapes" })).getAllByRole("menuitemradio")[0];
    expect(first).toHaveFocus();
    if (first !== undefined) fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(row).toHaveFocus();
    expect(screen.queryByRole("menu", { name: "Shapes" })).toBeNull();
  });

  it("offers color and size in their own submenu", () => {
    render(<Harness initialTool="rectangle" menuStyle="list" />);
    fireEvent.click(screen.getByRole("menuitem", { name: "Color and size" }));
    expect(screen.getByRole("dialog", { name: "Color and size" })).toBeVisible();
  });
});

describe("Hover highlight", () => {
  it("appears in place, slides between icons and fades when the pointer leaves", () => {
    render(<Harness />);
    const highlight = screen.getByTestId("glide-highlight");
    expect(highlight).toHaveClass("opacity-0");
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Select" }));
    expect(highlight).toHaveClass("opacity-100", "transition-opacity");
    fireEvent.pointerEnter(screen.getByRole("button", { name: "Rectangle" }));
    expect(highlight).toHaveClass("transition-[transform,opacity]");
    fireEvent.pointerLeave(screen.getByRole("dialog", { name: "Capture menu" }));
    expect(highlight).toHaveClass("opacity-0");
  });

  it("stays on the row whose submenu is open, and steps aside for the arrow keys", () => {
    render(<Harness menuStyle="list" />);
    const menu = screen.getByRole("menu", { name: "Capture menu" });
    const highlight = within(menu).getByTestId("glide-highlight");
    const row = screen.getByRole("menuitem", { name: "Shapes" });
    fireEvent.pointerEnter(row);
    fireEvent.pointerLeave(menu);
    expect(screen.getByRole("menu", { name: "Shapes" })).toBeVisible();
    expect(highlight).toHaveClass("opacity-100");
    fireEvent.keyDown(row, { key: "ArrowDown" });
    expect(highlight).toHaveClass("opacity-0");
  });
});

describe("Closing motion", () => {
  function stubAnimate(): ReturnType<typeof vi.fn> {
    const animate = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, value: animate });
    return animate;
  }
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  });

  it("leaves a copy that can't be used, then removes it", () => {
    vi.useFakeTimers();
    const animate = stubAnimate();
    const view = render(<Harness />);
    view.rerender(<Harness request={null} />);
    expect(animate).toHaveBeenCalledTimes(1);
    const copy = screen.getByTestId("capture-menu-layer");
    expect(copy.inert).toBe(true);
    expect(copy).toHaveAttribute("aria-hidden", "true");
    expect(copy.style.pointerEvents).toBe("none");
    vi.runAllTimers();
    expect(view.container).toBeEmptyDOMElement();
  });

  it("closes at once when the menu was opened from the keyboard", () => {
    const animate = stubAnimate();
    const view = render(<Harness request={byKeyboard} />);
    view.rerender(<Harness request={null} />);
    expect(animate).not.toHaveBeenCalled();
    expect(view.container).toBeEmptyDOMElement();
  });
});

describe("menuGroups", () => {
  it("names groups by what they hold and lists lone tools and history directly", () => {
    const groups = menuGroups([["rectangle", "arrow"], ["ellipse", "line"], ["blur", "text", "pencil"], ["counter"], ["undo", "redo"], []]);
    expect(groups.map((group) => (group.kind === "submenu" ? group.label : group.tools.map((tool) => tool.id)))).toEqual([
      "Shapes", expect.stringMatching(/ and 1 more$/), expect.stringMatching(/ and 2 more$/), ["counter"], ["undo", "redo"],
    ]);
  });
});
