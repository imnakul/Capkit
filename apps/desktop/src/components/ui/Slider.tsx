import type { InputHTMLAttributes } from "react";

type RangeInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "min" | "max" | "onChange"> & {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
};

/** The native range input in the app's look, so keyboard and screen readers keep working as usual. */
export function RangeInput({ value, min, max, onChange, className = "", style, ...rest }: RangeInputProps): React.JSX.Element {
  const filled = max > min ? ((Math.min(Math.max(value, min), max) - min) / (max - min)) * 100 : 0;
  // CSSProperties has no index for custom properties, so the variable is spread in as a plain record.
  const fill: Record<string, string> = { "--range-fill": `${String(filled)}%` };
  return (
    <input
      className={`focus-ring range-input rounded-full ${className}`}
      max={max}
      min={min}
      style={{ ...style, ...fill }}
      type="range"
      value={value}
      onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      {...rest}
    />
  );
}

type InlineSliderProps = RangeInputProps & {
  /** The value as people read it, such as `40%`. */
  display: string;
};

/** A slider with its value beside it, for the right side of a settings row. */
export function InlineSlider({ display, className = "w-40", ...rest }: InlineSliderProps): React.JSX.Element {
  return (
    <span className="flex items-center gap-2.5">
      <RangeInput aria-valuetext={display} className={className} {...rest} />
      <output className="min-w-9 text-right font-mono text-label tabular-nums text-content/60">{display}</output>
    </span>
  );
}

type SliderProps = {
  label: string;
  ariaLabel?: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix: string;
  /** Overrides `value` + `suffix` when the stored unit isn't the one people read. */
  display?: string;
  onChange: (value: number) => void;
};

/** A labelled slider that fills an inspector panel: name and value on top, track below. */
export function Slider({ label, ariaLabel, hint, value, min, max, step, suffix, display, onChange }: SliderProps): React.JSX.Element {
  const shown = display ?? `${String(value)}${suffix}`;
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-3 text-body font-medium text-content">
        <span>{label}</span>
        <span className="font-mono text-label font-normal tabular-nums text-content/60">{shown}</span>
      </span>
      {hint === undefined ? null : <span className="mt-0.5 block text-label text-content/60">{hint}</span>}
      <RangeInput aria-label={ariaLabel ?? label} aria-valuetext={shown} className="mt-1.5 block w-full" max={max} min={min} step={step} value={value} onChange={onChange} />
    </label>
  );
}
