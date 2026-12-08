import { STUDIO_CHECKLIST } from "@/lib/v2-content";
import { Card } from "../Card";
import { Icon } from "../Icon";
import { Reveal } from "../Reveal";
import { Section } from "../SectionHeader";
import { ACCENT, TEXT } from "../typography";
import { FeatureVisual } from "../visuals/FeatureVisual";

export function Studio(): React.JSX.Element {
  return (
    <Section id="studio">
      <div className="flex flex-col items-start gap-10 tablet:gap-12 desktop:flex-row desktop:items-center desktop:gap-14">
        <Reveal className="h-[300px] w-full tablet:h-[440px] desktop:h-[480px] desktop:flex-1">
          <Card radius={18} className="h-full">
            <FeatureVisual feature="showcase" accent={ACCENT} />
          </Card>
        </Reveal>
        <Reveal delay={0.1} className="flex w-full flex-col gap-5 desktop:flex-1">
          <p className={TEXT.eyebrow}>Studio</p>
          <h2 className={TEXT.heading2}>
            <span className="block">Make it look good</span>
            <span className="block text-v2-heading-muted">before anyone sees it.</span>
          </h2>
          <p className={TEXT.lead}>
            Showcase turns raw captures into post-ready images and clips. Save a look once, star it, and every capture
            you send with Save &amp; Showcase gets it.
          </p>
          <ul className="flex flex-col gap-3 pt-2">
            {STUDIO_CHECKLIST.map((item) => (
              <li key={item} className="flex items-center gap-2.5">
                <Icon name="tick" size={18} className="shrink-0 text-v2-accent" />
                <span className={`${TEXT.body} text-v2-text`}>{item}</span>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </Section>
  );
}
