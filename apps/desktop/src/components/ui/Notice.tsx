type NoticeTone = "danger" | "warning" | "neutral";

const toneClasses: Record<NoticeTone, string> = {
  danger: "border-danger/30 bg-danger/10 text-danger",
  warning: "border-warning/30 bg-warning/10 text-warning",
  neutral: "border-content/10 bg-content/4 text-content/60",
};

type NoticeProps = {
  tone: NoticeTone;
  /** A button on the right, such as Retry. */
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
};

/** A message inside the page. Danger interrupts a screen reader; the others wait their turn. */
export function Notice({ tone, action, className = "", children }: NoticeProps): React.JSX.Element {
  return (
    <div
      className={`transition-movement flex min-h-9 items-center justify-between gap-3 rounded-control border px-3 py-2 text-label leading-5 starting:-translate-y-1 starting:opacity-0 ${toneClasses[tone]} ${className}`}
      role={tone === "danger" ? "alert" : "status"}
    >
      <div className="min-w-0">{children}</div>
      {action}
    </div>
  );
}
