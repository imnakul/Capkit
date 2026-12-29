import { rovingIndex } from "./rovingKeys";
import { useIndicator } from "./useIndicator";

type PanelTabsProps<Id extends string> = {
  label: string;
  active: Id;
  tabs: readonly { id: Id; label: string; ariaLabel?: string; icon?: React.ReactNode }[];
  /** Id of the panel all tabs switch. */
  controls?: string;
  onSelect: (id: Id) => void;
};

/** Tabs at the top of an inspector, with one underline that glides to the open tab. */
export function PanelTabs<Id extends string>({ label, active, tabs, controls, onSelect }: PanelTabsProps<Id>): React.JSX.Element {
  const { containerRef, register, items, box } = useIndicator<Id>(active);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const index = rovingIndex(event.key, tabs.findIndex((tab) => tab.id === active), tabs.length);
    const next = index === null ? undefined : tabs[index];
    if (next === undefined) return;
    event.preventDefault();
    onSelect(next.id);
    items.current.get(next.id)?.focus();
  }

  return (
    <div aria-label={label} className="relative flex border-b border-content/10" ref={containerRef} role="tablist" onKeyDown={handleKeyDown}>
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            aria-controls={controls}
            aria-label={tab.ariaLabel}
            aria-selected={selected}
            className="focus-ring-inset transition-control flex h-9 flex-1 items-center justify-center gap-1.5 rounded-control text-label font-medium text-content/60 hover:text-content aria-selected:text-content"
            key={tab.id}
            ref={register(tab.id)}
            role="tab"
            tabIndex={selected ? 0 : -1}
            type="button"
            onClick={() => onSelect(tab.id)}
          >
            {tab.icon}
            {tab.label}
          </button>
        );
      })}
      {box === null ? null : (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-px left-0 h-0.5 rounded-full bg-accent transition-[transform,width] duration-settle ease-track"
          style={{ transform: `translateX(${String(box.left)}px)`, width: `${String(box.width)}px` }}
        />
      )}
    </div>
  );
}
