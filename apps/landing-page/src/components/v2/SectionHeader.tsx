import type { ReactNode } from "react";
import { Reveal } from "./Reveal";
import { TEXT } from "./typography";

type SectionHeaderProps = {
  eyebrow: string;
  /** Two lines; the second renders in the muted heading colour. */
  title: readonly [string, string];
  lead?: ReactNode;
  titleClassName?: string;
  leadClassName?: string;
  className?: string;
};

export function SectionHeader({
  eyebrow,
  title,
  lead,
  titleClassName = "",
  leadClassName = "",
  className = "",
}: SectionHeaderProps): React.JSX.Element {
  return (
    <Reveal className={`flex flex-col gap-5 ${className}`}>
      <p className={TEXT.eyebrow}>{eyebrow}</p>
      <h2 className={`${TEXT.heading2} ${titleClassName}`}>
        <span className="block">{title[0]}</span>
        <span className="block text-v2-heading-muted">{title[1]}</span>
      </h2>
      {lead !== undefined && <p className={`${TEXT.lead} ${leadClassName}`}>{lead}</p>}
    </Reveal>
  );
}

type SectionProps = {
  id?: string;
  label?: string;
  children: ReactNode;
  className?: string;
};

/** Page section with the shared top hairline, padding and vertical rhythm. */
export function Section({ id, label, children, className = "" }: SectionProps): React.JSX.Element {
  return (
    <section
      id={id}
      aria-label={label}
      className={`flex scroll-mt-16 flex-col gap-12 px-5 py-24 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] tablet:gap-14 tablet:px-10 tablet:py-[120px] desktop:gap-16 desktop:px-16 desktop:py-36 ${className}`}
    >
      {children}
    </section>
  );
}
