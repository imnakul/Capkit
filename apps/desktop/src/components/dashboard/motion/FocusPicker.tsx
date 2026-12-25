import { useEffect, useRef } from "react";
import type { FocusArea } from "../../../domain/motionProject";
import type { Size } from "../../../domain/showcase";
import { Slider } from "../../ui/Slider";

const smallest = 0.06;

/** Keeps an area inside the picture. */
export function limitFocus({ x, y, width, height }: FocusArea): FocusArea {
  const wide = Math.min(1, Math.max(smallest, width));
  const high = Math.min(1, Math.max(smallest, height));
  return { width: wide, height: high, x: Math.min(1 - wide, Math.max(0, x)), y: Math.min(1 - high, Math.max(0, y)) };
}

/** Grows or shrinks an area around its middle. */
export function resizeFocus(area: FocusArea, share: number): FocusArea {
  const scale = share / Math.max(area.width, area.height);
  const width = area.width * scale;
  const height = area.height * scale;
  return limitFocus({ width, height, x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) / 2 });
}

type FocusPickerProps = {
  area: FocusArea;
  /** The shape of the picture. */
  picture: Size;
  mediaId: string;
  /** Draws the flat picture of a media item. False while it is still loading. Keep it stable: a new one draws again. */
  paint: (id: string, canvas: HTMLCanvasElement) => boolean;
  /** Changes when there may be something new to draw. */
  revision: number;
  onChange: (area: FocusArea) => void;
};

type Point = { readonly x: number; readonly y: number };

/** The part of a picture the camera moves in on: draw it, drag it, or use the arrow keys and the slider. */
export function FocusPicker({ area, picture, mediaId, paint, revision, onChange }: FocusPickerProps): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<((point: Point) => void) | null>(null);
  useEffect(() => { if (canvas.current !== null) paint(mediaId, canvas.current); }, [mediaId, paint, revision]);

  function pointAt(event: React.PointerEvent): Point {
    const bounds = box.current?.getBoundingClientRect();
    if (bounds === undefined || bounds.width === 0 || bounds.height === 0) return { x: 0, y: 0 };
    return { x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height };
  }

  function begin(event: React.PointerEvent<HTMLElement>, apply: (from: Point) => (point: Point) => void): void {
    if (event.button > 0 || drag.current !== null) return;
    event.stopPropagation();
    if ("setPointerCapture" in event.currentTarget) event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = apply(pointAt(event));
  }

  const move = (from: Point) => (point: Point): void => onChange(limitFocus({ ...area, x: area.x + point.x - from.x, y: area.y + point.y - from.y }));
  const draw = (from: Point) => (point: Point): void => {
    const [left, right] = [Math.min(from.x, point.x), Math.max(from.x, point.x)];
    const [top, bottom] = [Math.min(from.y, point.y), Math.max(from.y, point.y)];
    // A click is not an area.
    if (right - left > 0.02 && bottom - top > 0.02) onChange(limitFocus({ x: left, y: top, width: right - left, height: bottom - top }));
  };
  const stretch = () => (point: Point): void => onChange(limitFocus({
    ...area, width: Math.min(1 - area.x, point.x - area.x), height: Math.min(1 - area.y, point.y - area.y),
  }));

  function moveWithKeys(event: React.KeyboardEvent): void {
    const step = event.shiftKey ? 0.1 : 0.02;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    onChange(limitFocus({ ...area, x: area.x + (by[0] ?? 0), y: area.y + (by[1] ?? 0) }));
  }

  const end = (): void => { drag.current = null; };
  const percent = (value: number): string => `${String(value * 100)}%`;
  const width = 480;
  return (
    <div className="space-y-2">
      <div className="grid max-h-56 place-items-center overflow-hidden rounded-control border border-content/10 bg-content/6">
        <div
          className="relative max-h-56 max-w-full touch-none cursor-crosshair overflow-hidden"
          ref={box}
          style={{ aspectRatio: `${String(picture.width)} / ${String(picture.height)}`, width: `min(100%, calc(14rem * ${String(picture.width / picture.height)}))` }}
          onLostPointerCapture={end}
          onPointerCancel={end}
          onPointerDown={(event) => begin(event, draw)}
          onPointerMove={(event) => drag.current?.(pointAt(event))}
          onPointerUp={end}
        >
          <canvas aria-hidden="true" className="block size-full" height={Math.max(1, Math.round(width * picture.height / picture.width))} ref={canvas} width={width} />
          <button
            aria-label={`Focus area, ${String(Math.round(area.x * 100))}% from the left and ${String(Math.round(area.y * 100))}% from the top`}
            className="focus-ring absolute cursor-move touch-none rounded-inner border-2 border-accent shadow-[0_0_0_100vmax_rgb(0_0_0/45%)]"
            style={{ left: percent(area.x), top: percent(area.y), width: percent(area.width), height: percent(area.height) }}
            title="Drag to move. Arrow keys work too."
            type="button"
            onKeyDown={moveWithKeys}
            onPointerDown={(event) => begin(event, move)}
          />
          <span
            aria-hidden="true"
            className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize touch-none rounded-full border-2 border-accent bg-background-base"
            style={{ left: percent(area.x + area.width), top: percent(area.y + area.height) }}
            onPointerDown={(event) => begin(event, stretch)}
          />
        </div>
      </div>
      <Slider
        label="Area size"
        max={100}
        min={smallest * 100}
        suffix="%"
        value={Math.round(Math.max(area.width, area.height) * 100)}
        onChange={(value) => onChange(resizeFocus(area, value / 100))}
      />
    </div>
  );
}
