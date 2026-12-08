import { KIT_TOOLS } from "@/lib/v2-content";
import { Card, IconBox } from "../Card";
import { Keys } from "../Keycap";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { TEXT } from "../typography";

export function Kit(): React.JSX.Element {
  return (
    <Section id="kit">
      <SectionHeader
        eyebrow="What’s in the kit"
        title={["Five tools.", "One shortcut away."]}
        titleClassName="max-w-[820px]"
        lead="Cap for capture. Kit because it’s small, light and always within reach. Each tool loads only when you use it, then gets out of the way."
        leadClassName="max-w-[640px]"
      />
      <ul className="grid grid-cols-1 gap-4 tablet:grid-cols-2 desktop:grid-cols-6">
        {KIT_TOOLS.map((tool, index) => (
          <li key={tool.title} className={tool.spanClassName}>
            <Reveal delay={(index % 3) * 0.08} className="h-full">
              <Card className="flex h-full flex-col gap-3.5 p-7">
                <div className="flex items-start justify-between gap-3">
                  <IconBox name={tool.icon} />
                  {tool.keys.length > 0 && <Keys keys={tool.keys} />}
                </div>
                <div aria-hidden="true" className="h-1.5" />
                <h3 className={TEXT.heading3}>{tool.title}</h3>
                <p className={TEXT.body}>{tool.body}</p>
              </Card>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  );
}
