import { WORKFLOW_STEPS } from "@/lib/v2-content";
import { Keys } from "../Keycap";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { TEXT } from "../typography";
import { CardGlow } from "../visuals/CardGlow";

export function Workflow(): React.JSX.Element {
  return (
    <Section id="workflow">
      <SectionHeader
        eyebrow="Workflow"
        title={["One shortcut.", "Zero detours."]}
        titleClassName="max-w-[760px]"
        lead="Every capture follows the same five beats. No editor window to open, nothing to close afterwards."
        leadClassName="max-w-[600px]"
      />
      <div className="relative overflow-hidden rounded-2xl border border-v2-line bg-v2-surface">
        <ol className="flex flex-col desktop:flex-row">
          {WORKFLOW_STEPS.map((step, index) => (
            <li
              key={step.number}
              className={`w-full desktop:h-[260px] desktop:w-auto desktop:flex-1 ${
                index > 0
                  ? "shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] desktop:shadow-[inset_1px_0_0_rgba(255,255,255,0.08)]"
                  : ""
              }`}
            >
              <Reveal delay={index * 0.08} className="flex h-full flex-col gap-3.5 p-6 tablet:p-7">
                <span className={`${TEXT.small} text-v2-accent`}>{step.number}</span>
                <h3 className={TEXT.heading3}>{step.title}</h3>
                <p className={TEXT.body}>{step.body}</p>
                {step.keys.length > 0 && <Keys keys={step.keys} gapClassName="gap-1.5" className="pt-1.5" />}
              </Reveal>
            </li>
          ))}
        </ol>
        <CardGlow radius={16} intensity={1} style={{ position: "absolute", inset: 0, width: "auto", height: "auto" }} />
      </div>
    </Section>
  );
}
