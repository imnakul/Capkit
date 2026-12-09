import { STATS } from "@/lib/v2-content";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { TEXT } from "../typography";
import { CardGlow } from "../visuals/CardGlow";
import { Grain } from "../visuals/Grain";

export function Performance(): React.JSX.Element {
  return (
    <Section id="performance">
      <SectionHeader
        eyebrow="Performance"
        title={["Fast when you need it.", "Invisible when you don’t."]}
        lead="CapKit stays resident with almost nothing loaded. Capture, editing, scrolling and export workers start only when you invoke them."
        leadClassName="max-w-[640px]"
      />
      <Reveal className="relative overflow-hidden rounded-2xl border border-v2-line">
        <ul className="grid grid-cols-1 gap-px bg-v2-line tablet:grid-cols-2">
          {STATS.map((stat) => (
            <li key={stat.label} className="flex flex-col gap-2.5 bg-v2-surface px-7 py-8">
              <p className={TEXT.stat}>{stat.value}</p>
              <p className={TEXT.uiLabel}>{stat.label}</p>
              <p className={TEXT.body}>{stat.body}</p>
            </li>
          ))}
        </ul>
        <Grain opacity={0.16} size={180} style={{ position: "absolute", inset: 0 }} />
        <CardGlow radius={16} intensity={1} style={{ position: "absolute", inset: 0, width: "auto", height: "auto" }} />
      </Reveal>
    </Section>
  );
}
