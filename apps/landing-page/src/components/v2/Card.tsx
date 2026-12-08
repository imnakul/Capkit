import type { ReactNode } from "react";
import { CardGlow } from "./visuals/CardGlow";
import { Grain } from "./visuals/Grain";
import { Icon, type IconName } from "./Icon";

type CardProps = {
  children: ReactNode;
  className?: string;
  /** Corner radius in px; keeps the glow ring aligned with the card edge. */
  radius?: number;
};

/** Surface card with the Framer grain texture and pointer glow layered on top (pointer events pass through). */
export function Card({ children, className = "", radius = 16 }: CardProps): React.JSX.Element {
  return (
    <div
      className={`relative overflow-hidden border border-v2-line bg-v2-surface ${className}`}
      style={{ borderRadius: radius }}
    >
      {children}
      <Grain opacity={0.16} size={180} style={{ position: "absolute", inset: 0 }} />
      <CardGlow radius={radius} intensity={1} style={{ position: "absolute", inset: 0, width: "auto", height: "auto" }} />
    </div>
  );
}

export function IconBox({ name }: { name: IconName }): React.JSX.Element {
  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-white/10 bg-white/2 text-v2-accent">
      <span aria-hidden="true" className="absolute inset-0 bg-v2-accent opacity-14" />
      <Icon name={name} size={20} className="relative" />
    </span>
  );
}
