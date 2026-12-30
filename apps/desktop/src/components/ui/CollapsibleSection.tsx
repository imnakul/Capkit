import { useId, useState } from "react";
import { ChevronDown, RotateCounterClockwise, type CapkitIconComponent } from "../icons";
import { DisclosureBody } from "./Disclosure";
import { IconButton } from "./IconButton";

type CollapsibleSectionProps = {
  title: string;
  icon: CapkitIconComponent;
  count?: number;
  defaultOpen?: boolean;
  action?: React.ReactNode;
  resetLabel?: string;
  onReset?: () => void;
  children: React.ReactNode;
};

/** An inspector section that remembers its own open state, with an optional reset beside the title. */
export function CollapsibleSection({ title, icon: Icon, count, defaultOpen = false, action, resetLabel, onReset, children }: CollapsibleSectionProps): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return (
    <section className="surface-panel overflow-hidden rounded-panel">
      <div className="flex items-center">
        <button
          aria-controls={contentId}
          aria-expanded={open}
          className="focus-ring-inset transition-control flex min-w-0 flex-1 items-center gap-2 rounded-panel px-3 py-2.5 text-left hover:bg-content/4"
          type="button"
          onClick={() => setOpen((current) => !current)}
        >
          <Icon aria-hidden="true" className="shrink-0 text-content/60" size={14} />
          <span className="truncate text-body font-semibold text-content">{title}</span>
          {count === undefined ? null : <span className="ml-auto shrink-0 font-mono text-label tabular-nums text-content/45">{count}</span>}
          <ChevronDown
            aria-hidden="true"
            className={`shrink-0 text-content/45 transition-transform ease-settle ${count === undefined ? "ml-auto" : ""} ${open ? "rotate-180 duration-settle" : "duration-quick"}`}
            size={14}
          />
        </button>
        {onReset === undefined || resetLabel === undefined ? null : (
          <IconButton className="mr-1" label={resetLabel} onClick={onReset}>
            <RotateCounterClockwise aria-hidden="true" size={13} />
          </IconButton>
        )}
        {action}
      </div>
      <DisclosureBody className="space-y-3.5 border-t border-content/8 px-3 py-3" id={contentId} open={open}>
        {children}
      </DisclosureBody>
    </section>
  );
}
