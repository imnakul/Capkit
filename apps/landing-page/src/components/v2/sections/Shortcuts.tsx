import { SHORTCUTS } from "@/lib/v2-content";
import { Card } from "../Card";
import { Keys } from "../Keycap";
import { Reveal } from "../Reveal";
import { Section, SectionHeader } from "../SectionHeader";
import { TEXT } from "../typography";

export function Shortcuts(): React.JSX.Element {
  return (
    <Section id="shortcuts">
      <div className="flex flex-col gap-12 tablet:gap-14 desktop:flex-row desktop:gap-16">
        <SectionHeader
          eyebrow="Shortcuts"
          title={["Keyboard-first.", "Mouse optional."]}
          lead="Every tool has a global shortcut, and every finishing action is one key away while you capture. Change any of them in Settings."
          leadClassName="max-w-[420px]"
          className="w-full desktop:flex-1"
        />
        <Reveal delay={0.1} className="w-full desktop:flex-1">
          <Card>
            <ul>
              {SHORTCUTS.map((shortcut, index) => (
                <li
                  key={shortcut.action}
                  className={`flex items-center justify-between gap-4 px-6 py-4 ${
                    index > 0 ? "shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]" : ""
                  }`}
                >
                  <span className={TEXT.uiLabel}>{shortcut.action}</span>
                  <Keys keys={shortcut.keys} gapClassName="gap-1.5" />
                </li>
              ))}
            </ul>
          </Card>
        </Reveal>
      </div>
    </Section>
  );
}
