import { useRef } from "react";
import { formatDuration } from "../../../domain/recording";
import { type PositionedClip, type ZoomBlock } from "../../../domain/studioProject";
import { Button } from "../../ui/Button";

type Drag = (event: React.PointerEvent<HTMLElement>) => void;
const handleClass = "absolute inset-y-0 z-10 w-2.5 touch-none cursor-ew-resize rounded border-2 border-accent bg-background-base/80 outline-none focus-visible:ring-2 focus-visible:ring-accent/50";

export function Timeline({
  clips, duration, time, selected, zooms, selectedZoom, disabled,
  onSeek, onSelect, onTrim, onSelectZoom, onZoomChange,
}: {
  clips: readonly PositionedClip[];
  duration: number;
  time: number;
  selected: PositionedClip;
  zooms: readonly ZoomBlock[];
  selectedZoom: string | null;
  disabled: boolean;
  onSeek: (time: number) => void;
  onSelect: (id: string) => void;
  onTrim: (side: "start" | "end", time: number) => void;
  onSelectZoom: (id: string) => void;
  onZoomChange: (block: ZoomBlock, patch: Partial<ZoomBlock>) => void;
}): React.JSX.Element {
  const lanes = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const percent = (value: number): number => Math.max(0, Math.min(100, 100 * value / Math.max(duration, 0.001)));
  const origin = selected.start - selected.clip.start;

  function position(clientX: number): number {
    const bounds = lanes.current?.getBoundingClientRect();
    if (bounds === undefined || bounds.width === 0) return 0;
    return Math.max(0, Math.min(duration, (clientX - bounds.left) / bounds.width * duration));
  }

  function begin(event: React.PointerEvent<HTMLElement>, apply: Drag): void {
    if (disabled || event.button > 0) return;
    event.stopPropagation();
    if ("setPointerCapture" in event.currentTarget) event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = apply;
    apply(event);
  }

  const trimHandle = (side: "start" | "end"): React.JSX.Element => (
    <button
      aria-label={side === "start" ? "Trim start" : "Trim end"}
      className={handleClass}
      style={{ [side === "start" ? "left" : "right"]: 0 }}
      disabled={disabled}
      type="button"
      onPointerDown={(event) => {
        // Measured from where the drag began, not from where the pointer sits
        // on the timeline: an outward drag on the first or last clip has to
        // reach past the edited edge to restore footage. \`onTrim\` keeps the
        // result inside the source clip.
        const from = event.clientX;
        const original = selected.clip[side];
        const width = lanes.current?.getBoundingClientRect().width ?? 0;
        const span = duration;
        begin(event, (next) => {
          if (width > 0) onTrim(side, original + (next.clientX - from) / width * span);
        });
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        onTrim(side, selected.clip[side] + (event.key === "ArrowLeft" ? -1 : 1) / selected.clip.source.fps);
      }}
    />
  );

  return (
    <div aria-label="Timeline" className="space-y-1.5" role="group">
      <div className="flex justify-between text-[11px] tabular-nums text-content/55">
        <span>{formatDuration(time)} / {formatDuration(duration)}</span>
        <span>Trim {formatDuration(selected.clip.start)} – {formatDuration(selected.clip.end)}</span>
      </div>
      <div
        className="relative space-y-1"
        ref={lanes}
        onPointerMove={(event) => drag.current?.(event)}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onLostPointerCapture={() => { drag.current = null; }}
      >
        <div
          className="relative h-8 rounded-md border border-content/10 bg-content/8"
          onPointerDown={(event) => begin(event, (next) => onSeek(position(next.clientX)))}
        >
          {clips.map((entry, index) => (
            <div className="absolute inset-y-0" key={entry.clip.id} style={{ left: `${String(percent(entry.start))}%`, width: `${String(percent(entry.end) - percent(entry.start))}%` }}>
              <Button
                aria-label={`Select clip ${String(index + 1)}`}
                aria-pressed={entry.clip.id === selected.clip.id}
                className="!h-full w-full overflow-hidden border border-content/15 px-3 aria-pressed:border-accent/60"
                disabled={disabled}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => { onSelect(entry.clip.id); onSeek(entry.start + entry.overlap); }}
              >
                <span className="truncate">{`Clip ${String(index + 1)}`}</span>
              </Button>
              {entry.clip.id === selected.clip.id ? <>{trimHandle("start")}{trimHandle("end")}</> : null}
            </div>
          ))}
        </div>
        <div className="relative h-7 rounded-md border border-content/10 bg-content/4">
          {zooms.map((block) => {
            const start = Math.max(selected.start, block.start + origin);
            const end = Math.min(selected.end, block.end + origin);
            return (
              <button
                aria-label={`Select zoom at ${formatDuration(start)}`}
                aria-pressed={block.id === selectedZoom}
                className="absolute inset-y-0 min-w-3 touch-none overflow-hidden rounded border border-accent/40 bg-accent/15 px-1 text-[11px] text-content focus-visible:ring-2 focus-visible:ring-accent/50 aria-pressed:bg-accent/30"
                disabled={disabled}
                key={block.id}
                style={{ left: `${String(percent(start))}%`, width: `${String(percent(end) - percent(start))}%` }}
                type="button"
                onPointerDown={(event) => {
                  event.stopPropagation();
                  const at = position(event.clientX);
                  onSelectZoom(block.id);
                  begin(event, (next) => {
                    const delta = position(next.clientX) - at;
                    if (Math.abs(delta) < 0.005) return;
                    const moved = Math.max(selected.clip.start, Math.min(selected.clip.end - (block.end - block.start), block.start + delta));
                    onZoomChange(block, { start: moved, end: moved + block.end - block.start });
                  });
                }}
                onClick={() => onSelectZoom(block.id)}
              >
                {`${block.scale.toFixed(1)}×`}
              </button>
            );
          })}
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-20 w-px bg-accent" style={{ left: `${String(percent(time))}%` }} />
      </div>
      <input
        aria-label="Playhead"
        className="block h-2 w-full accent-accent disabled:opacity-50"
        disabled={disabled}
        min={0}
        max={duration}
        step={0.01}
        type="range"
        value={time}
        onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
      />
    </div>
  );
}
