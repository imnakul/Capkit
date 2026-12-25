type ChipProps = {
  label: string;
  active: boolean;
  /** Share a row equally with its neighbours. */
  fill?: boolean;
  disabled?: boolean;
  /** CSS cursor shown over the chip, for choices that are themselves a pointer. */
  cursor?: string;
  children: React.ReactNode;
  onClick: () => void;
};

/** A small on/off choice. For one choice out of a fixed set, use `Segmented`. */
export function Chip({ label, active, fill = false, disabled = false, cursor, children, onClick }: ChipProps): React.JSX.Element {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className={`focus-ring transition-control surface-control inline-flex min-h-7 items-center justify-center gap-1.5 rounded-control px-2 py-1 text-label font-medium text-content/60 hover:text-content active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 aria-pressed:border-content/45 aria-pressed:bg-content/10 aria-pressed:text-content motion-reduce:active:scale-100 ${fill ? "flex-1" : ""}`}
      disabled={disabled}
      style={cursor === undefined ? undefined : { cursor }}
      type="button"
      onClick={onClick}
    >
      {children}
    </button>
  );
}
