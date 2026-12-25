import type { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
};

const variantClasses: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-ink shadow-[inset_0_1px_0_rgb(255_255_255/35%)] hover:brightness-95",
  secondary: "bg-content/6 text-content hover:bg-content/10",
  ghost: "text-content/60 hover:bg-content/6 hover:text-content aria-pressed:bg-content/8 aria-pressed:text-content",
  danger: "text-danger hover:bg-danger/10",
};

/** Every variant dips when pressed. Disabled buttons drop to 40% and ignore hover and press. */
export function Button({ variant = "secondary", className = "", type = "button", ...rest }: ButtonProps): React.JSX.Element {
  return (
    <button
      className={`focus-ring transition-control inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-control px-2.5 text-label font-medium active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 motion-reduce:active:scale-100 ${variantClasses[variant]} ${className}`}
      type={type}
      {...rest}
    />
  );
}
