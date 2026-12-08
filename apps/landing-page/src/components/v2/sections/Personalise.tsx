import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { Personalise as PersonaliseDemo } from "../visuals/Personalise";

export function Personalise(): React.JSX.Element {
  return (
    <Section id="personalise">
      <SectionHeader
        eyebrow="Make it yours"
        title={["Your colour.", "Your glass."]}
        lead="Pick any accent and choose how much of your desktop shows through. Try it here: this whole page follows your choice."
        leadClassName="max-w-[640px]"
      />
      <Reveal delay={0.1} className="h-[700px] tablet:h-[740px] desktop:h-[540px]">
        <PersonaliseDemo startView="screenshots" />
      </Reveal>
    </Section>
  );
}
