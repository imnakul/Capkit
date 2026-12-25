import { rovingIndex } from "./rovingKeys";
import { useIndicator } from "./useIndicator";

type SegmentedOption<T extends string> = { value: T; label: string; icon?: React.ReactNode; ariaLabel?: string };

type SegmentedProps<T extends string> = {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  /** Greys the group out and removes it from the tab order. */
  disabled?: boolean;
};

/**
 * Radio-group semantics: one tab stop, arrow keys move and select, Home/End jump.
 * One highlight glides to the selected segment.
 */
export function Segmented<T extends string>({ label, value, options, onChange, disabled = false }: SegmentedProps<T>): React.JSX.Element {
  const { containerRef, register, items, box } = useIndicator<T>(value);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const index = rovingIndex(event.key, options.findIndex((option) => option.value === value), options.length);
    const next = index === null ? undefined : options[index];
    if (next === undefined) return;
    event.preventDefault();
    onChange(next.value);
    items.current.get(next.value)?.focus();
  }

  return (
    <div
      aria-disabled={disabled}
      aria-label={label}
      className={`relative inline-flex shrink-0 gap-0.5 rounded-control bg-content/6 p-0.5 ${disabled ? "opacity-45" : ""}`}
      ref={containerRef}
      role="radiogroup"
      onKeyDown={handleKeyDown}
    >
      {box === null ? null : (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 rounded-inner bg-background-base/80 shadow-[inset_0_1px_0_var(--panel-light),0_1px_2px_rgb(0_0_0/18%)] transition-[transform,width] duration-settle ease-track dark:bg-content/15"
          style={{ transform: `translate(${String(box.left)}px, ${String(box.top)}px)`, width: `${String(box.width)}px`, height: `${String(box.height)}px` }}
        />
      )}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            aria-checked={selected}
            aria-label={option.ariaLabel}
            className="focus-ring transition-control relative inline-flex h-6 items-center gap-1.5 rounded-inner px-2.5 text-label font-medium text-content/60 hover:text-content disabled:pointer-events-none aria-checked:text-content"
            disabled={disabled}
            key={option.value}
            ref={register(option.value)}
            role="radio"
            tabIndex={selected && !disabled ? 0 : -1}
            type="button"
            onClick={() => onChange(option.value)}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
