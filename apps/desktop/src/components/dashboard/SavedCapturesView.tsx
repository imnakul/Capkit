import { confirm } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SavedCapture } from "../../domain/capture";
import { useSnaphubSettings } from "../../domain/settings";
import {
  copySavedCapture,
  describeInvokeError,
  deleteSavedCapture,
  getSaveDirectory,
  listSavedCaptures,
  listenForSavedCapture,
  openSaveDirectory,
  openSavedCapture,
  startSavedCaptureDrag,
} from "../../lib/tauri";
import {
  Copy,
  Delete as Trash2,
  FolderOpen,
  HardDrive,
  Image as Images,
  Motion,
  Refresh as RefreshCw,
  Star,
  View as Eye,
} from "../icons";
import { captureDisplayName } from "../../lib/captureName";
import { useFavoriteCaptures } from "../../lib/favoriteCaptures";
import { Button } from "../ui/Button";
import { cardClass, cardGridClass, CardGridSkeleton } from "../ui/CardGrid";
import { CopyButton } from "../ui/CopyButton";
import { EmptyState } from "../ui/EmptyState";
import { FavoriteButton } from "../ui/FavoriteButton";
import { IconButton } from "../ui/IconButton";
import { Keycap } from "../ui/Keycap";
import { Menu, MenuDivider, MenuItem, type MenuPoint } from "../ui/Menu";
import { Notice } from "../ui/Notice";
import { PageHeader } from "../ui/PageHeader";
import { Segmented } from "../ui/Segmented";

type LibraryFilter = "all" | "favorites";
const filterOptions = [
  { value: "all", label: "All" },
  { value: "favorites", label: "Favourites" },
] as const satisfies readonly { value: LibraryFilter; label: string }[];

type LibraryState =
  | { status: "loading"; captures: readonly SavedCapture[] }
  | { status: "ready"; captures: readonly SavedCapture[] }
  | { status: "error"; captures: readonly SavedCapture[]; message: string };

type CaptureMenu = MenuPoint & { capture: SavedCapture };

type SavedCapturesViewProps = {
  onShowcase: (capture?: SavedCapture) => void;
  onAnimate: (capture: SavedCapture) => void;
};

export function SavedCapturesView({ onShowcase, onAnimate }: SavedCapturesViewProps): React.JSX.Element {
  const [directory, setDirectory] = useState("Loading save location…");
  const [library, setLibrary] = useState<LibraryState>({ status: "loading", captures: [] });
  const [menu, setMenu] = useState<CaptureMenu | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const { favorites, toggleFavorite } = useFavoriteCaptures();
  const visibleCaptures = filter === "favorites" ? library.captures.filter((capture) => favorites.has(capture.path)) : library.captures;

  const refresh = useCallback(async (holdSpinner = false): Promise<void> => {
    setLibrary((current) => ({ status: "loading", captures: current.captures }));
    try {
      // Hold the spinner for a beat so a fast refresh still visibly responds.
      const minimumSpin = new Promise<void>((resolve) => window.setTimeout(resolve, holdSpinner ? 600 : 0));
      const [nextDirectory, captures] = await Promise.all([
        getSaveDirectory(),
        listSavedCaptures(),
        minimumSpin,
      ]);
      setDirectory(nextDirectory);
      setLibrary({ status: "ready", captures });
    } catch (error: unknown) {
      setLibrary((current) => ({
        status: "error",
        captures: current.captures,
        message: describeInvokeError(error, "Saved captures could not be loaded"),
      }));
    }
  }, []);

  useEffect(() => {
    void refresh();
    let disposed = false;
    let stopListening: (() => void) | null = null;
    void listenForSavedCapture(() => void refresh()).then((unlisten) => {
      if (disposed) unlisten();
      else stopListening = unlisten;
    });
    return (): void => {
      disposed = true;
      stopListening?.();
    };
  }, [refresh]);

  async function viewCapture(capture: SavedCapture): Promise<void> {
    setMenu(null);
    setActionError(null);
    try {
      await openSavedCapture(capture.path);
    } catch (error: unknown) {
      setActionError(describeInvokeError(error, `Could not open ${capture.fileName}`));
    }
  }

  async function copyCapture(capture: SavedCapture): Promise<boolean> {
    setMenu(null);
    setActionError(null);
    try {
      await copySavedCapture(capture.path);
      return true;
    } catch {
      setActionError("Couldn't copy this capture.");
      void refresh();
      return false;
    }
  }

  function dragCapture(capture: SavedCapture): void {
    setActionError(null);
    startSavedCaptureDrag(capture.path).catch(() => {
      setActionError("Couldn't start dragging this capture.");
      void refresh();
    });
  }

  async function openFolder(): Promise<void> {
    setActionError(null);
    try {
      await openSaveDirectory();
    } catch (error: unknown) {
      setActionError(describeInvokeError(error, "The save folder could not be opened"));
    }
  }

  async function deleteCapture(capture: SavedCapture): Promise<void> {
    setMenu(null);
    const approved = await confirm(`Permanently delete ${capture.fileName}?`, {
      title: "Delete saved capture",
      kind: "warning",
    });
    if (!approved) return;
    try {
      await deleteSavedCapture(capture.path);
      await refresh();
    } catch (error: unknown) {
      setActionError(describeInvokeError(error, `Could not delete ${capture.fileName}`));
    }
  }

  function showContextMenu(event: React.MouseEvent, capture: SavedCapture): void {
    event.preventDefault();
    // Only a mouse right-click has button 2; the menu key and Shift+F10 report another one.
    setMenu({ capture, x: event.clientX, y: event.clientY, instant: event.button !== 2 });
  }

  return (
    <section aria-labelledby="saved-captures-title" className="px-7 pb-8 pt-4">
      <PageHeader
        id="saved-captures-title"
        title="Screenshots"
        trailing={
          <span className="flex items-center gap-3">
            <Segmented label="Show screenshots" options={filterOptions} value={filter} onChange={setFilter} />
            <span className="tabular-nums">{visibleCaptures.length} {visibleCaptures.length === 1 ? "file" : "files"}</span>
            <IconButton disabled={library.status === "loading"} label="Refresh saved captures" onClick={() => void refresh(true)}>
              <RefreshCw aria-hidden="true" className={library.status === "loading" ? "animate-spin motion-reduce:animate-none" : ""} size={13} />
            </IconButton>
          </span>
        }
      />

      <div className="surface-panel flex min-h-12 items-center gap-3 rounded-panel px-3.5 py-2">
        <span className="grid size-7 shrink-0 place-items-center rounded-control bg-content/6 text-content/60"><FolderOpen aria-hidden="true" size={14} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-caption text-content/60">Saving to</p>
          <p className="truncate font-mono text-label text-content" title={directory}>{directory}</p>
        </div>
        <Button aria-label="Open save folder" onClick={() => void openFolder()}>Open folder</Button>
      </div>

      {library.status === "error" ? <Notice action={<Button variant="ghost" onClick={() => void refresh(true)}>Retry</Button>} className="mt-4" tone="danger">{library.message}</Notice> : null}
      {actionError === null ? null : <Notice className="mt-4" tone="danger">{actionError}</Notice>}

      {library.status === "loading" && library.captures.length === 0 ? <CardGridSkeleton label="Loading saved captures" /> : null}
      {library.status !== "loading" && library.captures.length === 0 ? <EmptyLibrary /> : null}
      {library.captures.length > 0 && visibleCaptures.length === 0 ? (
        <EmptyState className="mt-5 min-h-72" icon={Star} title="No favourites yet">Hover a screenshot and press the star.</EmptyState>
      ) : null}
      {visibleCaptures.length > 0 ? (
        <div className={`mt-5 ${cardGridClass}`}>
          {visibleCaptures.map((capture) => <CaptureCard capture={capture} favorite={favorites.has(capture.path)} key={capture.path} onToggleFavorite={toggleFavorite} onContextMenu={showContextMenu} onCopy={copyCapture} onDrag={dragCapture} onView={(selected) => void viewCapture(selected)} />)}
        </div>
      ) : null}
      {menu === null ? null : (
        <Menu at={menu} label={`Actions for ${captureDisplayName(menu.capture.fileName)}`} onClose={() => setMenu(null)}>
          <MenuItem icon={Eye} label="View" onClick={() => void viewCapture(menu.capture)} />
          <MenuItem icon={Copy} label="Copy" onClick={() => void copyCapture(menu.capture)} />
          <MenuItem icon={Images} label="Open in Studio" onClick={() => { setMenu(null); onShowcase(menu.capture); }} />
          <MenuItem icon={Motion} label="Animate in Motion" onClick={() => { setMenu(null); onAnimate(menu.capture); }} />
          <MenuDivider />
          <MenuItem destructive icon={Trash2} label="Delete" onClick={() => void deleteCapture(menu.capture)} />
        </Menu>
      )}
    </section>
  );
}

type CaptureCardProps = {
  capture: SavedCapture;
  favorite: boolean;
  onToggleFavorite: (path: string) => void;
  onView: (capture: SavedCapture) => void;
  onCopy: (capture: SavedCapture) => Promise<boolean>;
  onDrag: (capture: SavedCapture) => void;
  onContextMenu: (event: React.MouseEvent, capture: SavedCapture) => void;
};

const dragThresholdPx = 5;
const copiedLabelMs = 1500;

function CaptureCard({ capture, favorite, onToggleFavorite, onView, onCopy, onDrag, onContextMenu }: CaptureCardProps): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const dragStarted = useRef(false);
  const displayName = captureDisplayName(capture.fileName);

  useEffect(() => (): void => {
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
  }, []);

  async function copy(): Promise<void> {
    // Optimistic: flip the icon on press, take it back only if the copy fails.
    setCopied(true);
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), copiedLabelMs);
    if (!(await onCopy(capture))) {
      window.clearTimeout(copiedTimer.current);
      setCopied(false);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
      event.preventDefault();
      void copy();
    }
  }

  // No pointer capture here: the OS drag needs the button still down and the
  // webview must keep seeing the moves.
  function handlePointerDown(event: React.PointerEvent): void {
    if (event.button !== 0) return;
    dragStarted.current = false;
    pressStart.current = { x: event.clientX, y: event.clientY };
  }

  function handlePointerMove(event: React.PointerEvent): void {
    const start = pressStart.current;
    if (start === null || dragStarted.current || (event.buttons & 1) === 0) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < dragThresholdPx) return;
    dragStarted.current = true;
    pressStart.current = null;
    onDrag(capture);
  }

  function handleClick(event: React.MouseEvent): void {
    pressStart.current = null;
    if (dragStarted.current) {
      dragStarted.current = false;
      event.preventDefault();
      return;
    }
    onView(capture);
  }

  return (
    <div aria-label={displayName} className="group relative min-w-0" role="group" onKeyDown={handleKeyDown}>
      <button aria-label={`View ${displayName}`} className={`${cardClass} focus-ring block w-full min-w-0 text-left`} type="button" onClick={handleClick} onContextMenu={(event) => onContextMenu(event, capture)} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={() => { pressStart.current = null; }}>
        <div className="grid aspect-[16/10] place-items-center overflow-hidden bg-content/6 outline outline-1 -outline-offset-1 outline-content/10">
          <img alt={`Saved capture ${displayName}`} className="h-full w-full object-contain transition-transform duration-settle group-hover:scale-[1.015] motion-reduce:group-hover:scale-100" draggable={false} loading="lazy" src={capture.thumbnailUrl} />
        </div>
        <div className="border-t border-content/8 px-3 py-2.5">
          <p className="truncate text-body font-medium text-content" title={`${capture.fileName}, ${formatDate(capture.modifiedAt)}`}>{displayName}</p>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-caption tabular-nums text-content/60">
            <span>{capture.width} × {capture.height}</span>
            <span>{formatBytes(capture.sizeBytes)}</span>
          </div>
        </div>
      </button>
      <FavoriteButton favorite={favorite} label={`${favorite ? "Remove" : "Mark"} ${displayName} ${favorite ? "from" : "as"} favourites`} onToggle={() => onToggleFavorite(capture.path)} />
      <CopyButton copied={copied} label={`Copy ${displayName}`} onCopy={() => void copy()} />
    </div>
  );
}

function EmptyLibrary(): React.JSX.Element {
  const { settings } = useSnaphubSettings();
  return (
    <EmptyState className="mt-5 min-h-72" icon={HardDrive} title="No saved captures yet">
      Use Save in the capture toolbar or press <Keycap>{settings.shortcuts.captureAndSave}</Keycap> to capture and save. Copied screenshots will not appear here.
    </EmptyState>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1_024) return `${String(bytes)} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
