import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cornerOverhang, type MockupSettings } from "../../../domain/mockupSettings";
import { isUsableQuad, turnQuad, warpOnto, warpPoint, type Quad, type QuadPoint } from "../../../domain/quad";
import { findMockupScreen } from "../../../lib/mockupLibrary";
import { Cancel, Refresh, RotateClockwise, Scan } from "../../icons";
import { LAYER } from "../../layers";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";

type Placement = Pick<MockupSettings, "corners" | "layer" | "radius">;

type MockupCornerDialogProps = {
  mockup: MockupSettings;
  url: string;
  onCancel: () => void;
  onDone: (placement: Placement) => void;
};

const cornerNames = ["Top left", "Top right", "Bottom right", "Bottom left"] as const;
const cornerIndexes = [0, 1, 2, 3] as const;
type CornerIndex = (typeof cornerIndexes)[number];

const steps: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const gridLines = [0, 0.25, 0.5, 0.75, 1];

function limited(value: number): number {
  return Math.min(1 + cornerOverhang, Math.max(-cornerOverhang, value));
}

function percent(value: number): string {
  return `${String(Math.round(value * 100))}%`;
}

function withCorner(corners: Quad, index: CornerIndex, at: QuadPoint): MockupSettings["corners"] {
  const point = { x: limited(at.x), y: limited(at.y) };
  const [a, b, c, d] = corners;
  return [index === 0 ? point : a, index === 1 ? point : b, index === 2 ? point : c, index === 3 ? point : d];
}

/** Marks the four corners of a mockup's screen, by dragging or with the arrow keys. */
export function MockupCornerDialog({ mockup, url, onCancel, onDone }: MockupCornerDialogProps): React.JSX.Element {
  const [placement, setPlacement] = useState<Placement>({ corners: mockup.corners, layer: mockup.layer, radius: mockup.radius });
  const [message, setMessage] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const titleId = useId();
  const hintId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLDivElement>(null);
  const firstHandle = useRef<HTMLButtonElement>(null);
  /** The handle being dragged, and how far the pointer is from its middle. */
  const drag = useRef<{ index: CornerIndex; dx: number; dy: number } | null>(null);
  const { corners } = placement;
  const warp = warpOnto(corners);

  useEffect(() => {
    const before = document.activeElement;
    firstHandle.current?.focus();
    return (): void => { if (before instanceof HTMLElement) before.focus(); };
  }, []);

  function moveCorner(index: CornerIndex, at: QuadPoint): void {
    setPlacement((current) => {
      const next = withCorner(current.corners, index, at);
      // Crossed or folded corners cannot hold a picture, so the handle stops there.
      return isUsableQuad(next) ? { ...current, corners: next } : current;
    });
    setMessage(null);
  }

  function pointerShare(event: React.PointerEvent): QuadPoint | null {
    const rect = imageRef.current?.getBoundingClientRect();
    if (rect === undefined || rect.width <= 0 || rect.height <= 0) return null;
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  }

  function beginDrag(event: React.PointerEvent<HTMLButtonElement>, index: CornerIndex): void {
    const at = pointerShare(event);
    if (event.button !== 0 || at === null) return;
    drag.current = { index, dx: corners[index].x - at.x, dy: corners[index].y - at.y };
    if ("setPointerCapture" in event.currentTarget) event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: React.PointerEvent<HTMLButtonElement>): void {
    const at = pointerShare(event);
    if (drag.current === null || at === null) return;
    moveCorner(drag.current.index, { x: at.x + drag.current.dx, y: at.y + drag.current.dy });
  }

  function endDrag(): void {
    drag.current = null;
  }

  function stepCorner(event: React.KeyboardEvent<HTMLButtonElement>, index: CornerIndex): void {
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const size = event.shiftKey ? 0.02 : 0.002;
    // The same distance on screen in both directions.
    moveCorner(index, { x: corners[index].x + step[0] * size, y: corners[index].y + step[1] * size * (mockup.width / mockup.height) });
  }

  async function search(): Promise<void> {
    setSearching(true);
    setMessage(null);
    try {
      const found = await findMockupScreen(url);
      if (found === null) {
        setMessage("No see-through screen in this image. Drag the corners instead.");
        return;
      }
      const [a, b, c, d] = found.corners;
      setPlacement({ corners: [a, b, c, d], layer: "under", radius: found.radius });
      setMessage("Screen found.");
    } catch {
      setMessage("This image couldn’t be read.");
    } finally {
      setSearching(false);
    }
  }

  function turn(): void {
    setPlacement((current) => {
      const [a, b, c, d] = turnQuad(current.corners);
      return { ...current, corners: [a, b, c, d] };
    });
    setMessage("Picture turned a quarter to the right.");
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    // The page behind has its own shortcuts for undo and playback.
    event.stopPropagation();
    if (event.key === "Escape") {
      onCancel();
      return;
    }
    if (event.key !== "Tab" || dialogRef.current === null) return;
    const focusable = dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled])");
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (first === undefined || last === undefined) return;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const line = (from: readonly [number, number], to: readonly [number, number], key: string): React.JSX.Element => {
    const start = warpPoint(warp, from[0], from[1]);
    const end = warpPoint(warp, to[0], to[1]);
    return (
      <line key={key} vectorEffect="non-scaling-stroke" x1={start.x * mockup.width} x2={end.x * mockup.width} y1={start.y * mockup.height} y2={end.y * mockup.height} />
    );
  };

  // The panels blur what is behind them, which would trap a fixed element inside.
  return createPortal(
    <div
      className="fixed inset-0 grid place-items-center bg-scrim p-6 transition-opacity duration-quick ease-arrive starting:opacity-0"
      style={{ zIndex: LAYER.dialog }}
      onKeyDown={onKeyDown}
      onMouseDown={(event) => {
        // A click beside the dialog would move the keyboard to the page behind it.
        if (event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <div
        aria-describedby={hintId}
        aria-labelledby={titleId}
        aria-modal="true"
        className="surface-floating transition-movement flex max-h-full max-w-full flex-col overflow-hidden rounded-dialog outline-none starting:scale-95 starting:opacity-0"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="flex items-start justify-between gap-4 border-b border-content/10 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-title font-semibold text-content" id={titleId}>Place the screen corners</h2>
            <p className="mt-1 text-label text-content/60" id={hintId}>
              Drag each number to a corner of the screen. 1 is the picture’s top left. Arrow keys move a corner, Shift moves it farther.
            </p>
          </div>
          <IconButton label="Close without saving" size="medium" onClick={onCancel}>
            <Cancel aria-hidden="true" size={14} />
          </IconButton>
        </header>

        <div className="grid min-h-0 flex-1 place-items-center overflow-hidden bg-content/6 p-12">
          <div
            className="relative"
            ref={imageRef}
            style={{ aspectRatio: `${String(mockup.width)} / ${String(mockup.height)}`, width: `min(56rem, 100vw - 12rem, (100vh - 20rem) * ${String(mockup.width / mockup.height)})` }}
          >
            <img alt={`Mockup ${mockup.name}`} className="block size-full" draggable={false} src={url} />
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible" preserveAspectRatio="none" viewBox={`0 0 ${String(mockup.width)} ${String(mockup.height)}`}>
              <polygon
                className="fill-accent/25"
                points={corners.map((point) => `${String(point.x * mockup.width)},${String(point.y * mockup.height)}`).join(" ")}
              />
              <g className="stroke-accent" strokeWidth={1.5}>
                {gridLines.map((at) => line([at, 0], [at, 1], `down-${String(at)}`))}
                {gridLines.map((at) => line([0, at], [1, at], `across-${String(at)}`))}
              </g>
            </svg>
            {cornerIndexes.map((index) => (
              <button
                aria-label={`${cornerNames[index]} corner, ${percent(corners[index].x)} across, ${percent(corners[index].y)} down`}
                className="focus-ring absolute grid size-7 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full border-2 border-accent-ink/60 bg-accent text-label font-semibold text-accent-ink active:cursor-grabbing"
                key={index}
                ref={index === 0 ? firstHandle : undefined}
                style={{ left: `${String(corners[index].x * 100)}%`, top: `${String(corners[index].y * 100)}%` }}
                type="button"
                onKeyDown={(event) => stepCorner(event, index)}
                onPointerCancel={endDrag}
                onPointerDown={(event) => beginDrag(event, index)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
              >
                {index + 1}
              </button>
            ))}
          </div>
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-content/10 px-5 py-3">
          <Button disabled={searching} onClick={() => void search()}>
            <Scan aria-hidden="true" size={13} />
            {searching ? "Looking…" : "Find the screen"}
          </Button>
          <Button onClick={turn}>
            <RotateClockwise aria-hidden="true" size={13} />
            Turn the picture
          </Button>
          <Button onClick={() => { setPlacement({ corners: mockup.corners, layer: mockup.layer, radius: mockup.radius }); setMessage(null); }}>
            <Refresh aria-hidden="true" size={13} />
            Reset
          </Button>
          <p aria-live="polite" className="min-w-0 flex-1 text-label text-content/60">{message}</p>
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button variant="primary" onClick={() => onDone(placement)}>Done</Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
