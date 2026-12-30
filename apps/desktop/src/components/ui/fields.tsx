import { RotateCounterClockwise } from "../icons";
import { Button } from "./Button";
import { Switch } from "./Switch";

const inputClass =
  "surface-control focus-ring transition-control h-8 w-full rounded-control px-2.5 text-body text-content placeholder:text-content/45 focus:border-content/45";

/** The title of an inspector panel with its reset. */
export function PanelHeading({ title, resetLabel, onReset }: { title: string; resetLabel: string; onReset: () => void }): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="min-w-0 truncate text-body font-semibold text-content">{title}</h2>
      <Button aria-label={resetLabel} variant="ghost" onClick={onReset}>
        <RotateCounterClockwise aria-hidden="true" size={12} />
        Reset
      </Button>
    </div>
  );
}

export function ControlLabel({ label, hint }: { label: string; hint?: string }): React.JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p className="text-body font-medium text-content">{label}</p>
      {hint === undefined ? null : <p className="text-right text-label text-content/60">{hint}</p>}
    </div>
  );
}

type ToggleProps = { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean };

export function Toggle({ label, checked, onChange, disabled = false }: ToggleProps): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <span className="text-body font-medium text-content">{label}</span>
      <Switch checked={checked} disabled={disabled} label={label} onChange={onChange} />
    </div>
  );
}

type ColorWellProps = { label: string; value: string; onChange: (value: string) => void; disabled?: boolean };

/** A round swatch that opens the system colour picker. */
export function ColorWell({ label, value, onChange, disabled = false }: ColorWellProps): React.JSX.Element {
  return (
    <input
      aria-label={label}
      className="focus-ring transition-control size-7 shrink-0 cursor-pointer appearance-none overflow-hidden rounded-full border border-content/15 bg-transparent p-0.5 hover:border-content/45 disabled:cursor-not-allowed disabled:opacity-40 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0"
      disabled={disabled}
      title={label}
      type="color"
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <ColorWell label={label} value={value} onChange={onChange} />
      <span className="text-body font-medium text-content">{label}</span>
      <span className="ml-auto font-mono text-label text-content/45">{value}</span>
    </div>
  );
}

type NumberFieldProps = { label: string; ariaLabel: string; value: number; min: number; max: number; onChange: (value: number) => void };

export function NumberField({ label, ariaLabel, value, min, max, onChange }: NumberFieldProps): React.JSX.Element {
  return (
    <label className="block flex-1">
      <span className="text-label text-content/60">{label}</span>
      <input
        aria-label={ariaLabel}
        className={`${inputClass} mt-1`}
        max={max}
        min={min}
        type="number"
        value={value}
        onChange={(event) => {
          const parsed = Number(event.currentTarget.value);
          if (Number.isFinite(parsed)) onChange(Math.min(Math.max(parsed, min), max));
        }}
      />
    </label>
  );
}

type TextFieldProps = { label: string; value: string; placeholder?: string; onChange: (value: string) => void };

export function TextField({ label, value, placeholder, onChange }: TextFieldProps): React.JSX.Element {
  return (
    <label className="block">
      <span className="text-body font-medium text-content">{label}</span>
      <input aria-label={label} className={`${inputClass} mt-1.5`} placeholder={placeholder} value={value} onChange={(event) => onChange(event.currentTarget.value)} />
    </label>
  );
}

/** A quiet line of help inside a panel, such as why a group of controls is off. */
export function Hint({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <p className="rounded-control border border-dashed border-content/15 px-2.5 py-2 text-label text-content/60">{children}</p>;
}
