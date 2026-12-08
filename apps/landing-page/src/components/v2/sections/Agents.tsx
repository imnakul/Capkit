import { AGENT_POINTS } from "@/lib/v2-content";
import { PointCard } from "../PointCard";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { TEXT } from "../typography";
import { AgentDemo } from "../visuals/AgentDemo";

export function Agents(): React.JSX.Element {
  return (
    <Section id="agents">
      <SectionHeader
        eyebrow="For AI agents · Beta"
        title={["Show your AI agent", "exactly what you mean."]}
        lead="Pair the CapKit Inspector extension, click elements on any web page and comment on each. CapKit copies compact text your agent can act on, no extra prompt needed."
        leadClassName="max-w-[640px]"
      />
      <Reveal y={32} className="h-[190px] tablet:h-[360px] desktop:h-[520px]">
        <AgentDemo />
      </Reveal>
      <ul className="grid grid-cols-1 gap-3 tablet:grid-cols-3 tablet:gap-4">
        {AGENT_POINTS.map((point, index) => (
          <li key={point.title}>
            <PointCard {...point} delay={index * 0.08} />
          </li>
        ))}
      </ul>
      <p className={`${TEXT.small} max-w-[760px]`}>
        Developer tools is off by default and in beta. The extension works in Chrome and Aside, installs unpacked for
        now, and adds Font and Colour tools for copying CSS and hex values.
      </p>
    </Section>
  );
}
