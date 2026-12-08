import { FEATURE_CARDS } from "@/lib/v2-content";
import { Card } from "../Card";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { ACCENT, TEXT } from "../typography";
import { FeatureVisual } from "../visuals/FeatureVisual";

export function Features(): React.JSX.Element {
  return (
    <Section id="features">
      <SectionHeader
        eyebrow="Features"
        title={["All the Snipping Tool skips.", "Right where you need it."]}
        lead="Snap to windows and buttons, annotate in place, redact for real, pull text with on-device OCR, pin for reference and capture whole scrolling pages."
        leadClassName="max-w-[600px]"
      />
      <ul className="grid grid-cols-1 gap-4 tablet:grid-cols-2 desktop:grid-cols-3">
        {FEATURE_CARDS.map((card, index) => (
          <li key={card.feature} className={card.spanClassName}>
            <Reveal delay={(index % 3) * 0.08} className="h-full">
              <Card className="flex h-full flex-col">
                <div className="h-[240px] tablet:h-[280px]">
                  <FeatureVisual feature={card.feature} accent={ACCENT} />
                </div>
                <div className="flex flex-col gap-2 px-7 pt-1 pb-7">
                  <h3 className={TEXT.heading3}>{card.title}</h3>
                  <p className={`${TEXT.body} max-w-[480px]`}>{card.body}</p>
                </div>
              </Card>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  );
}
