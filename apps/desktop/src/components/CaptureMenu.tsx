import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AnnotationStyle, ToolId } from "../domain/annotations";
import type { Point } from "../domain/capture";
import type { CaptureToolbarToolId, SnaphubSettings } from "../domain/settings";
import { leaveFadingCopy } from "../lib/exitCopy";
import { keepMenuInside, menuPosition, submenuPosition, type MenuPlacement, type ToolbarSize } from "../lib/geometry";
import type { RailItem } from "./captureActions";
import { menuGroups, toolShortcut } from "./captureMenuModel";
import { ContextControls } from "./ContextControls";
import { GlideHighlight, useGlide } from "./GlideHighlight";
import { ChevronDown, Palette, SelectPointer, type CapkitIconComponent } from "./icons";
import { getToolbarTool, type ToolbarToolDefinition } from "./toolbarCatalog";
import { useToolbarItems, type PrimaryItem } from "./useToolbarItems";

export type CaptureMenuRequest = {
  point: Point;
  /** Opened with the Menu key or Shift+F10, so focus starts on the first item. */
  byKeyboard: boolean;
  /** Opened by itself after the area was drawn, so it keeps off the pointer and Escape ignores it. */
  isAutomatic?: boolean;
};

type CaptureMenuProps = {
  /** Where the menu was asked for, or null while it is closed. Shortcuts work either way. */
  request: CaptureMenuRequest | null;
  viewport: ToolbarSize;
  activeTool: ToolId;
  style: AnnotationStyle;
  palette: readonly string[];
  toolbar: SnaphubSettings["toolbar"];
  canUndo: boolean;
  canRedo: boolean;
  lastToolByGroup: Readonly<Partial<Record<number, CaptureToolbarToolId>>>;
  actionItems: readonly RailItem[];
  keyboardEnabled: boolean;
  onClose: () => void;
  onToolChange: (tool: ToolId) => void;
  onStyleChange: (style: AnnotationStyle) => void;
  onUndo: () => void;
  onRedo: () => void;
  onScrollCapture: () => void;
  onGroupToolUsed: (groupIndex: number, toolId: CaptureToolbarToolId) => void;
};

/**
 * Frosted glass: the blurred screenshot shows through a half-dark tint, with a light sheen so it still
 * reads as glass over dark captures. The dimmed backdrop keeps labels readable over white ones. It turns
 * solid when Windows transparency effects are off or contrast is raised.
 */
const glass = "border border-white/20 bg-[#161815]/50 bg-linear-to-b from-white/12 to-white/5 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_12px_40px_rgba(0,0,0,0.35)] backdrop-blur-xl backdrop-brightness-75 backdrop-saturate-180 [@media(prefers-reduced-transparency:reduce)]:bg-[#161815] [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none contrast-more:bg-[#161815] contrast-more:backdrop-blur-none";
/** Readable almost at once, while the growth out of the pointer settles behind it. Skipped for the keyboard. */
const enter = "animate-[capture-menu-fade_110ms_ease-out,capture-menu-grow_200ms_var(--ease-arrive)]";
const MENU_SURFACE = "[data-capture-menu]";
/** Room for the pointer, and for the resize handle under it, beside a menu that opened by itself. */
const AUTOMATIC_GAP = 14;
const noGroupOpens = (): void => undefined;

/** The right-click layout: nothing around the selection, every tool and action in one glass menu. */
export function CaptureMenu({
  request,
  toolbar,
  actionItems,
  keyboardEnabled,
  lastToolByGroup,
  onGroupToolUsed,
  ...rest
}: CaptureMenuProps): React.JSX.Element | null {
  const { items, runTool } = useToolbarItems({
    activeTool: rest.activeTool,
    canUndo: rest.canUndo,
    canRedo: rest.canRedo,
    toolbar,
    lastToolByGroup,
    openGroupIndex: null,
    actionItems: [],
    keyboardEnabled,
    onToolChange: rest.onToolChange,
    onUndo: rest.onUndo,
    onRedo: rest.onRedo,
    onScrollCapture: rest.onScrollCapture,
    onGroupToolUsed,
    onOpenGroupChange: noGroupOpens,
  });
  if (request === null) return null;
  return (
    <MenuSurface
      {...rest}
      actionItems={actionItems}
      items={items}
      key={`${String(request.point.x)}:${String(request.point.y)}`}
      request={request}
      runTool={runTool}
      toolbar={toolbar}
    />
  );
}

type MenuSurfaceProps = Omit<CaptureMenuProps, "request" | "keyboardEnabled" | "lastToolByGroup" | "onGroupToolUsed"> & {
  request: CaptureMenuRequest;
  items: readonly PrimaryItem[];
  runTool: (toolId: CaptureToolbarToolId) => void;
};

function MenuSurface(props: MenuSurfaceProps): React.JSX.Element {
  const { request, viewport, toolbar, onClose } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<MenuPlacement | null>(null);
  const isPlaced = placement !== null;

  // Runs after every render: the menu's height follows the active tool's controls.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (menu === null) return;
    const size = { width: menu.offsetWidth, height: menu.offsetHeight };
    setPlacement((current) => {
      if (current === null) return menuPosition(request.point, size, viewport, request.isAutomatic === true ? AUTOMATIC_GAP : 0);
      const next = keepMenuInside(current, size, viewport);
      return next.x === current.x && next.y === current.y ? current : { ...current, ...next };
    });
  });

  useExitFade(rootRef);

  useEffect(() => {
    if (!isPlaced) return undefined;
    const previous = document.activeElement;
    const menu = menuRef.current;
    const first = request.byKeyboard ? menu?.querySelector<HTMLElement>("button:not(:disabled)") : null;
    (first ?? menu)?.focus({ preventScroll: true });
    return (): void => {
      // The press that closed the menu may already have started a text box; leave its focus alone.
      const isFocusTaken = document.activeElement !== document.body && menu?.contains(document.activeElement) !== true;
      if (!isFocusTaken && previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [isPlaced, request.byKeyboard]);

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  // A left press beside the menu closes it and carries on to the selection, so drawing takes one press.
  // Outside the selection it only closes, because carrying on would throw the selection away.
  useEffect(() => {
    function handlePress(event: PointerEvent): void {
      const { target } = event;
      if (event.button !== 0 || !(target instanceof Element) || rootRef.current?.contains(target) === true) return;
      if (target.closest('[data-capture-interactive="true"]') === null) event.stopPropagation();
      closeRef.current();
    }
    window.addEventListener("pointerdown", handlePress, { capture: true });
    return (): void => window.removeEventListener("pointerdown", handlePress, { capture: true });
  }, []);

  function trapTab(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== "Tab") return;
    const stops = Array.from(rootRef.current?.querySelectorAll<HTMLElement>("button, input, select") ?? [])
      .filter((stop) => stop.tabIndex >= 0 && !stop.matches(":disabled, [inert] *"));
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    const onEdge = document.activeElement === edge || (event.shiftKey && document.activeElement === menuRef.current);
    if (!onEdge) return;
    event.preventDefault();
    (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
  }

  const surface = {
    menuRef,
    placement,
    enter: request.byKeyboard ? "" : enter,
    style: {
      left: placement?.x ?? 0,
      top: placement?.y ?? 0,
      maxHeight: viewport.height - 16,
      // Grows out of the exact spot that was clicked, even when a screen edge pushed the menu aside.
      transformOrigin: `${String(request.point.x - (placement?.x ?? 0))}px ${String(request.point.y - (placement?.y ?? 0))}px`,
      visibility: isPlaced ? "visible" : "hidden",
    },
  } as const;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-40 [&:not([inert])_[data-capture-menu]]:pointer-events-auto [&_button]:!cursor-[inherit]"
      data-capture-interactive="true"
      data-instant={request.byKeyboard ? "" : undefined}
      data-testid="capture-menu-layer"
      ref={rootRef}
      onKeyDown={trapTab}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {toolbar.menuStyle === "list" ? <ListMenu {...props} surface={surface} /> : <PanelMenu {...props} surface={surface} />}
    </div>
  );
}

/** Keyboard users repeat these steps quickly, so anything marked `data-instant` skips the fade. */
function useExitFade(ref: React.RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const node = ref.current;
    return (): void => {
      if (node !== null) leaveFadingCopy(node, MENU_SURFACE);
    };
  }, [ref]);
}

type MenuVariantProps = MenuSurfaceProps & {
  surface: {
    menuRef: React.RefObject<HTMLDivElement | null>;
    placement: MenuPlacement | null;
    enter: string;
    style: React.CSSProperties;
  };
};

/** Every tool visible at once: one icon row per group, then color and size, then the finishing actions. */
function PanelMenu({
  surface,
  viewport,
  activeTool,
  style,
  palette,
  toolbar,
  canUndo,
  canRedo,
  actionItems,
  items,
  runTool,
  onToolChange,
  onStyleChange,
}: MenuVariantProps): React.JSX.Element {
  const [pointed, setPointed] = useState<PointedItem | null>(null);
  const glide = useGlide();
  const groups = toolbar.groups.filter((group) => group.length > 0);
  // Select shares the first group's row, and still has one when every tool is turned off.
  const rows = groups.length === 0 ? [[]] : groups;

  function handleArrows(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.defaultPrevented || isValueControl(event.target)) return;
    const buttonRows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-menu-row]"))
      .map((row) => Array.from(row.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")))
      .filter((row) => row.length > 0);
    const all = buttonRows.flat();
    const rowIndex = buttonRows.findIndex((row) => row.some((button) => button === event.target));
    const column = buttonRows[rowIndex]?.findIndex((button) => button === event.target) ?? -1;
    if (rowIndex < 0 && event.target !== event.currentTarget) return;
    const next = rowIndex < 0
      ? enteringItem(event.key, all)
      : event.key === "ArrowRight" || event.key === "ArrowLeft"
        ? wrapped(all, all.findIndex((button) => button === event.target) + (event.key === "ArrowRight" ? 1 : -1))
        : event.key === "ArrowDown" || event.key === "ArrowUp"
          ? nearest(wrapped(buttonRows, rowIndex + (event.key === "ArrowDown" ? 1 : -1)), column)
          : event.key === "Home" ? all[0] : event.key === "End" ? all.at(-1) : undefined;
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    glide.hide();
    next.focus();
  }

  return (
    <>
      <div
        aria-label="Capture menu"
        className={`absolute w-[270px] overflow-y-auto rounded-2xl p-2 text-stone-100 outline-none ${glass} ${surface.enter}`}
        data-capture-menu="true"
        ref={surface.menuRef}
        role="dialog"
        style={surface.style}
        tabIndex={-1}
        onKeyDown={handleArrows}
        onPointerLeave={glide.hide}
        onScroll={() => setPointed(null)}
      >
        <GlideHighlight className="rounded-[10px]" glide={glide} />
        {rows.map((group, index) => (
          <div aria-label={`Tools ${String(index + 1)}`} className="flex flex-wrap" data-menu-row key={`row-${String(index)}`} role="group">
            {index === 0 ? (
              <PanelButton active={activeTool === "select"} icon={SelectPointer} label="Select" shortcut="V" onClick={() => onToolChange("select")} onHover={glide.show} onPoint={setPointed} />
            ) : null}
            {group.map(getToolbarTool).map((tool) => (
              <PanelButton
                active={tool.annotationTool === activeTool}
                disabled={isToolDisabled(tool.id, canUndo, canRedo)}
                icon={tool.icon}
                key={tool.id}
                label={tool.label}
                shortcut={toolShortcut(tool.id, toolbar, items)}
                onClick={() => runTool(tool.id)}
                onHover={glide.show}
                onPoint={setPointed}
              />
            ))}
          </div>
        ))}
        {activeTool === "note" ? null : (
          <div className="mt-1.5 border-t border-white/12 px-1.5 pb-1 pt-2.5" onPointerEnter={glide.hide}>
            <ContextControls activeTool={activeTool} layout="stack" palette={palette} showStyleControls style={style} tools={[]} onStyleChange={onStyleChange} onToolSelect={runTool} />
          </div>
        )}
        {actionItems.length === 0 ? null : (
          <div aria-label="Finish" className="mt-1.5 flex flex-wrap border-t border-white/12 pt-1.5" data-menu-row role="group">
            {actionItems.map((item) => (
              <PanelButton
                disabled={item.disabled ?? false}
                icon={item.icon}
                key={item.id}
                label={item.label}
                shortcut={item.shortcut}
                onClick={item.onSelect}
                onHover={glide.show}
                onPoint={setPointed}
              />
            ))}
          </div>
        )}
      </div>
      {pointed === null ? null : <PanelTooltip item={pointed} surface={surface} viewport={viewport} />}
    </>
  );
}

type PointedItem = { label: string; shortcut: string | undefined; center: number; top: number; height: number };

type PanelTooltipProps = { item: PointedItem; surface: MenuVariantProps["surface"]; viewport: ToolbarSize };

/** Appears at once above the icon, then travels with the pointer from icon to icon. A sibling of the panel, whose scrolling would cut it off. */
function PanelTooltip({ item, surface, viewport }: PanelTooltipProps): React.JSX.Element {
  const { label, shortcut } = item;
  const top = (surface.placement?.y ?? 0) + item.top;
  const isAbove = top >= 40;
  const center = Math.max(80, Math.min((surface.placement?.x ?? 0) + item.center, viewport.width - 80));
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-0 top-0 flex items-center gap-2 whitespace-nowrap rounded-md border border-white/15 bg-[#161815] px-2 py-1 text-[11px] font-medium text-stone-100 shadow-lg transition-transform duration-180 ease-track motion-reduce:transition-none"
      data-instant=""
      data-testid="capture-menu-tooltip"
      style={{ transform: `translate(calc(${String(center)}px - 50%), ${isAbove ? `calc(${String(top - 2)}px - 100%)` : `${String(top + item.height + 4)}px`})` }}
    >
      {label}
      {shortcut === undefined ? null : <Key label={shortcut} />}
    </span>
  );
}

type PanelButtonProps = {
  label: string;
  icon: CapkitIconComponent;
  shortcut: string | undefined;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  onHover: (button: HTMLButtonElement) => void;
  onPoint: (item: PointedItem | null) => void;
};

function PanelButton({ label, icon: Icon, shortcut, active, disabled = false, onClick, onHover, onPoint }: PanelButtonProps): React.JSX.Element {
  const point = (event: React.SyntheticEvent<HTMLButtonElement>): void => {
    const button = event.currentTarget;
    // Layout offsets rather than the on-screen box, which is still scaling up while the menu opens.
    onPoint({
      label,
      shortcut,
      center: button.offsetLeft + button.offsetWidth / 2,
      top: button.offsetTop - (button.closest(MENU_SURFACE)?.scrollTop ?? 0),
      height: button.offsetHeight,
    });
  };
  return (
    <button
      aria-keyshortcuts={shortcut?.replace("Ctrl ", "Control+")}
      aria-label={label}
      aria-pressed={active}
      className="relative grid size-9 shrink-0 place-items-center rounded-[10px] text-stone-100 outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-300 disabled:opacity-35 aria-pressed:bg-lime-300 aria-pressed:text-stone-950"
      disabled={disabled}
      type="button"
      onClick={onClick}
      onBlur={() => onPoint(null)}
      onFocus={point}
      onPointerEnter={(event) => {
        point(event);
        onHover(event.currentTarget);
      }}
      onPointerLeave={() => onPoint(null)}
    >
      <Icon aria-hidden="true" size={17} strokeWidth={active === true ? 2.4 : 1.9} />
    </button>
  );
}

type ListEntry = {
  id: string;
  label: string;
  icon: CapkitIconComponent;
  shortcut?: string | undefined;
  /** Undefined for a plain command; true or false for a tool that can be the current one. */
  active?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};
type OpenSubmenu = { id: string; focus: boolean };

const STYLE_SUBMENU = "style";
/** Long enough to cross other rows diagonally on the way into an open submenu. */
const SUBMENU_SWITCH_MS = 160;

/** Named rows like a desktop context menu; groups and style open beside it. */
function ListMenu({
  surface,
  viewport,
  activeTool,
  style,
  palette,
  toolbar,
  canUndo,
  canRedo,
  actionItems,
  items,
  runTool,
  onToolChange,
  onStyleChange,
}: MenuVariantProps): React.JSX.Element {
  const [submenu, setSubmenu] = useState<OpenSubmenu | null>(null);
  const glide = useGlide();
  const hoverTimer = useRef<number | undefined>(undefined);
  useEffect(() => (): void => window.clearTimeout(hoverTimer.current), []);

  function showSubmenu(next: OpenSubmenu | null): void {
    window.clearTimeout(hoverTimer.current);
    setSubmenu(next);
  }
  function hoverRow(id: string | null): void {
    window.clearTimeout(hoverTimer.current);
    if (submenu?.id === id) return;
    const next = id === null ? null : { id, focus: false };
    if (submenu === null) setSubmenu(next);
    else hoverTimer.current = window.setTimeout(() => setSubmenu(next), SUBMENU_SWITCH_MS);
  }

  function toolEntry(tool: ToolbarToolDefinition): ListEntry {
    return {
      id: `tool-${tool.id}`,
      label: tool.label,
      icon: tool.icon,
      shortcut: toolShortcut(tool.id, toolbar, items),
      ...(tool.annotationTool === undefined ? {} : { active: tool.annotationTool === activeTool }),
      disabled: isToolDisabled(tool.id, canUndo, canRedo),
      onSelect: () => runTool(tool.id),
    };
  }

  const groups = menuGroups(toolbar.groups);
  const openGroup = groups.find((group) => group.kind === "submenu" && group.id === submenu?.id);

  const rowOf = (id: string): HTMLElement | null =>
    surface.menuRef.current?.querySelector<HTMLElement>(`[data-submenu-row="${id}"]`) ?? null;

  /** While a submenu is open the highlight goes back to its row, so it stays clear what it belongs to. */
  function restHighlight(): void {
    const row = submenu === null ? null : rowOf(submenu.id);
    if (row === null) glide.hide();
    else glide.show(row);
  }

  function handleMenuKeys(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.defaultPrevented || isValueControl(event.target)) return;
    const inSubmenu = event.currentTarget !== surface.menuRef.current;
    const entries = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)'));
    const index = entries.findIndex((entry) => entry === event.target);
    const rowId = event.target instanceof HTMLElement ? event.target.dataset.submenuRow : undefined;
    if (inSubmenu && event.key === "ArrowLeft" && submenu !== null) {
      rowOf(submenu.id)?.focus();
      glide.hide();
      showSubmenu(null);
    } else if (rowId !== undefined && ["ArrowRight", "Enter", " "].includes(event.key)) {
      if (event.target instanceof HTMLElement) glide.show(event.target, false);
      showSubmenu({ id: rowId, focus: true });
    } else {
      const next = index < 0
        ? enteringItem(event.key, entries)
        : event.key === "ArrowDown" || event.key === "ArrowUp"
          ? wrapped(entries, index + (event.key === "ArrowDown" ? 1 : -1))
          : event.key === "Home" ? entries[0] : event.key === "End" ? entries.at(-1) : undefined;
      if (next === undefined) return;
      if (!inSubmenu) {
        glide.hide();
        showSubmenu(null);
      }
      next.focus();
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function submenuRow(id: string, label: string, icon: CapkitIconComponent, active: boolean): React.JSX.Element {
    return (
      <SubmenuRow
        active={active}
        icon={icon}
        id={id}
        key={id}
        label={label}
        open={submenu?.id === id}
        onHover={(row) => {
          glide.show(row);
          hoverRow(id);
        }}
        onOpen={() => showSubmenu({ id, focus: false })}
      />
    );
  }

  const entryRow = (entry: ListEntry): React.JSX.Element => (
    <EntryRow
      entry={entry}
      key={entry.id}
      onHover={(row) => {
        glide.show(row);
        hoverRow(null);
      }}
    />
  );
  const submenuProps = { surface, viewport, onHover: (): void => window.clearTimeout(hoverTimer.current), onKeyDown: handleMenuKeys };

  return (
    <>
      <div
        aria-label="Capture menu"
        className={`absolute w-56 overflow-y-auto rounded-xl p-1.5 text-stone-100 outline-none ${glass} ${surface.enter}`}
        data-capture-menu="true"
        ref={surface.menuRef}
        role="menu"
        style={surface.style}
        tabIndex={-1}
        onKeyDown={handleMenuKeys}
        onPointerLeave={restHighlight}
      >
        <GlideHighlight className="rounded-lg" glide={glide} />
        {entryRow({ id: "select", label: "Select", icon: SelectPointer, shortcut: "V", active: activeTool === "select", onSelect: () => onToolChange("select") })}
        {groups.map((group) => {
          if (group.kind === "inline") return group.tools.map((tool) => entryRow(toolEntry(tool)));
          const current = group.tools.find((tool) => tool.annotationTool === activeTool);
          return submenuRow(group.id, group.label, (current ?? group.tools[0])?.icon ?? SelectPointer, current !== undefined);
        })}
        {activeTool === "note" ? null : (
          <>
            <Separator />
            {submenuRow(STYLE_SUBMENU, activeTool === "spotlight" ? "Dim" : "Color and size", Palette, false)}
          </>
        )}
        {actionItems.length === 0 ? null : <Separator />}
        {actionItems.map(entryRow)}
      </div>
      {openGroup?.kind === "submenu" && submenu !== null ? (
        <Submenu {...submenuProps} key={openGroup.id} label={openGroup.label} open={submenu} role="menu">
          {(onRowHover) => openGroup.tools.map((tool) => <EntryRow entry={toolEntry(tool)} key={tool.id} onHover={onRowHover} />)}
        </Submenu>
      ) : null}
      {submenu?.id === STYLE_SUBMENU && activeTool !== "note" ? (
        <Submenu {...submenuProps} key={STYLE_SUBMENU} label="Color and size" open={submenu} role="dialog">
          {() => (
            <div className="p-1.5">
              <ContextControls activeTool={activeTool} layout="stack" palette={palette} showStyleControls style={style} tools={[]} onStyleChange={onStyleChange} onToolSelect={runTool} />
            </div>
          )}
        </Submenu>
      ) : null}
    </>
  );
}

const rowClass = "relative flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[12px] font-medium outline-none transition-colors duration-100 focus-visible:bg-white/14 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-300 disabled:opacity-40";

function EntryRow({ entry, onHover }: { entry: ListEntry; onHover: (row: HTMLButtonElement) => void }): React.JSX.Element {
  const Icon = entry.icon;
  return (
    <button
      aria-checked={entry.active}
      aria-keyshortcuts={entry.shortcut?.replace("Ctrl ", "Control+")}
      aria-label={entry.label}
      className={`${rowClass} aria-checked:bg-lime-300 aria-checked:text-stone-950`}
      disabled={entry.disabled ?? false}
      role={entry.active === undefined ? "menuitem" : "menuitemradio"}
      type="button"
      onClick={entry.onSelect}
      onPointerEnter={(event) => onHover(event.currentTarget)}
    >
      <Icon aria-hidden="true" className="shrink-0" size={16} />
      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
      {entry.shortcut === undefined ? null : <Key label={entry.shortcut} />}
    </button>
  );
}

type SubmenuRowProps = {
  id: string;
  label: string;
  icon: CapkitIconComponent;
  active: boolean;
  open: boolean;
  onHover: (row: HTMLButtonElement) => void;
  onOpen: () => void;
};

function SubmenuRow({ id, label, icon: Icon, active, open, onHover, onOpen }: SubmenuRowProps): React.JSX.Element {
  return (
    <button
      aria-expanded={open}
      aria-haspopup={id === STYLE_SUBMENU ? "dialog" : "menu"}
      className={rowClass}
      data-submenu-row={id}
      role="menuitem"
      type="button"
      onClick={onOpen}
      onPointerEnter={(event) => onHover(event.currentTarget)}
    >
      <Icon aria-hidden="true" className={`shrink-0 ${active ? "text-lime-300" : ""}`} size={16} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <ChevronDown aria-hidden="true" className="shrink-0 -rotate-90 text-stone-300" size={13} />
    </button>
  );
}

type SubmenuProps = {
  surface: MenuVariantProps["surface"];
  viewport: ToolbarSize;
  open: OpenSubmenu;
  label: string;
  role: "menu" | "dialog";
  /** Rows pass themselves to the callback when pointed at, to move this submenu's highlight. */
  children: (onRowHover: (row: HTMLButtonElement) => void) => React.ReactNode;
  onHover: () => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => void;
};

/** A sibling of the main menu, not a child: a blurred parent would hide the screenshot from its blur. */
function Submenu({ surface, viewport, open, label, role, children, onHover, onKeyDown }: SubmenuProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<(Point & { origin: string }) | null>(null);
  const glide = useGlide();
  const { menuRef, placement } = surface;
  const isPlaced = position !== null;

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const panel = ref.current;
    const row = menu?.querySelector<HTMLElement>(`[data-submenu-row="${open.id}"]`);
    if (menu === null || panel === null || placement === null || row === null || row === undefined) return;
    const rowTop = placement.y + row.offsetTop - menu.scrollTop;
    const next = submenuPosition(
      { x: placement.x, y: placement.y, width: menu.offsetWidth, height: menu.offsetHeight },
      rowTop - 6,
      { width: panel.offsetWidth, height: panel.offsetHeight },
      viewport,
    );
    // Grows out of its row, on whichever side of the menu it landed.
    const origin = `${next.x < placement.x ? "right" : "left"} ${String(rowTop + row.offsetHeight / 2 - next.y)}px`;
    setPosition((current) => (
      current?.x === next.x && current.y === next.y && current.origin === origin ? current : { ...next, origin }
    ));
  });

  useExitFade(ref);

  useEffect(() => {
    if (isPlaced && open.focus) {
      ref.current?.querySelector<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), input')?.focus();
    }
  }, [isPlaced, open]);

  return (
    <div
      aria-label={label}
      className={`absolute max-h-[calc(100vh-16px)] overflow-y-auto rounded-xl p-1.5 text-stone-100 outline-none ${role === "menu" ? "w-52" : "w-64"} ${glass} ${open.focus ? "" : enter}`}
      data-capture-menu="true"
      data-instant={open.focus ? "" : undefined}
      ref={ref}
      role={role}
      style={{ left: position?.x ?? 0, top: position?.y ?? 0, transformOrigin: position?.origin, visibility: isPlaced ? "visible" : "hidden" }}
      tabIndex={-1}
      onKeyDown={(event) => {
        glide.hide();
        onKeyDown(event);
      }}
      onPointerEnter={onHover}
      onPointerLeave={glide.hide}
    >
      <GlideHighlight className="rounded-lg" glide={glide} />
      {children(glide.show)}
    </div>
  );
}

function Separator(): React.JSX.Element {
  return <div aria-hidden="true" className="mx-1 my-1.5 h-px bg-white/12" />;
}

function Key({ label }: { label: string }): React.JSX.Element {
  return <kbd aria-hidden="true" className="font-(family-name:--font-keycap) text-[10px] font-semibold opacity-75">{label}</kbd>;
}

function isToolDisabled(toolId: CaptureToolbarToolId, canUndo: boolean, canRedo: boolean): boolean {
  return toolId === "undo" ? !canUndo : toolId === "redo" ? !canRedo : false;
}

/** Sliders and selects use the arrow keys themselves. */
function isValueControl(target: EventTarget): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLSelectElement;
}

function wrapped<T>(list: readonly T[], index: number): T | undefined {
  return list[(index + list.length) % list.length];
}

function nearest<T>(row: readonly T[] | undefined, column: number): T | undefined {
  return row?.[Math.min(column, row.length - 1)];
}

/** The first arrow press after opening with the mouse, when focus is on the menu itself. */
function enteringItem<T>(key: string, list: readonly T[]): T | undefined {
  if (key === "ArrowDown" || key === "ArrowRight" || key === "Home") return list[0];
  if (key === "ArrowUp" || key === "End") return list.at(-1);
  return undefined;
}

type CaptureMenuHintProps = { selection: { x: number; y: number; width: number; height: number }; viewport: ToolbarSize };

/** Shown until the menu has been opened once, since nothing else on screen says how to. */
export function CaptureMenuHint({ selection, viewport }: CaptureMenuHintProps): React.JSX.Element {
  const bottom = selection.y + selection.height;
  const top = selection.height >= 96 ? bottom - 44 : bottom + 40 <= viewport.height ? bottom + 8 : Math.max(8, selection.y - 40);
  const center = Math.max(100, Math.min(selection.x + selection.width / 2, viewport.width - 100));
  return (
    <p
      className={`pointer-events-none absolute z-30 -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] font-medium text-stone-100 ${glass}`}
      style={{ left: center, top }}
    >
      Right-click for tools
    </p>
  );
}
