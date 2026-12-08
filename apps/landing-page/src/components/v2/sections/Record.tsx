import { RECORD_POINTS } from "@/lib/v2-content";
import { PointCard } from "../PointCard";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { RecordDemo } from "../visuals/RecordDemo";

export function Record(): React.JSX.Element {
  return (
    <Section id="record">
      <SectionHeader
        eyebrow="Screen record · Alt+Shift+R"
        title={["The auto-zoom recorder", "Windows was missing."]}
        lead="Record a screen, window or area. CapKit tracks every click, so the video zooms in where it matters, the cursor glides, and the edit is mostly done before you press stop."
        leadClassName="max-w-[640px]"
      />
      <Reveal y={32} className="h-[200px] tablet:h-[400px] desktop:h-[560px]">
        <RecordDemo />
      </Reveal>
      <ul className="grid grid-cols-1 gap-3 tablet:grid-cols-2 tablet:gap-4 desktop:grid-cols-3">
        {RECORD_POINTS.map((point, index) => (
          <li key={point.title}>
            <PointCard {...point} delay={(index % 3) * 0.08} />
          </li>
        ))}
      </ul>
    </Section>
  );
}
