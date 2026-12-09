import { COMPARE_COLUMNS } from "@/lib/v2-content";
import { Card } from "../Card";
import { Icon } from "../Icon";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { TEXT } from "../typography";

export function Compare(): React.JSX.Element {
  return (
    <Section id="compare">
      <SectionHeader
        eyebrow="Why CapKit"
        title={["Faster than the suites.", "Deeper than the built-in."]}
        lead="Most people juggle a snipping tool, a recorder, a mockup site and a sharing app. CapKit puts the useful parts in one small kit that stays out of your way."
        leadClassName="max-w-[640px]"
      />
      <ul className="grid grid-cols-1 gap-4 desktop:grid-cols-3">
        {COMPARE_COLUMNS.map((column, index) => (
          <li key={column.title}>
            <Reveal delay={index * 0.08} className="h-full">
              <Card className={`flex h-full flex-col gap-4 p-7 ${column.isCapKit ? "border-v2-accent" : ""}`}>
                {column.isCapKit && (
                  <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-v2-accent opacity-7" />
                )}
                <h3 className={`${TEXT.heading3} relative`}>{column.title}</h3>
                <div aria-hidden="true" className="relative h-px bg-v2-line" />
                <ul className="relative flex flex-col gap-3">
                  {column.rows.map((row) => (
                    <li key={row.text} className="flex items-start gap-2.5">
                      <Icon
                        name={row.isIncluded ? "tick" : "cancel"}
                        size={18}
                        className={`mt-[3px] shrink-0 ${row.isIncluded ? "text-v2-accent" : "text-v2-dim"}`}
                      />
                      <span className={`${TEXT.body} ${row.isIncluded ? "text-v2-text" : "text-v2-muted"}`}>
                        <span className="sr-only">{row.isIncluded ? "Yes: " : "No: "}</span>
                        {row.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  );
}
