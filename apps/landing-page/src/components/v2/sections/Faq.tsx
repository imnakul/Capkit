import { FAQS } from "@/lib/v2-content";
import { Card } from "../Card";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { TEXT } from "../typography";

export function Faq(): React.JSX.Element {
  return (
    <Section id="faq">
      <SectionHeader eyebrow="FAQ" title={["Questions,", "answered."]} />
      <ul className="grid grid-cols-1 gap-3 tablet:grid-cols-2 tablet:gap-4">
        {FAQS.map((faq, index) => (
          <li key={faq.question}>
            <Reveal delay={(index % 2) * 0.08} className="h-full">
              <Card className="flex h-full flex-col gap-2.5 p-7">
                <h3 className={TEXT.heading3}>{faq.question}</h3>
                <p className={TEXT.body}>{faq.answer}</p>
              </Card>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  );
}
