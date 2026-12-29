import { useCallback, useEffect, useRef, useState } from "react";
import { describeInvokeError, readNote, type NoteSummary } from "../../lib/tauri";
import { Cancel as Close, Clock, Copy, Tick as Check, View as Eye } from "../icons";
import { LAYER } from "../layers";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { IconSwap } from "../ui/IconSwap";
import { Notice } from "../ui/Notice";

const copiedLabelMs = 1500;

type MarkdownState =
  | { status: "loading" }
  | { status: "ready"; markdown: string }
  | { status: "error"; message: string };

type NoteDialogProps = {
  note: NoteSummary;
  title: string;
  host: string | null;
  createdLabel: string;
  onClose: () => void;
  onCopy: (note: NoteSummary) => Promise<boolean>;
  onOpenPage: (note: NoteSummary) => Promise<void>;
};

/**
 * Shows one saved note in full: the screenshot at full width and the note's complete Markdown,
 * which the card can only preview. Escape, the backdrop and Close dismiss it; focus moves to
 * Close on open and stays inside the dialog until it closes.
 */
export function NoteDialog({ note, title, host, createdLabel, onClose, onCopy, onOpenPage }: NoteDialogProps): React.JSX.Element {
  const [markdown, setMarkdown] = useState<MarkdownState>({ status: "loading" });
  const [copied, setCopied] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const copiedTimer = useRef<number | null>(null);
  const request = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    const current = ++request.current;
    setMarkdown({ status: "loading" });
    try {
      const text = await readNote(note.id);
      if (current === request.current) setMarkdown({ status: "ready", markdown: text });
    } catch (error: unknown) {
      if (current === request.current) {
        setMarkdown({ status: "error", message: describeInvokeError(error, "Couldn't load this note.") });
      }
    }
  }, [note.id]);

  useEffect(() => {
    void load();
    return (): void => {
      request.current += 1;
    };
  }, [load]);

  useEffect(() => {
    closeRef.current?.focus();
    return (): void => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab" || dialogRef.current === null) return;
    const focusable = dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), [tabindex='0']");
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (first === undefined || last === undefined) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function copy(): Promise<void> {
    if (!(await onCopy(note))) return;
    setCopied(true);
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), copiedLabelMs);
  }

  return (
    <div
      className="fixed inset-0 grid place-items-center bg-scrim p-6 transition-opacity duration-quick ease-arrive starting:opacity-0"
      style={{ zIndex: LAYER.dialog }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        aria-labelledby="note-dialog-title"
        aria-modal="true"
        className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden surface-floating transition-movement rounded-dialog starting:scale-95 starting:opacity-0"
        ref={dialogRef}
        role="dialog"
        onKeyDown={onKeyDown}
      >
        <header className="flex items-start justify-between gap-4 border-b border-content/10 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-title font-semibold text-content" id="note-dialog-title" title={title}>{title}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-content/60">
              {host !== null && host !== title ? <span className="font-mono">{host}</span> : null}
              <span className="flex items-center gap-1"><Clock aria-hidden="true" size={10} />{createdLabel}</span>
              <span>{note.pinCount === 1 ? "1 pin" : `${String(note.pinCount)} pins`}</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button className="h-8" onClick={() => void copy()}>
              <IconSwap active={copied} done={<Check size={12} />} idle={<Copy size={12} />} />
              {copied ? "Copied" : "Copy Markdown"}
            </Button>
            <Button className="h-8" disabled={note.pageUrl === null} onClick={() => void onOpenPage(note)}>
              <Eye aria-hidden="true" size={12} />
              Open page
            </Button>
            <IconButton label="Close note" ref={closeRef} size="medium" onClick={onClose}>
              <Close aria-hidden="true" size={14} />
            </IconButton>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid place-items-center bg-content/6">
            {imageFailed ? (
              <p className="px-6 py-10 text-label text-content/60">The screenshot for this note is missing.</p>
            ) : (
              <img alt={`Screenshot for ${title}`} className="max-h-[52vh] w-full object-contain" draggable={false} src={note.imageUrl} onError={() => setImageFailed(true)} />
            )}
          </div>
          <div className="px-5 py-4">
            {markdown.status === "loading" ? (
              <div aria-label="Loading note" className="space-y-2" role="status">
                {["w-11/12", "w-3/4", "w-5/6", "w-3/5"].map((width) => <div className={`h-3 animate-pulse rounded-inner bg-content/8 motion-reduce:animate-none ${width}`} key={width} />)}
              </div>
            ) : null}
            {markdown.status === "error" ? (
              <Notice action={<Button variant="ghost" onClick={() => void load()}>Retry</Button>} tone="danger">{markdown.message}</Notice>
            ) : null}
            {markdown.status === "ready" ? (
              <pre
                aria-label="Note Markdown"
                className="whitespace-pre-wrap break-words font-mono text-label leading-5 text-content focus-ring rounded-control"
                tabIndex={0}
              >
                {markdown.markdown}
              </pre>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
