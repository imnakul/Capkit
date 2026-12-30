import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSnaphubSettings } from "../domain/settings";
import { prefersReducedMotion } from "../lib/motion";
import {
  closePileView,
  finishPile,
  listenForPileChanges,
  listenForPileViews,
  openPileView,
  pileFullImageUrl,
  pileImageUrl,
  removeFromPile,
  selectInPile,
  showPileView,
  type Pile,
  type PileAction,
  type PileItem,
  type PileView,
} from "../lib/pileTauri";
import { describeInvokeError } from "../lib/tauri";
import { Shrink } from "./icons";
import { PileCardControls } from "./PileCardControls";
import { countImages, pileActions, resultText, workingText } from "./pileActions";
import { rowLayout } from "./pileLayout";
import { Button } from "./ui/Button";
import { IconButton } from "./ui/IconButton";

const growTime = 360;
/** Matches `duration-settle`, so the window goes once its page has faded. */
const shrinkTime = 220;
/** Matches `--ease-pile`. */
const pileEase = "cubic-bezier(0.65, 0, 0.15, 1)";
const noteTime = 2_000;
/** How much of the screen the panel covers. */
const panelShare = 0.68;
/** The header, the actions and the space around the row, in CSS pixels. */
const panelRoom = 136;
/** One notch of a mouse wheel is 100; a touchpad sends many small steps. */
const wheelStep = 80;
const wheelPause = 90;

type Size = { width: number; height: number };
function panelSize(): Size {
  return { width: Math.round(window.innerWidth * panelShare), height: Math.round(window.innerHeight * panelShare) };
}

/** The panel as it looks when it is still the tray. */
function trayFrame(panel: Size, origin: PileView["origin"]): string {
  const x = origin.x + origin.width / 2 - window.innerWidth / 2;
  const y = origin.y + origin.height / 2 - window.innerHeight / 2;
  return `translate(${String(x)}px, ${String(y)}px) scale(${String(origin.width / panel.width)}, ${String(origin.height / panel.height)})`;
}

type RowImageProps = { item: PileItem; name: string; isNear: boolean; isCurrent: boolean };

/** The small preview at once, with the full image over it when that has loaded. */
function RowImage({ item, name, isNear, isCurrent }: RowImageProps): React.JSX.Element {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  const shared = `absolute inset-0 size-full rounded-inner object-scale-down ${item.clear ? "pile-clear" : "bg-background-base"}`;
  return (
    <>
      <img alt={isCurrent ? `Pile ${name}` : ""} className={`${shared} shadow-lg ring-1 ring-content/15`} draggable={false} src={pileImageUrl(item)} />
      {isNear && state !== "failed" ? (
        <img
          alt=""
          className={`${shared} transition-control ${state === "loaded" ? "opacity-100" : "opacity-0"}`}
          data-full={item.id}
          decoding="async"
          draggable={false}
          src={pileFullImageUrl(item)}
          onError={() => setState("failed")}
          onLoad={() => setState("loaded")}
        />
      ) : null}
      {isCurrent && state === "failed" ? (
        <p className="absolute inset-x-2 bottom-2 rounded-control bg-scrim px-2 py-1 text-center text-caption text-white" role="alert">Only a small preview can be shown</p>
      ) : null}
    </>
  );
}

/**
 * The pile, enlarged in the middle of the screen. The window is made ahead of time and
 * waits hidden with its previews loaded, so it opens at once.
 */
export function PileViewer(): React.JSX.Element {
  const { settings } = useSnaphubSettings();
  const [pile, setPile] = useState<Pile | null>(null);
  const [glass, setGlass] = useState(false);
  const [view, setView] = useState<PileView | null>(null);
  const [isShown, setIsShown] = useState(false);
  /** `index` finds the next image when the current one is removed. */
  const [current, setCurrent] = useState({ id: "", index: 0 });
  const [panel, setPanel] = useState(panelSize);
  const [working, setWorking] = useState<PileAction | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isLeaving = useRef(false);
  const surface = useRef<HTMLDivElement>(null);
  const panelElement = useRef<HTMLElement>(null);
  const wheel = useRef({ distance: 0, steppedAt: 0 });

  const accept = useCallback((next: Pile): void => {
    setPile((known) => (known !== null && known.revision > next.revision ? known : next));
  }, []);

  const begin = useCallback((next: PileView): void => {
    isLeaving.current = false;
    setNote(null);
    setError(null);
    setCurrent({ id: next.id, index: 0 });
    setPanel(panelSize());
    setView(next);
  }, []);

  const close = useCallback((): void => {
    if (view === null || isLeaving.current) return;
    isLeaving.current = true;
    setIsShown(false);
    const element = panelElement.current;
    if (element !== null && typeof element.animate === "function" && !prefersReducedMotion()) {
      element.animate([{ transform: "none" }, { transform: trayFrame(panel, view.origin) }], { duration: shrinkTime, easing: pileEase, fill: "forwards" });
    }
    window.setTimeout(() => {
      setView(null);
      void closePileView().catch((reason: unknown) => console.error("SH-PILE-VIEW-002", reason));
    }, shrinkTime);
  }, [panel, view]);

  useEffect(() => {
    document.documentElement.classList.add("on-screen-surface");
    return (): void => document.documentElement.classList.remove("on-screen-surface");
  }, []);

  useEffect(() => {
    let disposed = false;
    const isGone = (): boolean => disposed;
    const stops: (() => void)[] = [];
    void (async (): Promise<void> => {
      stops.push(await listenForPileChanges((next) => {
        if (!isGone()) accept(next);
      }));
      stops.push(await listenForPileViews((next) => {
        if (!isGone()) begin(next);
      }));
      if (isGone()) {
        for (const stop of stops) stop();
        return;
      }
      const opened = await openPileView();
      if (isGone()) return;
      setGlass(opened.glass);
      accept(opened.pile);
      if (opened.view !== null) begin(opened.view);
    })().catch((reason: unknown) => console.error("SH-PILE-VIEW-001", reason));
    return (): void => {
      disposed = true;
      for (const stop of stops) stop();
    };
  }, [accept, begin]);

  // The window takes the size of the tray's screen just before it is shown.
  useEffect(() => {
    const measure = (): void => setPanel(panelSize());
    window.addEventListener("resize", measure);
    return (): void => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    if (view === null) return;
    let disposed = false;
    void showPileView(view.turn)
      .then(() => {
        if (disposed || isLeaving.current) return;
        setIsShown(true);
        surface.current?.focus();
      })
      .catch((reason: unknown) => {
        console.error("SH-PILE-VIEW-003", reason);
        if (!disposed) setView(null);
      });
    return (): void => {
      disposed = true;
    };
  }, [view]);

  // Before the first paint, so the panel is never seen at full size first.
  useLayoutEffect(() => {
    const element = panelElement.current;
    if (!isShown || view === null || element === null || typeof element.animate !== "function") return;
    for (const animation of element.getAnimations()) animation.cancel();
    if (prefersReducedMotion()) return;
    element.animate([{ transform: trayFrame(panelSize(), view.origin) }, { transform: "none" }], { duration: growTime, easing: pileEase });
  }, [isShown, view]);

  const items = useMemo(() => pile?.items ?? [], [pile]);
  const found = items.findIndex((item) => item.id === current.id);
  const index = found >= 0 ? found : Math.min(current.index, items.length - 1);
  const item = items[index];
  const ticked = items.filter((candidate) => candidate.selected).length;
  const isGone = pile !== null && (!pile.open || pile.hidden || items.length === 0);

  const cards = useMemo(
    () => rowLayout(items, index, { width: panel.width, height: panel.height - panelRoom }, window.devicePixelRatio),
    [index, items, panel],
  );

  const show = useCallback((target: number): void => {
    const next = items[target];
    if (next !== undefined) setCurrent({ id: next.id, index: target });
  }, [items]);

  const attempt = useCallback(async (work: () => Promise<void>, fallback: string): Promise<void> => {
    setError(null);
    setNote(null);
    try {
      await work();
    } catch (reason: unknown) {
      setError(describeInvokeError(reason, fallback));
    }
  }, []);

  const tick = useCallback((ids: readonly string[], selected: boolean): void => {
    void attempt(async () => accept(await selectInPile(ids, selected)), "The image could not be selected");
  }, [accept, attempt]);

  function finish(action: PileAction): void {
    if (working !== null) return;
    setWorking(action);
    void attempt(async () => {
      const finished = await finishPile(action, settings.pile.keepOpen);
      accept(finished.pile);
      setNote(resultText(action, finished));
    }, "The pile could not be saved or copied").finally(() => setWorking(null));
  }

  function remove(id: string): void {
    const position = items.findIndex((candidate) => candidate.id === id);
    if (id === item?.id) setCurrent({ id, index: position });
    void attempt(async () => accept(await removeFromPile(id)), "The image could not be removed");
    // The button goes away with its image, and the keys belong to the view.
    surface.current?.focus();
  }

  useEffect(() => {
    if (isShown && isGone) close();
  }, [close, isGone, isShown]);

  useEffect(() => {
    if (note === null) return;
    const timer = window.setTimeout(() => setNote(null), noteTime);
    return (): void => window.clearTimeout(timer);
  }, [note]);

  useEffect(() => {
    if (!isShown) return;
    function handleKey(event: KeyboardEvent): void {
      if (event.key === "Escape") close();
      else if (event.key === "ArrowLeft") show(index - 1);
      else if (event.key === "ArrowRight") show(index + 1);
      // On a button, Space presses that button.
      else if (event.key === " " && item !== undefined && working === null && !(event.target instanceof HTMLButtonElement)) tick([item.id], !item.selected);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", handleKey);
    // Moving on to another window closes it: it covers the screen and stays on top.
    window.addEventListener("blur", close);
    return (): void => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("blur", close);
    };
  }, [close, index, isShown, item, show, tick, working]);

  function scroll(event: React.WheelEvent): void {
    const moved = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const state = wheel.current;
    state.distance = Math.sign(moved) === Math.sign(state.distance) ? state.distance + moved : moved;
    if (Math.abs(state.distance) < wheelStep || event.timeStamp - state.steppedAt < wheelPause) return;
    show(index + Math.sign(state.distance));
    wheel.current = { distance: 0, steppedAt: event.timeStamp };
  }

  const position = `${String(index + 1)} of ${String(items.length)}`;
  const status = working !== null ? workingText[working] : note;
  return (
    <div
      aria-label="Pile images"
      aria-modal="true"
      className={`fixed inset-0 grid select-none place-items-center outline-none transition-opacity duration-settle ${glass ? "bg-black/60" : "bg-black/85"} ${isShown ? "opacity-100" : "opacity-0"}`}
      ref={surface}
      role="dialog"
      tabIndex={-1}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      onWheel={scroll}
    >
      <section
        className="flex flex-col overflow-hidden rounded-dialog border border-content/15 bg-background-base text-content shadow-2xl"
        ref={panelElement}
        style={panel}
      >
        <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3">
          <div>
            <Button disabled={items.length === 0 || working !== null} variant="ghost" onClick={() => tick(items.map(({ id }) => id), ticked === 0)}>
              {ticked === 0 ? "Select all" : "Clear selection"}
            </Button>
          </div>
          <p aria-live="polite" className="text-label font-medium tabular-nums text-content/80">
            {ticked > 0 ? `${position} · ${String(ticked)} selected` : position}
          </p>
          <IconButton className="justify-self-end" label="Shrink pile" title="Back to the tray (Esc)" onClick={close}>
            <Shrink aria-hidden="true" size={16} />
          </IconButton>
        </header>

        <ul aria-label="Images in the pile" className="relative min-h-0 flex-1 overflow-hidden">
          {cards.map((card, place) => {
            const shown = items[place];
            if (shown === undefined) return null;
            const name = `image ${String(place + 1)} of ${String(items.length)}`;
            const isCurrent = place === index;
            return (
              <li
                aria-current={isCurrent}
                className="pile-card group absolute left-1/2 top-1/2"
                data-visible={card.visible}
                inert={!card.visible}
                key={card.id}
                style={{
                  // While hidden the row only takes its place.
                  transition: isShown ? undefined : "none",
                  width: card.width,
                  height: card.height,
                  transform: `translate(${String(card.x - card.width / 2)}px, ${String(-card.height / 2)}px) scale(${String(card.scale)})`,
                }}
              >
                <RowImage isCurrent={isCurrent} isNear={isShown && Math.abs(place - index) <= 1} item={shown} name={name} />
                {isCurrent ? null : (
                  <button aria-label={`Show ${name}`} className="focus-ring absolute inset-0 rounded-inner" type="button" onClick={() => show(place)} />
                )}
                <PileCardControls
                  disabled={working !== null}
                  id={card.id}
                  isTicked={shown.selected}
                  name={name}
                  scale={card.scale}
                  showTick={ticked > 0}
                  onRemove={() => remove(card.id)}
                  onTick={(selected) => tick([card.id], selected)}
                />
              </li>
            );
          })}
        </ul>

        <footer className="flex h-14 shrink-0 items-center justify-center gap-2 px-3">
          {error !== null ? (
            <>
              <p className="line-clamp-2 min-w-0 text-caption text-danger" role="alert">{error}</p>
              <Button onClick={() => setError(null)}>OK</Button>
            </>
          ) : status !== null ? (
            <span aria-hidden="true" className="text-label text-content/80">{status}</span>
          ) : (
            pileActions.map(({ id, label, icon: Icon }) => (
              <Button key={id} title={`${label} ${countImages(ticked > 0 ? ticked : items.length)}`} onClick={() => finish(id)}>
                <Icon aria-hidden="true" size={16} />
                {label}
              </Button>
            ))
          )}
        </footer>
        <p className="sr-only" role="status">{status}</p>
      </section>
    </div>
  );
}
