type PageHeaderProps = {
  title: string;
  /** Lets the page's section point at this heading. */
  id?: string;
  /** Right-aligned status or action, such as a count or "Saved". */
  trailing?: React.ReactNode;
};

/** The single `h1` of a dashboard page: no eyebrow, no sentence. */
export function PageHeader({ title, id, trailing }: PageHeaderProps): React.JSX.Element {
  return (
    <header className="mb-4 flex min-h-7 items-center justify-between gap-3">
      <h1 className="text-title font-semibold tracking-tight text-content" id={id}>{title}</h1>
      {trailing === undefined ? null : <div className="text-label text-content/60">{trailing}</div>}
    </header>
  );
}
