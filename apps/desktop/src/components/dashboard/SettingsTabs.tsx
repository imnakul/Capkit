import { useState } from "react";
import { rovingIndex } from "../ui/rovingKeys";
import { useIndicator } from "../ui/useIndicator";

/** The four groups Settings is split into, by the task someone is doing. */
export type SettingsTabId = "general" | "screenshots" | "screen-draw" | "shortcuts" | "developer";

export type SettingsTabDefinition = {
  id: SettingsTabId;
  label: string;
};

type SettingsTabsProps = {
  tabs: readonly SettingsTabDefinition[];
  active: SettingsTabId;
  onSelect: (id: SettingsTabId) => void;
  children: React.ReactNode;
};

/**
 * The Settings tab bar and the single panel it controls.
 *
 * The bar stays put because a tab such as Screenshots scrolls far past the
 * header, and the two pills are measured from the tabs themselves rather than
 * animated with a shared layout library, because the desktop app ships no
 * animation runtime: the only motion here is a CSS transition on `transform`
 * and `width`, which the browser can interrupt when a tab changes mid-glide.
 */
export function SettingsTabs({ tabs, active, onSelect, children }: SettingsTabsProps): React.JSX.Element {
  const [hovered, setHovered] = useState<SettingsTabId | null>(null);
  const activePill = useIndicator<SettingsTabId>(active);
  const hoverPill = useIndicator<SettingsTabId>(hovered);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const index = rovingIndex(event.key, tabs.findIndex((tab) => tab.id === active), tabs.length);
    const next = index === null ? undefined : tabs[index];
    if (next === undefined) return;
    event.preventDefault();
    onSelect(next.id);
    activePill.items.current.get(next.id)?.focus();
  }

  function handleBlur(event: React.FocusEvent<HTMLDivElement>): void {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setHovered(null);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="w-fit shrink-0 px-7 py-2">
        <div
          aria-label="Settings sections"
          className="relative flex w-fit gap-1 rounded-panel bg-content/6 p-1"
          ref={activePill.containerRef}
          role="tablist"
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          onMouseLeave={() => setHovered(null)}
        >
          {/* The hover pill fades rather than travels away, so the glide stays on
              the active pill where the eye is already looking. */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 inset-y-1 transition-opacity duration-quick"
            data-indicator="hover"
            style={{ opacity: hovered === null ? 0 : 1 }}
          >
            <span
              className="absolute inset-y-0 left-0 rounded-control bg-content/6 transition-[transform,width] duration-settle ease-track"
              style={{
                transform: `translateX(${String(hoverPill.box?.left ?? 0)}px)`,
                width: `${String(hoverPill.box?.width ?? 0)}px`,
              }}
            />
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-1 left-0 rounded-control bg-background-base/80 shadow-[inset_0_1px_0_var(--panel-light),0_1px_2px_rgb(0_0_0/18%)] transition-[transform,width] dark:bg-content/15 duration-settle ease-track"
            data-indicator="active"
            style={{
              transform: `translateX(${String(activePill.box?.left ?? 0)}px)`,
              width: `${String(activePill.box?.width ?? 0)}px`,
            }}
          />

          {tabs.map((tab) => {
            const isActive = tab.id === active;
            return (
              <button
                aria-controls={`settings-panel-${tab.id}`}
                aria-selected={isActive}
                className="relative z-10 rounded-control px-3 py-1.5 text-body font-medium text-content/60 transition-control hover:text-content focus-ring aria-selected:text-content"
                id={`settings-tab-${tab.id}`}
                key={tab.id}
                role="tab"
                tabIndex={isActive ? 0 : -1}
                type="button"
                onClick={() => onSelect(tab.id)}
                onFocus={() => setHovered(tab.id)}
                onMouseEnter={() => setHovered(tab.id)}
                ref={(node: HTMLButtonElement | null): void => {
                  activePill.register(tab.id)(node);
                  hoverPill.register(tab.id)(node);
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Only this region scrolls, so content dissolves under the tab strip through
          a mask instead of sliding behind it and overlapping its labels. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-8 pt-4 [mask-image:linear-gradient(to_bottom,transparent,black_16px)]">
        <div
          aria-labelledby={`settings-tab-${active}`}
          className="max-w-[1080px] transition-opacity duration-quick ease-arrive starting:opacity-0"
          id={`settings-panel-${active}`}
          key={active}
          role="tabpanel"
        >
          {children}
        </div>
      </div>
    </div>
  );
}
