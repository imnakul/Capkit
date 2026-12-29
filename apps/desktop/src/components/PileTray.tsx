import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSnaphubSettings } from "../domain/settings";
import { prefersReducedMotion } from "../lib/motion";
import {
  closePile,
  dismissPile,
  dragFromPile,
  dragTray,
  finishPile,
  listenForPileChanges,
  listenForTrayMoves,
  moveTray,
  openPile,
  pileImageUrl,
  removeFromPile,
  savedTrayPosition,
  saveTrayPosition,
  showPile,
  undoClosePile,
  viewPileImage,
  watchCopiedImages,
  type Pile,
  type PileAction,
} from "../lib/pileTauri";
import { describeInvokeError } from "../lib/tauri";
import { completionActionCatalog } from "./captureActions";
import { Cancel, Grip, Tick } from "./icons";
import { pileLayout, stageSize } from "./pileLayout";
import { Button } from "./ui/Button";
import { IconButton } from "./ui/IconButton";

const undoTime = 5_000;
const successTime = 900;
const noteTime = 2_500;
/** The tray still appears if a preview never finishes loading. */
const previewTimeout = 1_500;

const actionText: Record<PileAction, { working: string; done: string }> = {
  copy: { working: "Copying…", done: "Copied" },
  save: { working: "Saving…", done: "Saved" },
  "copy-and-save": { working: "Copying and saving…", done: "Copied and saved" },
};
const pileActions = (["copy", "save", "copy-and-save"] as const).flatMap((id) => {
  const definition = completionActionCatalog.find((candidate) => candidate.id === id);
  return definition === undefined ? [] : [{ id, label: definition.label, icon: definition.icon }];
});

function countImages(count: number): string {
  return count === 1 ? "1 image" : `${String(count)} images`;
}

function emptyHint(includeCopiedImages: boolean, pileKey: string): string {
  const shot = pileKey === "" ? "choose Add to pile in a screenshot" : `press ${pileKey} in a screenshot`;
  return includeCopiedImages ? `Copy an image, or ${shot}` : `${shot.charAt(0).toUpperCase()}${shot.slice(1)}`;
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
  const isPlacedByUser = useRef(false);
  const stage = useRef<HTMLDivElement>(null);
  const includeCopiedImages = settings.pile.includeCopiedImages;

  const accept = useCallback((next: Pile): void => {
    setPile((current) => (current !== null && current.revision > next.revision ? current : next));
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

  // With images left (they joined while the others were saved), the result is only a short note.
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
      const finished = await finishPile(action);
      setSuccess(`${actionText[action].done} ${countImages(finished.count)}`);
      accept(finished.pile);
    }, "The pile could not be saved or copied").finally(() => setWorking(null));
  }

  function close(): void {
    setSuccess(null);
    void attempt(async () => accept(await closePile()), "The pile could not be closed");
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

  const status = working !== null ? actionText[working].working : success ?? (canUndo ? (isClosed ? "Pile closed" : "Image removed") : "");

  return (
    <main
      aria-label="Pile"
      className={`fixed inset-0 flex select-none flex-col text-content ${glass ? "tray-glass" : "border border-content/15 bg-background-base"}`}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHasKeyboardFocus(false);
      }}
      onFocus={(event) => setHasKeyboardFocus(event.target.matches(":focus-visible"))}
      onKeyDown={(event) => {
        if (event.key === "Escape" && pile?.open === true && working === null) close();
      }}
      onPointerEnter={() => setIsTrayPointed(true)}
      onPointerLeave={() => setIsTrayPointed(false)}
    >
      <header className="flex h-10 shrink-0 items-center justify-between px-1.5">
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
        <span className="text-label font-medium tabular-nums text-content/80">{count > 0 ? countImages(count) : pile?.open === true ? "Pile" : ""}</span>
        <IconButton disabled={pile?.open !== true || working !== null} label="Close pile" onClick={close}>
          <Cancel aria-hidden="true" size={16} />
        </IconButton>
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
                      onClick={() => void attempt(() => viewPileImage(card.id), "The image could not be opened")}
                    >
                      <img
                        alt=""
                        className="size-full rounded-inner bg-background-base object-contain shadow-lg ring-1 ring-content/15"
                        draggable
                        src={pileImageUrl(item)}
                        onDragStart={(event) => {
                          event.preventDefault();
                          void attempt(() => dragFromPile(card.id), "The image could not be dragged");
                        }}
                      />
                    </button>
                    <button
                      aria-label={`Remove ${name}`}
                      className="focus-ring transition-control absolute right-1 top-1 grid size-6 origin-top-right place-items-center rounded-full bg-scrim text-white opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                      data-remove={card.id}
                      disabled={working !== null}
                      style={{ scale: 1 / card.scale }}
                      title="Remove"
                      type="button"
                      onClick={() => remove(card.id, index)}
                    >
                      <Cancel aria-hidden="true" size={12} />
                    </button>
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
            <IconButton className="w-12" key={id} label={label} size="medium" variant="outlined" onClick={() => finish(id)}>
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
      <p className="sr-only" role="status">{status}</p>
    </main>
  );
}
