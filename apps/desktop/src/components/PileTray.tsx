import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSnaphubSettings } from "../domain/settings";
import { prefersReducedMotion } from "../lib/motion";
import { canDrop, readDrop } from "../lib/pileDrop";
import {
  addCopiedDrawing,
  closePile,
  dismissPile,
  dragFromPile,
  dragTray,
  dropIntoPile,
  finishPile,
  hidePile,
  listenForPileChanges,
  listenForPileDrawings,
  listenForPileNotices,
  listenForTrayMoves,
  moveTray,
  openPile,
  pileImageUrl,
  removeFromPile,
  savedTrayPosition,
  saveTrayPosition,
  selectInPile,
  showPile,
  undoClosePile,
  viewPileImage,
  watchCopiedImages,
  type Pile,
  type PileAction,
} from "../lib/pileTauri";
import { drawSvg } from "../lib/svgPicture";
import { describeInvokeError } from "../lib/tauri";
import { Cancel, Enlarge, Grip, Tick } from "./icons";
import { PileCardControls } from "./PileCardControls";
import { countImages, pileActions, resultText, workingText } from "./pileActions";
import { pileLayout, stageSize } from "./pileLayout";
import { Button } from "./ui/Button";
import { IconButton } from "./ui/IconButton";

const undoTime = 5_000;
const successTime = 900;
const noteTime = 2_000;
/** A dropped image can arrive just after the drag has ended. */
const ownDropTime = 500;
/** The tray still appears if a preview never finishes loading. */
const previewTimeout = 1_500;

function emptyHint(includeCopiedImages: boolean, pileKey: string): string {
  const shot = pileKey === "" ? "choose Add to pile in a screenshot" : `press ${pileKey} in a screenshot`;
  return `${includeCopiedImages ? "Copy or drop an image" : "Drop an image here"}, or ${shot}`;
}

async function previewReady(pile: Pile): Promise<void> {
  const newest = pile.items.at(-1);
  if (newest === undefined) return;
  const image = new Image();
  image.src = pileImageUrl(newest);
  await Promise.race([
    image.decode().catch(() => undefined),
    new Promise((resolve) => window.setTimeout(resolve, previewTimeout)),
  ]);
}

/** The pile's window: a stack of shots on frosted glass, with the actions for all of them. */
export function PileTray(): React.JSX.Element {
  const { settings } = useSnaphubSettings();
  const [pile, setPile] = useState<Pile | null>(null);
  const [glass, setGlass] = useState(false);
  const [working, setWorking] = useState<PileAction | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPointed, setIsPointed] = useState(false);
  const [isTrayPointed, setIsTrayPointed] = useState(false);
  const [hasKeyboardFocus, setHasKeyboardFocus] = useState(false);
  /** Images the tray arrived with; only later ones fly in by themselves. */
  const [firstIds, setFirstIds] = useState<ReadonlySet<string>>(new Set());
  const [isDropTarget, setIsDropTarget] = useState(false);
  /** The tray's own image is being dragged, so dropping it back adds nothing. */
  const isDraggingOut = useRef(false);
  const latest = useRef<Pile | null>(null);
  const isPlacedByUser = useRef(false);
  const stage = useRef<HTMLDivElement>(null);
  const includeCopiedImages = settings.pile.includeCopiedImages;

  const accept = useCallback((next: Pile): void => {
    const current = latest.current;
    if (current !== null && current.revision > next.revision) return;
    latest.current = next;
    setPile(next);
    if (next.hidden) {
      // The tray's own slide is not a place the user chose.
      isPlacedByUser.current = false;
      setSuccess(null);
      setError(null);
    }
    // Copied or saved in the large view: show that it worked before leaving.
    if (!next.open && !next.canUndo && (current?.items.length ?? 0) > 0) setSuccess("Done");
  }, []);

  const attempt = useCallback(async (work: () => Promise<void>, fallback: string): Promise<void> => {
    setError(null);
    try {
      await work();
    } catch (reason: unknown) {
      setError(describeInvokeError(reason, fallback));
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.add("on-screen-surface");
    return (): void => document.documentElement.classList.remove("on-screen-surface");
  }, []);

  useEffect(() => {
    let disposed = false;
    const isGone = (): boolean => disposed;
    let stopListening: (() => void) | undefined;
    void (async (): Promise<void> => {
      // Listen first, so nothing added while the pile is being read is missed.
      const stop = await listenForPileChanges((next) => {
        if (!isGone()) accept(next);
      });
      if (isGone()) {
        stop();
        return;
      }
      stopListening = stop;
      const opened = await openPile();
      if (isGone()) return;
      setGlass(opened.glass);
      setFirstIds(new Set(opened.pile.items.map((item) => item.id)));
      accept(opened.pile);
      await previewReady(opened.pile);
      await showPile(savedTrayPosition(), prefersReducedMotion());
    })().catch((reason: unknown) => {
      console.error("SH-PILE-UI-001", reason);
      setError(describeInvokeError(reason, "The pile could not be shown"));
    });
    return (): void => {
      disposed = true;
      stopListening?.();
    };
  }, [accept]);

  useEffect(() => {
    let disposed = false;
    let stopListening: (() => void) | undefined;
    void listenForPileNotices(setError)
      .then((stop) => {
        if (disposed) stop();
        else stopListening = stop;
      })
      .catch(() => undefined);
    return (): void => {
      disposed = true;
      stopListening?.();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let stopListening: (() => void) | undefined;
    // One after the other, so several copied together join in order.
    let queue = Promise.resolve();
    void listenForPileDrawings(({ name, svg }) => {
      queue = queue.then(async () => {
        try {
          await addCopiedDrawing(name, await drawSvg(new Blob([svg]), name));
        } catch (reason: unknown) {
          setError(describeInvokeError(reason, "The copied image could not be added"));
        }
      });
    })
      .then((stop) => {
        if (disposed) stop();
        else stopListening = stop;
      })
      .catch(() => undefined);
    return (): void => {
      disposed = true;
      stopListening?.();
    };
  }, []);

  useEffect(() => {
    void watchCopiedImages(includeCopiedImages).catch((reason: unknown) => {
      setError(describeInvokeError(reason, "Copied images can't be added right now"));
    });
  }, [includeCopiedImages]);

  // Only a place the user chose is remembered, not the tray's own slide.
  useEffect(() => {
    let disposed = false;
    let stopListening: (() => void) | undefined;
    let timer: number | undefined;
    void listenForTrayMoves((position) => {
      if (!isPlacedByUser.current) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (isPlacedByUser.current) saveTrayPosition(position);
      }, 250);
    })
      .then((stop) => {
        if (disposed) stop();
        else stopListening = stop;
      })
      .catch(() => undefined);
    return (): void => {
      disposed = true;
      window.clearTimeout(timer);
      stopListening?.();
    };
  }, []);

  const count = pile?.items.length ?? 0;
  const ticked = pile?.items.filter((item) => item.selected).length ?? 0;
  const newest = pile?.items.at(-1);
  const canUndo = pile?.canUndo ?? false;
  const isClosed = pile !== null && !pile.open;

  // A closed tray leaves by itself: after the tick, or when the time to undo is over.
  useEffect(() => {
    // The pile closes a moment before its action reports back; the tick comes first.
    if (!isClosed || working !== null || (success === null && canUndo && (isTrayPointed || hasKeyboardFocus))) return;
    const wait = success !== null ? successTime : canUndo ? undoTime : 0;
    const timer = window.setTimeout(() => {
      isPlacedByUser.current = false;
      void attempt(() => dismissPile(prefersReducedMotion()), "The pile could not be closed");
    }, wait);
    return (): void => window.clearTimeout(timer);
  }, [attempt, canUndo, hasKeyboardFocus, isClosed, isTrayPointed, success, working]);

  // With images left, the result is only a short note.
  useEffect(() => {
    if (success === null || isClosed) return;
    const timer = window.setTimeout(() => setSuccess(null), noteTime);
    return (): void => window.clearTimeout(timer);
  }, [isClosed, success]);

  const isSpread = isPointed || hasKeyboardFocus;
  useEffect(() => {
    if (!isSpread && stage.current !== null) stage.current.scrollTop = 0;
  }, [isSpread]);

  const layout = useMemo(() => pileLayout(pile?.items ?? [], isSpread), [isSpread, pile]);
  const items = useMemo(() => new Map((pile?.items ?? []).map((item) => [item.id, item])), [pile]);

  function finish(action: PileAction): void {
    if (working !== null) return;
    setWorking(action);
    setSuccess(null);
    void attempt(async () => {
      const finished = await finishPile(action, settings.pile.keepOpen);
      accept(finished.pile);
      setSuccess(resultText(action, finished));
    }, "The pile could not be saved or copied").finally(() => setWorking(null));
  }

  function close(): void {
    setSuccess(null);
    void attempt(async () => accept(await closePile()), "The pile could not be closed");
  }

  function hide(): void {
    void attempt(hidePile, "The pile could not be hidden");
  }

  function view(id: string): void {
    void attempt(() => viewPileImage(id), "The image could not be opened");
  }

  function tick(id: string, selected: boolean): void {
    setSuccess(null);
    void attempt(async () => accept(await selectInPile([id], selected)), "The image could not be selected");
  }

  function dragOut(id: string): void {
    isDraggingOut.current = true;
    void attempt(() => dragFromPile(id), "The image could not be dragged").finally(() => {
      window.setTimeout(() => {
        isDraggingOut.current = false;
      }, ownDropTime);
    });
  }

  function hover(event: React.DragEvent): void {
    // Also when refused: otherwise the page would open whatever is dropped on it.
    event.preventDefault();
    const isWelcome = !isDraggingOut.current && canDrop(event.dataTransfer.types);
    event.dataTransfer.dropEffect = isWelcome ? "copy" : "none";
    setIsDropTarget(isWelcome);
  }

  function drop(event: React.DragEvent): void {
    event.preventDefault();
    setIsDropTarget(false);
    if (isDraggingOut.current) return;
    const { images, isLinkOnly } = readDrop(event.dataTransfer);
    setSuccess(null);
    void attempt(async () => {
      if (isLinkOnly) throw new Error("That site shares only a link. Copy the image instead");
      // One unreadable file doesn't keep the others out.
      let problem: { reason: unknown } | null = null;
      for (const image of images) {
        try {
          await dropIntoPile(image.name, await image.read());
        } catch (reason: unknown) {
          problem ??= { reason };
        }
      }
      if (problem !== null) throw problem.reason;
    }, "The image could not be added");
  }

  function remove(id: string, index: number): void {
    setSuccess(null);
    const next = layout.cards[index + 1] ?? layout.cards[index - 1];
    // The button goes away with its image, so the keyboard moves on to the next one.
    if (hasKeyboardFocus && next !== undefined) {
      stage.current?.querySelector<HTMLElement>(`[data-remove="${CSS.escape(next.id)}"]`)?.focus();
    }
    void attempt(async () => accept(await removeFromPile(id)), "The image could not be removed");
  }

  function moveWithKeys(event: React.KeyboardEvent): void {
    const step = event.shiftKey ? 50 : 10;
    const moves: Partial<Record<string, readonly [number, number]>> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    isPlacedByUser.current = true;
    void attempt(() => moveTray(move[0], move[1]), "The pile could not be moved");
  }

  const status = working !== null ? workingText[working] : success ?? (canUndo ? (isClosed ? "Pile closed" : "Image removed") : "");

  return (
    <main
      aria-label="Pile"
      className={`fixed inset-0 flex select-none flex-col text-content ${glass ? "tray-glass" : "border border-content/15 bg-background-base"}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHasKeyboardFocus(false);
      }}
      onFocus={(event) => setHasKeyboardFocus(event.target.matches(":focus-visible"))}
      onKeyDown={(event) => {
        if (event.key === "Escape" && pile?.open === true && working === null) hide();
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setIsDropTarget(false);
      }}
      onDragOver={hover}
      onDrop={drop}
      onPointerEnter={() => setIsTrayPointed(true)}
      onPointerLeave={() => setIsTrayPointed(false)}
    >
      <header className="grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-1.5">
        <IconButton
          className="cursor-grab active:cursor-grabbing"
          label="Move pile"
          title="Drag to move"
          onKeyDown={moveWithKeys}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            isPlacedByUser.current = true;
            void attempt(dragTray, "The pile could not be moved");
          }}
        >
          <Grip aria-hidden="true" size={16} />
        </IconButton>
        <span className="text-label font-medium tabular-nums text-content/80">{ticked > 0 ? `${String(ticked)} selected` : count > 0 ? countImages(count) : pile?.open === true ? "Pile" : ""}</span>
        <div className="flex justify-end">
          {newest === undefined ? null : (
            <IconButton label="Enlarge pile" onClick={() => view(newest.id)}>
              <Enlarge aria-hidden="true" size={16} />
            </IconButton>
          )}
          <IconButton disabled={pile?.open !== true || working !== null} label="Close pile" title="Close and empty the pile" onClick={close}>
            <Cancel aria-hidden="true" size={16} />
          </IconButton>
        </div>
      </header>

      <div
        className={`relative shrink-0 overflow-x-hidden ${isSpread ? "overflow-y-auto" : "overflow-y-hidden"}`}
        ref={stage}
        style={{ height: stageSize.height }}
        onPointerEnter={() => setIsPointed(true)}
        onPointerLeave={() => setIsPointed(false)}
      >
        {count > 0 ? (
          <ul aria-label="Images in the pile" className="relative" style={{ height: layout.height }}>
            {layout.cards.map((card, index) => {
              const item = items.get(card.id);
              if (item === undefined) return null;
              const name = `image ${String(count - index)} of ${String(count)}`;
              return (
                <li
                  className="pile-card absolute left-0 top-0"
                  data-visible={card.visible}
                  key={card.id}
                  style={{
                    width: card.width,
                    height: card.height,
                    zIndex: card.layer,
                    transform: `translate(${String(card.x - card.width / 2)}px, ${String(card.y - card.height / 2)}px) rotate(${String(card.rotate)}deg) scale(${String(card.scale)})`,
                  }}
                >
                  <div className={`group relative size-full ${firstIds.has(card.id) ? "" : "pile-card-enter"}`}>
                    <button
                      aria-label={`Open ${name}`}
                      className="focus-ring block size-full cursor-zoom-in rounded-inner"
                      title="Click to open, drag into another app"
                      type="button"
                      onClick={() => view(card.id)}
                    >
                      <img
                        alt=""
                        className={`size-full rounded-inner object-contain shadow-lg ring-1 ring-content/15 ${item.clear ? "pile-clear" : "bg-background-base"}`}
                        draggable
                        src={pileImageUrl(item)}
                        onDragStart={(event) => {
                          event.preventDefault();
                          dragOut(card.id);
                        }}
                      />
                    </button>
                    <PileCardControls
                      disabled={working !== null}
                      id={card.id}
                      isTicked={item.selected}
                      name={name}
                      scale={card.scale}
                      showTick={ticked > 0}
                      onRemove={() => remove(card.id, index)}
                      onTick={(selected) => tick(card.id, selected)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : pile !== null ? (
          <div className="grid size-full place-content-center justify-items-center gap-3 px-6 text-center text-body">
            {isClosed && success !== null ? (
              <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-ink"><Tick aria-hidden="true" size={20} /></span>
            ) : null}
            {isClosed ? <span aria-hidden="true">{status}</span> : <p className="text-content/80">{emptyHint(includeCopiedImages, settings.shortcuts.captureModePile)}</p>}
            {canUndo && (success === null || !isClosed) ? (
              <Button onClick={() => void attempt(async () => accept(await undoClosePile()), "The pile could not be restored")}>Undo</Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <footer className="flex min-h-0 flex-1 items-center justify-center gap-2 px-3">
        {count > 0 && error === null && success === null && working === null ? (
          pileActions.map(({ id, label, icon: Icon }) => (
            <IconButton className="w-12" key={id} label={label} size="medium" title={`${label} ${countImages(ticked > 0 ? ticked : count)}`} variant="outlined" onClick={() => finish(id)}>
              <Icon aria-hidden="true" size={16} />
            </IconButton>
          ))
        ) : error !== null ? (
          <>
            <p className="line-clamp-3 min-w-0 flex-1 text-caption text-danger" role="alert" title={error}>{error}</p>
            <Button onClick={() => setError(null)}>OK</Button>
          </>
        ) : count > 0 ? (
          <span aria-hidden="true" className="text-label text-content/80">{status}</span>
        ) : null}
      </footer>
      {isDropTarget ? (
        <div className="pointer-events-none absolute inset-1.5 z-50 grid place-items-center rounded-panel border-2 border-dashed border-accent bg-background-base/85 text-body font-medium">
          Drop to add
        </div>
      ) : null}
      <p className="sr-only" role="status">{status}</p>
    </main>
  );
}
