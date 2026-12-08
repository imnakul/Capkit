import type { ReactNode } from "react";
import { FOCUS_RING } from "./typography";

type ButtonLinkProps = {
  href: string;
  variant: "primary" | "secondary";
  children: ReactNode;
  /** Opens in a new tab with safe rel attributes; use for off-site links. */
  external?: boolean;
};

const VARIANT_CLASSES = {
  primary:
    "bg-v2-accent text-v2-on-accent shadow-[0_0_0_1px_rgba(255,255,255,0.12),0_10px_28px_-10px_rgba(0,0,0,0.6)] hover:shadow-[0_0_0_1px_rgba(255,255,255,0.16),0_12px_30px_-10px_rgba(0,0,0,0.65)]",
  secondary: "border border-white/12 bg-[#25272c] text-v2-text hover:border-white/20 hover:bg-[#2c2e34]",
} as const;

/** Windows logo from svgl.app (library/windows.svg), drawn in the button text colour. */
function WindowsGlyph(): React.JSX.Element {
  return (
    <svg viewBox="0 0 88 88" width={16} height={16} fill="currentColor" aria-hidden="true" focusable="false">
      <path d="m0 12.402 35.687-4.86.016 34.423-35.67.203zm35.67 33.529.028 34.453L.028 75.48.026 45.7zm4.326-39.025L87.314 0v41.527l-47.318.376zm47.329 39.349-.011 41.34-47.318-6.678-.066-34.739z" />
    </svg>
  );
}

function ArrowGlyph(): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M18.5 12L4.99997 12" />
      <path d="M13 18C13 18 19 13.5811 19 12C19 10.4188 13 6 13 6" />
    </svg>
  );
}

/** Primary shows the Windows mark before the label; secondary shows an arrow after it. */
export function ButtonLink({ href, variant, children, external = false }: ButtonLinkProps): React.JSX.Element {
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={`inline-flex h-11 shrink-0 items-center justify-center gap-2.5 rounded-[10px] px-5 text-[15px] font-semibold leading-none whitespace-nowrap transition-[background-color,border-color,box-shadow,scale] duration-300 ease-out active:scale-[0.98] ${VARIANT_CLASSES[variant]} ${FOCUS_RING}`}
    >
      {variant === "primary" && <WindowsGlyph />}
      <span className="pb-1">{children}</span>
      {variant === "secondary" && <ArrowGlyph />}
    </a>
  );
}
