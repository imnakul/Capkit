import { useRef } from "react";
import { shotLength, type Keyframe, type PlacedShot } from "../../../domain/motionProject";
import { Button } from "../../ui/Button";
import { RangeInput } from "../../ui/Slider";

type Drag = (event: React.PointerEvent<HTMLElement>) => void;

const handleClass = "absolute inset-y-0 right-0 z-10 w-2.5 touch-none cursor-ew-resize rounded-inner border-2 border-accent bg-background-base/80 focus-ring";
const lengthStep = 0.1;

export function limitLength(seconds: number): number {
  return Math.min(shotLength.max, Math.max(shotLength.min, Math.round(seconds * 10) / 10));
}

type ShotTimelineProps = {
  placed: readonly PlacedShot[];
  duration: number;
  time: number;
  selected: PlacedShot;
  /** The camera of the selected shot. */
  keys: readonly Keyframe[];
  /** False while the simple controls decide the camera: the keyframes only show what they do. */
  editable: boolean;
  selectedKey: string | null;
  disabled: boolean;
  onSeek: (time: number) => void;
  onSelect: (id: string) => void;
  onResize: (id: string, seconds: number) => void;
  onSelectKey: (id: string) => void;
  onMoveKey: (id: string, at: number) => void;
};

/** The shots by length, and the camera positions of the selected one. */
export function ShotTimeline({
  placed, duration, time, selected, keys, editable, selectedKey, disabled,
  onSeek, onSelect, onResize, onSelectKey, onMoveKey,
}: ShotTimelineProps): React.JSX.Element {
  const lanes = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const percent = (value: number): string => `${String(Math.max(0, Math.min(100, 100 * value / Math.max(duration, 0.001))))}%`;

  function position(clientX: number): number {
    const bounds = lanes.current?.getBoundingClientRect();
    if (bounds === undefined || bounds.width === 0) return 0;
    return Math.max(0, Math.min(duration, (clientX - bounds.left) / bounds.width * duration));
  }

  function begin(event: React.PointerEvent<HTMLElement>, apply: Drag, now = true): void {
    if (disabled || event.button > 0) return;
    event.stopPropagation();
    if ("setPointerCapture" in event.currentTarget) event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = apply;
    if (now) apply(event);
  }

  function beginResize(event: React.PointerEvent<HTMLElement>): void {
    // The whole lane gets longer with the shot, so the scale stays as it was when the drag began.
    const width = lanes.current?.getBoundingClientRect().width ?? 0;
    const perPixel = width > 0 ? duration / width : 0;
    const from = event.clientX;
    const { id, seconds } = selected.shot;
    begin(event, (next) => onResize(id, limitLength(seconds + (next.clientX - from) * perPixel)), false);
  }

  const end = (): void => { drag.current = null; };
  return (
    <div aria-label="Timeline" className="space-y-1.5" role="group">
      <div className="flex justify-between text-caption tabular-nums text-content/60">
        <span>{`${time.toFixed(1)} / ${duration.toFixed(1)} s`}</span>
        <span>{`Shot ${String(placed.indexOf(selected) + 1)}: ${selected.shot.seconds.toFixed(1)} s`}</span>
      </div>
      <div
        className="relative space-y-1"
        ref={lanes}
        onLostPointerCapture={end}
        onPointerCancel={end}
        onPointerMove={(event) => drag.current?.(event)}
        onPointerUp={end}
      >
        <div
          className="relative h-8 rounded-control border border-content/10 bg-content/8"
          onPointerDown={(event) => begin(event, (next) => onSeek(position(next.clientX)))}
        >
          {placed.map(({ shot, start }, index) => (
            <div className="absolute inset-y-0" key={shot.id} style={{ left: percent(start), width: percent(shot.seconds) }}>
              <Button
                aria-label={`Select shot ${String(index + 1)}`}
                aria-pressed={shot.id === selected.shot.id}
                className="!h-full w-full overflow-hidden border border-content/15 !px-2 aria-pressed:border-accent/60"
                disabled={disabled}
                onClick={() => onSelect(shot.id)}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <span className="truncate">{index + 1}</span>
              </Button>
              {shot.id !== selected.shot.id ? null : (
                <button
                  aria-label={`Length of shot ${String(index + 1)}`}
                  aria-orientation="horizontal"
                  aria-valuemax={shotLength.max}
                  aria-valuemin={shotLength.min}
                  aria-valuenow={shot.seconds}
                  aria-valuetext={`${shot.seconds.toFixed(1)} seconds`}
                  className={handleClass}
                  disabled={disabled}
                  role="slider"
                  type="button"
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                    event.preventDefault();
                    onResize(shot.id, limitLength(shot.seconds + (event.key === "ArrowLeft" ? -lengthStep : lengthStep)));
                  }}
                  onPointerDown={beginResize}
                />
              )}
            </div>
          ))}
        </div>
        <div
          className="relative h-6 rounded-control border border-content/10 bg-content/4"
          onPointerDown={(event) => begin(event, (next) => onSeek(position(next.clientX)))}
        >
          <span
            aria-hidden="true"
            className="absolute inset-y-0 rounded-inner bg-content/6"
            style={{ left: percent(selected.start), width: percent(selected.shot.seconds) }}
          />
          {keys.map((key, index) => {
            const at = selected.start + key.at * selected.shot.seconds;
            const place = { left: percent(at) };
            const diamond = "block size-2.5 rotate-45 border";
            if (!editable) {
              return (
                <span aria-hidden="true" className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2" key={key.id} style={place}>
                  <span className={`${diamond} border-content/45 bg-content/15`} />
                </span>
              );
            }
            return (
              <button
                aria-label={`Keyframe ${String(index + 1)} at ${(key.at * selected.shot.seconds).toFixed(2)} seconds`}
                aria-pressed={key.id === selectedKey}
                className="focus-ring group/key absolute top-1/2 z-10 grid size-5 -translate-x-1/2 -translate-y-1/2 touch-none cursor-ew-resize place-items-center rounded-inner"
                disabled={disabled}
                key={key.id}
                style={place}
                type="button"
                onClick={() => onSelectKey(key.id)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  event.preventDefault();
                  const step = 0.05 / selected.shot.seconds;
                  onMoveKey(key.id, Math.min(1, Math.max(0, key.at + (event.key === "ArrowLeft" ? -step : step))));
                }}
                onPointerDown={(event) => {
                  const from = event.clientX;
                  const { start, shot } = selected;
                  onSelectKey(key.id);
                  begin(event, (next) => {
                    if (Math.abs(next.clientX - from) < 2) return;
                    onMoveKey(key.id, Math.min(1, Math.max(0, (position(next.clientX) - start) / shot.seconds)));
                  }, false);
                }}
              >
                <span className={`${diamond} transition-control border-content/60 bg-background-base group-hover/key:border-content group-aria-pressed/key:border-accent group-aria-pressed/key:bg-accent`} />
              </button>
            );
          })}
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-20 w-px bg-accent" style={{ left: percent(time) }} />
      </div>
      <RangeInput
        aria-label="Playhead"
        aria-valuetext={`${time.toFixed(1)} of ${duration.toFixed(1)} seconds`}
        className="block w-full"
        disabled={disabled}
        max={duration}
        min={0}
        step={0.01}
        value={Math.min(time, duration)}
        onChange={onSeek}
      />
    </div>
  );
}
