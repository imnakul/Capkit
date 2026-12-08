type KeysProps = {
  keys: readonly string[];
  /** Tailwind gap class between caps. */
  gapClassName?: string;
  className?: string;
};

/** Visual keyboard shortcut. Screen readers get one combined label instead of separate caps. */
export function Keys({ keys, gapClassName = "gap-1", className = "" }: KeysProps): React.JSX.Element {
  return (
    <span className={`flex items-center ${gapClassName} ${className}`}>
      <span className="sr-only">{keys.join(" + ")}</span>
      {keys.map((key) => (
        <kbd
          key={key}
          aria-hidden="true"
          className="flex min-w-7 items-center justify-center rounded-[7px] border border-white/12 bg-v2-raised px-[9px] pt-1 pb-2 font-sans text-[12px] font-semibold leading-[1.2] text-v2-text shadow-[inset_0_-2px_0_rgba(0,0,0,0.35)]"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}
