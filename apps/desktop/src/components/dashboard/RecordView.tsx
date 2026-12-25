import { useCallback, useEffect, useRef, useState } from "react";
import {
  formatBytes,
  formatDuration,
  recordingLibrarySchema,
  recordingLibraryStorageKey,
  type RecordingArtifacts,
} from "../../domain/recording";
import { copyRecording, openRecorder, openRecording, pickStudioVideo, recordingSupported, revealRecording } from "../../lib/recordingTauri";
import { describeInvokeError } from "../../lib/tauri";
import { ChevronDown, Delete, Film, FolderOpen, Record } from "../icons";
import { Button } from "../ui/Button";
import { cardClass, cardGridClass } from "../ui/CardGrid";
import { EmptyState } from "../ui/EmptyState";
import { IconButton } from "../ui/IconButton";
import { Notice } from "../ui/Notice";
import { CopyButton } from "../ui/CopyButton";
import { IconSwapButton } from "../ui/IconSwapButton";
import { PageHeader } from "../ui/PageHeader";
import { RecordingPreview } from "./RecordingPreview";
import { StudioView } from "./StudioView";

/** Reads the recordings the user has made but not yet discarded. */
function readLibrary(): readonly RecordingArtifacts[] {
  const raw = window.localStorage.getItem(recordingLibraryStorageKey);
  if (raw === null) return [];
  const parsed = recordingLibrarySchema.safeParse(JSON.parse(raw) as unknown);
  return parsed.success ? parsed.data : [];
}

/**
 * The Record section, which also owns editing.
 *
 * Starting a recording hands off to a separate always-on-top window, because
 * the dock has to sit over the screen being recorded while staying out of the
 * video itself. Editing stays inline here, so a recording and its editor are
 * one step apart instead of two sections.
 */
export function RecordView(): React.JSX.Element {
  const [library, setLibrary] = useState<readonly RecordingArtifacts[]>([]);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<RecordingArtifacts | null>(null);

  useEffect(() => {
    setLibrary(readLibrary());
    void recordingSupported()
      .then(setSupported)
      .catch(() => setSupported(false));
  }, []);

  // The dock writes into the same key when it finishes, and it lives in another
  // window, so the storage event is what tells this view a recording landed.
  useEffect(() => {
    function onStorage(event: StorageEvent): void {
      if (event.key !== null && event.key !== recordingLibraryStorageKey) return;
      setLibrary(readLibrary());
    }
    window.addEventListener("storage", onStorage);
    return (): void => window.removeEventListener("storage", onStorage);
  }, []);

  async function importVideo(): Promise<void> {
    setError(null);
    try {
      const source = await pickStudioVideo();
      if (source === null) return;
      const entries = [source, ...readLibrary()];
      window.localStorage.setItem(recordingLibraryStorageKey, JSON.stringify(entries));
      setLibrary(entries);
      setEditing(source);
    } catch (cause: unknown) {
      setError(describeInvokeError(cause, "That MP4 could not be imported"));
    }
  }

  async function play(item: RecordingArtifacts): Promise<void> {
    setError(null);
    try {
      await openRecording(item.videoPath);
    } catch (cause: unknown) {
      setError(describeInvokeError(cause, "Couldn't open this recording in your video player."));
    }
  }

  async function copy(item: RecordingArtifacts): Promise<boolean> {
    setError(null);
    try {
      await copyRecording(item.videoPath);
      return true;
    } catch (cause: unknown) {
      setError(describeInvokeError(cause, "Couldn't copy this recording."));
      return false;
    }
  }

  async function reveal(item: RecordingArtifacts): Promise<void> {
    setError(null);
    try {
      await revealRecording(item.videoPath);
    } catch (cause: unknown) {
      setError(describeInvokeError(cause, "Couldn't show this recording in its folder."));
    }
  }

  const [opening, setOpening] = useState(false);
  const openingRef = useRef(false);

  const start = useCallback(async (): Promise<void> => {
    if (openingRef.current) return;
    openingRef.current = true;
    setOpening(true);
    setError(null);
    try {
      await openRecorder();
    } catch (cause: unknown) {
      setError(describeInvokeError(cause, "The recorder could not be opened"));
    } finally {
      openingRef.current = false;
      setOpening(false);
    }
  }, []);

  function remove(id: string): void {
    const next = library.filter((item) => item.id !== id);
    setLibrary(next);
    window.localStorage.setItem(recordingLibraryStorageKey, JSON.stringify(next));
  }

  if (editing !== null) {
    return (
      <section aria-label="Edit recording" className="flex h-full min-h-full flex-col px-7 pb-8 pt-4">
        <div className="flex shrink-0 items-center gap-3 border-b border-content/10 pb-3">
          <Button aria-label="Back to recordings" variant="ghost" onClick={() => setEditing(null)}>
            <ChevronDown aria-hidden="true" className="-rotate-90" size={14} />
            Recordings
          </Button>
          <p className="text-label tabular-nums text-content/60">{formatDuration(editing.durationSeconds)}</p>
        </div>

        <div className="flex min-h-0 flex-1 flex-col pt-3">
          <StudioView initialRecording={editing} />
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Screen record" className="flex min-h-full flex-col px-7 pb-8 pt-4">
      <PageHeader
        title="Screen record"
        trailing={
          <div className="flex items-center gap-2">
            <Button disabled={supported === false || opening} onClick={() => void importVideo()}>Import MP4</Button>
            <Button aria-label="Start recording" disabled={supported === false || opening} variant="primary" onClick={() => void start()}>
              <Record aria-hidden="true" size={13} />
              Start recording
            </Button>
          </div>
        }
      />

      {supported === false ? (
        <Notice className="mt-4" tone="warning">Screen recording needs Windows 10 version 2004 or newer.</Notice>
      ) : null}
      {error === null ? null : (
        <Notice className="mt-4" tone="warning">{error}</Notice>
      )}

      <div className="mt-5 min-h-0 flex-1">
        {library.length === 0 ? (
          <EmptyState className="h-full min-h-72" icon={Film} title="No recordings yet">
            Recordings stay on this device until you export them.
          </EmptyState>
        ) : (
          <ul aria-label="Recordings" className={cardGridClass}>
            {library.map((item) => (
              <RecordingCard
                item={item}
                key={item.id}
                onCopy={copy}
                onEdit={setEditing}
                onOpen={(value) => void play(value)}
                onRemove={remove}
                onReveal={(value) => void reveal(value)}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

const copiedLabelMs = 1500;

type RecordingCardProps = {
  item: RecordingArtifacts;
  onOpen: (item: RecordingArtifacts) => void;
  /** Resolves false when the copy failed, so the tick can be taken back. */
  onCopy: (item: RecordingArtifacts) => Promise<boolean>;
  onReveal: (item: RecordingArtifacts) => void;
  onEdit: (item: RecordingArtifacts) => void;
  onRemove: (id: string) => void;
};

/** One recording, with Copy and Show in folder revealed on hover like screenshot cards. */
function RecordingCard({ item, onOpen, onCopy, onReveal, onEdit, onRemove }: RecordingCardProps): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);

  useEffect(() => (): void => {
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
  }, []);

  async function copy(): Promise<void> {
    // Optimistic: flip the icon on press, take it back only if the copy fails.
    setCopied(true);
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), copiedLabelMs);
    if (!(await onCopy(item))) {
      window.clearTimeout(copiedTimer.current);
      setCopied(false);
    }
  }

  return (
    <li className={`${cardClass} group relative`}>
      <RecordingPreview item={item} onOpen={onOpen} />
      <IconSwapButton
        active={false}
        activeIcon={<FolderOpen size={14} />}
        idleIcon={<FolderOpen size={14} />}
        label="Show this recording in its folder"
        offsetRightClass="right-10"
        statusText={{ off: "Show in folder", on: "Show in folder" }}
        onPress={() => onReveal(item)}
      />
      <CopyButton copied={copied} label="Copy this recording" onCopy={() => void copy()} />
      <div className="flex items-center gap-2 px-2.5 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-medium tabular-nums text-content">
            {formatDuration(item.durationSeconds)}, {String(item.width)}×{String(item.height)}
          </p>
          <p className="truncate text-label tabular-nums text-content/60">
            {String(item.fps)} fps, {formatBytes(item.stats.bytesWritten)}
            {item.cursorPath === null ? "" : ", cursor track"}
          </p>
        </div>
        <Button aria-label="Edit this recording" onClick={() => onEdit(item)}>
          Edit
        </Button>
        <IconButton label="Remove this recording from the list" onClick={() => onRemove(item.id)}>
          <Delete aria-hidden="true" size={13} />
        </IconButton>
      </div>
    </li>
  );
}
