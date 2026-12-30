import type { SelectHTMLAttributes } from "react";
import { ChevronDown } from "../icons";

type SelectOption<T extends string> = {
  value: T;
  label: string;
  disabled?: boolean;
  /** Neighbouring options with the same group sit under one heading. */
  group?: string;
};

type SelectProps<T extends string> = Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange"> & {
  /** Accessible name. */
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
};

/** The native dropdown under the app's look: Windows draws the open list, so it is never clipped by a panel. */
export function Select<T extends string>({ label, value, options, onChange, className = "", ...rest }: SelectProps<T>): React.JSX.Element {
  return (
    <span className={`relative inline-flex ${className}`}>
      <select
        aria-label={label}
        className="surface-control focus-ring transition-control h-7 w-full min-w-0 cursor-pointer appearance-none truncate rounded-control pl-2.5 pr-7 text-label font-medium text-content disabled:cursor-not-allowed disabled:opacity-40 [&_option]:bg-background-base [&_option]:text-content"
        value={value}
        onChange={(event) => {
          const next = options.find((option) => option.value === event.currentTarget.value);
          if (next !== undefined) onChange(next.value);
        }}
        {...rest}
      >
        {groupOptions(options).map(({ group, items }) => {
          const list = items.map((option) => (
            <option disabled={option.disabled} key={option.value} value={option.value}>
              {option.label}
            </option>
          ));
          return group === undefined ? list : <optgroup key={group} label={group}>{list}</optgroup>;
        })}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-content/45" size={12} />
    </span>
  );
}

function groupOptions<T extends string>(options: readonly SelectOption<T>[]): { group: string | undefined; items: SelectOption<T>[] }[] {
  const groups: { group: string | undefined; items: SelectOption<T>[] }[] = [];
  for (const option of options) {
    const last = groups.at(-1);
    if (last !== undefined && last.group === option.group) last.items.push(option);
    else groups.push({ group: option.group, items: [option] });
  }
  return groups;
}
