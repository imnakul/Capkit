import { useCallback, useEffect, useRef, useState } from "react";
import {
  closePileView,
  listenForPileChanges,
  openPileView,
  pileFullImageUrl,
  showPileView,
  type Pile,
} from "../lib/pileTauri";
import { Cancel, ChevronDown } from "./icons";

/** Matches `duration-quick`, so the window goes once its page has faded. */
const leaveTime = 160;
/** The view still appears if a large image is slow to load. */
const imageTimeout = 1_500;
/** Room above and below the image for the buttons, in CSS pixels. */
const verticalRoom = 128;

const roundButton =
  "focus-ring transition-control grid size-10 place-items-center rounded-full bg-black/50 text-white hover:bg-black/75 disabled:pointer-events-none disabled:opacity-35";

type PileViewerProps = { imageId: string };

/** One image of the pile, large over the blurred screen. Clicking beside it, or Escape, closes it. */
export function PileViewer({ imageId }: PileViewerProps): React.JSX.Element {
  const [pile, setPile] = useState<Pile | null>(null);
  const [glass, setGlass] = useState(false);
  const [currentId, setCurrentId] = useState(imageId);
  const [isShown, setIsShown] = useState(false);
  const [failedId, setFailedId] = useState<string | null>(null);
  const isLeaving = useRef(false);
  const surface = useRef<HTMLDivElement>(null);

  const close = useCallback((): void => {
    if (isLeaving.current) return;
    isLeaving.current = true;
    setIsShown(false);
    window.setTimeout(() => {
      void closePileView().catch((reason: unknown) => console.error("SH-PILE-VIEW-002", reason));
    }, leaveTime);
  }, []);

  useEffect(() => {
    document.documentElement.classList.add("on-screen-surface");
    return (): void => document.documentElement.classList.remove("on-screen-surface");
  }, []);

  useEffect(() => {
    let disposed = false;
    const isGone = (): boolean => disposed || isLeaving.current;
    let stopListening: (() => void) | undefined;
    const accept = (next: Pile): void =>
      setPile((current) => (current !== null && current.revision > next.revision ? current : next));
    void (async (): Promise<void> => {
      const stop = await listenForPileChanges((next) => {
        if (!isGone()) accept(next);
      });
      if (isGone()) {
        stop();
        return;
      }
      stopListening = stop;
      const opened = await openPileView();
      if (isGone()) return;
      setGlass(opened.glass);
      accept(opened.pile);
      const item = opened.pile.items.find((candidate) => candidate.id === imageId);
      if (item !== undefined) {
        const image = new Image();
        image.src = pileFullImageUrl(item);
        await Promise.race([
          image.decode().catch(() => undefined),
          new Promise((resolve) => window.setTimeout(resolve, imageTimeout)),
        ]);
      }
      if (isGone()) return;
      await showPileView();
      if (isGone()) return;
      setIsShown(true);
      surface.current?.focus();
    })().catch((reason: unknown) => {
      console.error("SH-PILE-VIEW-001", reason);
      if (!isGone()) close();
    });
    return (): void => {
      disposed = true;
      stopListening?.();
    };
  }, [close, imageId]);

  const items = pile?.items ?? [];
  const index = items.findIndex((item) => item.id === currentId);
  const item = items[index];
  const previous = items[index - 1];
  const next = items[index + 1];

  // Its image left the pile, or the pile was closed.
  useEffect(() => {
    if (pile !== null && item === undefined) close();
  }, [close, item, pile]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent): void {
      const target = event.key === "ArrowLeft" ? previous : event.key === "ArrowRight" ? next : undefined;
      if (event.key === "Escape") close();
      else if (target !== undefined) setCurrentId(target.id);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", handleKey);
    return (): void => window.removeEventListener("keydown", handleKey);
  }, [close, next, previous]);

  // Moving on to another window closes it: it covers the screen and stays on top.
  useEffect(() => {
    if (!isShown) return;
    window.addEventListener("blur", close);
    return (): void => window.removeEventListener("blur", close);
  }, [close, isShown]);

  const position = `${String(index + 1)} of ${String(items.length)}`;
  return (
    <div
      aria-label="Pile image"
      aria-modal="true"
      className={`fixed inset-0 grid select-none place-items-center px-20 outline-none transition-opacity duration-quick ${glass ? "bg-black/60" : "bg-black/85"} ${isShown ? "opacity-100" : "opacity-0"}`}
      ref={surface}
      role="dialog"
      tabIndex={-1}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      {item === undefined ? null : failedId === item.id ? (
        <p className="text-body text-white" role="alert">This image can't be shown</p>
      ) : (
        <img
          alt={`Pile image ${position}`}
          className={`transition-movement rounded-inner object-contain shadow-2xl motion-reduce:transform-none ${isShown ? "scale-100" : "scale-95"}`}
          draggable={false}
          key={item.id}
          src={pileFullImageUrl(item)}
          style={{
            aspectRatio: `${String(item.width)} / ${String(item.height)}`,
            // Never larger than the image's own pixels, so a small shot stays sharp.
            width: `min(100%, ${String(item.width / window.devicePixelRatio)}px, calc((100vh - ${String(verticalRoom)}px) * ${String(item.width / item.height)}))`,
          }}
          onError={() => setFailedId(item.id)}
        />
      )}
      <button aria-label="Close" className={`${roundButton} absolute right-5 top-5`} title="Close (Esc)" type="button" onClick={close}>
        <Cancel aria-hidden="true" size={18} />
      </button>
      {items.length > 1 && item !== undefined ? (
        <>
          <button
            aria-label="Previous image"
            className={`${roundButton} absolute left-5 top-1/2 -translate-y-1/2`}
            disabled={previous === undefined}
            title="Previous (Left arrow)"
            type="button"
            onClick={() => {
              if (previous !== undefined) setCurrentId(previous.id);
            }}
          >
            <ChevronDown aria-hidden="true" className="rotate-90" size={20} />
          </button>
          <button
            aria-label="Next image"
            className={`${roundButton} absolute right-5 top-1/2 -translate-y-1/2`}
            disabled={next === undefined}
            title="Next (Right arrow)"
            type="button"
            onClick={() => {
              if (next !== undefined) setCurrentId(next.id);
            }}
          >
            <ChevronDown aria-hidden="true" className="-rotate-90" size={20} />
          </button>
          <p aria-live="polite" className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 text-label tabular-nums text-white">
            {position}
          </p>
        </>
      ) : null}
    </div>
  );
}
