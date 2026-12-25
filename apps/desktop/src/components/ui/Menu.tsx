import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CapkitIconComponent } from "../icons";
import { LAYER } from "../layers";
import { rovingIndex } from "./rovingKeys";

const edgeGap = 8;

export type MenuPoint = {
  x: number;
  y: number;
  /** Opened from the keyboard: appears at once and focuses its first item. */
  instant?: boolean;
};

type MenuProps = {
  label: string;
  at: MenuPoint;
  onClose: () => void;
  children: React.ReactNode;
};

/**
 * A context menu that grows from the pointer. It stays inside the window, closes on Escape or a press
 * elsewhere, moves with the arrow keys, and hands focus back to where it came from on Escape.
 */
export function Menu({ label, at, onClose, children }: MenuProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: at.x, top: at.y });
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const menu = ref.current;
    if (menu === null) return;
    setPosition({
      left: Math.max(edgeGap, Math.min(at.x, window.innerWidth - menu.offsetWidth - edgeGap)),
      top: Math.max(edgeGap, Math.min(at.y, window.innerHeight - menu.offsetHeight - edgeGap)),
    });
  }, [at.x, at.y]);

  useEffect(() => {
    const cameFrom = document.activeElement;
    const menu = ref.current;
    if (at.instant === true) menu?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus();
    else menu?.focus();

    function onPointerDown(event: PointerEvent): void {
      if (event.target instanceof Node && menu?.contains(event.target) !== true) close.current();
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== "Escape") return;
      close.current();
      if (cameFrom instanceof HTMLElement) cameFrom.focus();
    }
    function onBlur(): void {
      close.current();
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    return (): void => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [at.instant]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)")];
    const current = items.findIndex((item) => item === document.activeElement);
    // Nothing focused yet: Down starts at the top, Up at the bottom.
    const from = current === -1 ? (event.key === "ArrowUp" ? 0 : items.length - 1) : current;
    const next = rovingIndex(event.key, from, items.length);
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    <div
      aria-label={label}
      className={`surface-floating fixed w-49 rounded-panel p-1 text-content outline-none ${at.instant === true ? "" : "transition-movement duration-quick starting:scale-95 starting:opacity-0"}`}
      ref={ref}
      role="menu"
      style={{
        left: position.left,
        top: position.top,
        transformOrigin: `${String(at.x - position.left)}px ${String(at.y - position.top)}px`,
        zIndex: LAYER.popover,
      }}
      tabIndex={-1}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={handleKeyDown}
    >
      {children}
    </div>
  );
}

type MenuItemProps = { icon: CapkitIconComponent; label: string; onClick: () => void; disabled?: boolean; destructive?: boolean };

export function MenuItem({ icon: Icon, label, onClick, disabled = false, destructive = false }: MenuItemProps): React.JSX.Element {
  return (
    <button
      className={`focus-ring-inset flex h-8 w-full items-center gap-2.5 rounded-control px-2.5 text-left text-label font-medium disabled:cursor-not-allowed disabled:opacity-40 ${destructive ? "text-danger hover:bg-danger/10 focus-visible:bg-danger/10" : "hover:bg-content/8 focus-visible:bg-content/8"}`}
      disabled={disabled}
      role="menuitem"
      tabIndex={-1}
      type="button"
      onClick={onClick}
    >
      <Icon aria-hidden="true" className={destructive ? "" : "text-content/60"} size={13} />
      {label}
    </button>
  );
}

export function MenuDivider(): React.JSX.Element {
  return <div className="mx-1 my-1 border-t border-content/10" role="separator" />;
}
