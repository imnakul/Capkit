import { ChevronDown, type CapkitIconComponent } from "../icons";
import { DisclosureBody } from "./Disclosure";

type SettingsCardProps<Id extends string> = {
  id: Id;
  open: boolean;
  onToggle: (id: Id) => void;
  icon: CapkitIconComponent;
  title: string;
  /** The current value, shown while the card is closed so most people never expand it. */
  summary?: React.ReactNode;
  /** One supporting line, shown only when open. */
  hint?: string;
  children: React.ReactNode;
};

/**
 * One collapsible settings group, following the ARIA accordion pattern: the
 * `h2` holds a single button, and that whole header row is the click target.
 * Several cards may be open at once; each animates alone.
 */
export function SettingsCard<Id extends string>({ id, open, onToggle, icon: Icon, title, summary, hint, children }: SettingsCardProps<Id>): React.JSX.Element {
  const bodyId = `settings-section-${id}`;
  return (
    <section className="surface-panel overflow-hidden rounded-panel">
      <h2>
        <button
          aria-controls={bodyId}
          aria-expanded={open}
          className="focus-ring-inset transition-control flex w-full items-center gap-3 rounded-panel px-4 py-3 text-left hover:bg-content/4"
          type="button"
          onClick={() => onToggle(id)}
        >
          <Icon aria-hidden="true" className="shrink-0 text-content/60" size={16} strokeWidth={1.75} />
          <span className="text-body font-semibold text-content">{title}</span>
          <span className="ml-auto flex min-w-0 items-center gap-2 truncate text-label text-content/60">{summary}</span>
          <ChevronDown
            aria-hidden="true"
            className={`shrink-0 text-content/45 transition-transform ease-settle ${open ? "rotate-180 duration-settle" : "duration-quick"}`}
            size={14}
            strokeWidth={1.75}
          />
        </button>
      </h2>
      <DisclosureBody className={`px-4 pb-4 ${hint === undefined ? "pt-2" : "pt-1"}`} id={bodyId} open={open}>
        {hint === undefined ? null : <p className="mb-3 text-pretty text-label text-content/60">{hint}</p>}
        {children}
      </DisclosureBody>
    </section>
  );
}
