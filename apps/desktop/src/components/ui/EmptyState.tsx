import type { CapkitIconComponent } from "../icons";

type EmptyStateProps = {
  icon: CapkitIconComponent;
  title?: string;
  /** What to do next. */
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
};

/** What a page shows before there is anything in it. */
export function EmptyState({ icon: Icon, title, children, action, className = "min-h-72" }: EmptyStateProps): React.JSX.Element {
  return (
    <div className={`grid place-items-center rounded-panel border border-dashed border-content/15 px-6 py-10 text-center ${className}`}>
      <div className="max-w-xs">
        <span className="surface-panel mx-auto grid size-11 place-items-center rounded-panel text-content/60">
          <Icon aria-hidden="true" size={18} />
        </span>
        {title === undefined ? null : <h2 className="mt-3.5 text-body font-semibold text-content">{title}</h2>}
        <p className={`text-pretty text-label leading-5 text-content/60 ${title === undefined ? "mt-3.5" : "mt-1"}`}>{children}</p>
        {action === undefined ? null : <div className="mt-4 flex justify-center gap-2">{action}</div>}
      </div>
    </div>
  );
}
