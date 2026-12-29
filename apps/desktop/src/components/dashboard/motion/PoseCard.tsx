import type { CSSProperties } from "react";
import { angleSettings } from "../../../domain/motionCamera";
import type { MotionAngle } from "../../../domain/motionProject";

type Turn = { readonly yaw: number; readonly pitch: number; readonly roll: number };

/** The same turns the camera uses, written for CSS. */
function turn({ yaw, pitch, roll }: Turn, more = ""): string {
  return `rotateZ(${String(-roll)}deg) rotateX(${String(pitch)}deg) rotateY(${String(yaw)}deg) ${more}`;
}

type PoseCardProps = {
  angle: MotionAngle;
  /** Where the card turns while its tile is pointed at. */
  hoverAngle?: MotionAngle;
  /** A picture on the card; plain lines without it. */
  url?: string | null;
  className?: string;
};

/** A small card in the position of a camera angle. Must sit inside a `Tile`. */
export function PoseCard({ angle, hoverAngle = angle, url = null, className = "h-3/5 aspect-[1.5]" }: PoseCardProps): React.JSX.Element {
  // The angle is data, so it reaches the class names as a variable.
  const style = { "--pose": turn(angleSettings[angle]), "--pose-next": turn(angleSettings[hoverAngle], "scale(1.08)") } as CSSProperties;
  return (
    <span
      className={`transition-movement block shrink-0 overflow-hidden rounded-inner border border-content/45 bg-background-base [transform:var(--pose)] group-hover/tile:[transform:var(--pose-next)] motion-reduce:group-hover/tile:[transform:var(--pose)] ${className}`}
      style={style}
    >
      {url === null ? (
        <span className="flex size-full flex-col gap-[8%] p-[10%]">
          <span className="h-[14%] w-1/2 rounded-full bg-content/45" />
          <span className="h-[10%] w-4/5 rounded-full bg-content/15" />
          <span className="min-h-0 flex-1 rounded-inner bg-content/10" />
        </span>
      ) : <img alt="" className="size-full object-cover object-top" draggable={false} src={url} />}
    </span>
  );
}

/** Gives the cards inside it depth. */
export const poseStage = "grid size-full place-items-center overflow-hidden bg-content/6 [perspective:14rem]";
