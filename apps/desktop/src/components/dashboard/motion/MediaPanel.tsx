import { mediaSize, type MotionMedia } from "../../../domain/motionProject";
import { formatDuration } from "../../../domain/recording";
import { Delete, ImageAdd, Refresh } from "../../icons";
import { Button } from "../../ui/Button";
import { Hint } from "../../ui/fields";
import { IconButton } from "../../ui/IconButton";
import { MediaThumbnail } from "./ShotPanel";

export function mediaDetails(media: MotionMedia): string {
  const { width, height } = mediaSize(media);
  const pixels = `${String(Math.round(width))} × ${String(Math.round(height))}`;
  return media.kind === "video" ? `${pixels} · ${formatDuration(media.recording.durationSeconds)}` : pixels;
}

type MediaPanelProps = {
  media: readonly MotionMedia[];
  missing: ReadonlySet<string>;
  picking: boolean;
  onAdd: () => void;
  onReplace: (id: string) => void;
  onRemove: (id: string) => void;
};

/** The pictures and videos of a project. The files themselves are never changed. */
export function MediaPanel({ media, missing, picking, onAdd, onReplace, onRemove }: MediaPanelProps): React.JSX.Element {
  return (
    <div className="space-y-2.5">
      <Button className="w-full" disabled={picking || media.length >= 40} onClick={onAdd}>
        <ImageAdd aria-hidden="true" size={14} />
        {picking ? "Opening…" : "Add pictures or videos"}
      </Button>
      <ul className="space-y-1.5">
        {media.map((item) => (
          <li className="flex items-center gap-2.5 rounded-control border border-content/10 bg-content/4 p-1.5" key={item.id}>
            <span className="relative block h-10 w-14 shrink-0 overflow-hidden rounded-inner bg-content/8"><MediaThumbnail media={item} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body text-content" title={item.name}>{item.name}</span>
              <span className={`block truncate text-caption tabular-nums ${missing.has(item.id) ? "text-warning" : "text-content/60"}`}>
                {missing.has(item.id) ? "File not found" : mediaDetails(item)}
              </span>
            </span>
            <IconButton disabled={picking} label={`Replace ${item.name}`} onClick={() => onReplace(item.id)}><Refresh aria-hidden="true" size={12} /></IconButton>
            <IconButton disabled={media.length < 2} label={`Remove ${item.name} from this project`} onClick={() => onRemove(item.id)}><Delete aria-hidden="true" size={12} /></IconButton>
          </li>
        ))}
      </ul>
      <Hint>Choose files from anywhere on this PC. Your originals stay as they are.</Hint>
    </div>
  );
}
