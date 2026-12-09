import { PRIVACY_POINTS } from "@/lib/v2-content";
import { Card, IconBox } from "../Card";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { TEXT } from "../typography";

export function Privacy(): React.JSX.Element {
  return (
    <Section id="privacy">
      <SectionHeader
        eyebrow="Privacy"
        title={["Local by default.", "Yours by design."]}
        lead="Your captures are your business. CapKit works entirely on your machine."
        leadClassName="max-w-[640px]"
      />
      <ul className="flex flex-col gap-4 tablet:flex-row">
        {PRIVACY_POINTS.map((point, index) => (
          <li key={point.title} className="tablet:flex-1">
            <Reveal delay={index * 0.08} className="h-full">
              <Card className="flex h-full flex-col gap-3 p-7">
                <IconBox name={point.icon} />
                <div aria-hidden="true" className="h-2" />
                <h3 className={TEXT.heading3}>{point.title}</h3>
                <p className={TEXT.body}>{point.body}</p>
              </Card>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  );
}
