import { Card, IconBox } from "./Card";
import type { IconName } from "./Icon";
import { Reveal } from "./Reveal";
import { TEXT } from "./typography";

type PointCardProps = { title: string; icon: IconName; body: string; delay: number };

/** Small icon card used under the Record and AI agent demos. */
export function PointCard({ title, icon, body, delay }: PointCardProps): React.JSX.Element {
  return (
    <Reveal delay={delay} className="h-full">
      <Card radius={14} className="flex h-full flex-col gap-3 p-6">
        <IconBox name={icon} />
        <h3 className={TEXT.heading3}>{title}</h3>
        <p className={TEXT.body}>{body}</p>
      </Card>
    </Reveal>
  );
}
