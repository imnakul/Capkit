import type { ButtonHTMLAttributes, Ref } from "react";

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> & {
  /** Accessible name; also the tooltip unless `title` is given. */
  label: string;
  /** `quiet` sits in a header or card, `outlined` sits in a row of controls. */
  variant?: "quiet" | "outlined";
  size?: "small" | "medium";
  ref?: Ref<HTMLButtonElement>;
};

/** A square button that shows only an icon. */
export function IconButton({ label, variant = "quiet", size = "small", className = "", title, type = "button", children, ...rest }: IconButtonProps): React.JSX.Element {
  return (
    <button
      aria-label={label}
      className={`focus-ring transition-control grid shrink-0 place-items-center rounded-control text-content/60 hover:text-content active:scale-[0.94] disabled:pointer-events-none disabled:opacity-40 motion-reduce:active:scale-100 ${size === "small" ? "size-7" : "size-8"} ${variant === "quiet" ? "hover:bg-content/6 aria-pressed:bg-content/8 aria-pressed:text-content" : "surface-control"} ${className}`}
      title={title ?? label}
      type={type}
      {...rest}
    >
      {children}
    </button>
  );
}
