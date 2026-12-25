import { useEffect, useRef, useState } from "react";
import { mockupCrop } from "../../../domain/mockups";
import type { MockupFit, MockupSettings } from "../../../domain/mockupSettings";
import { shownMockup, type FrameSettings, type Size } from "../../../domain/showcase";
import { forgetMockup, pickMockup, rememberMockup, useMockupFile, useMockupLibrary } from "../../../lib/mockupLibrary";
import { describeInvokeError } from "../../../lib/tauri";
import { Add, Cancel } from "../../icons";
import { Button } from "../../ui/Button";
import { ControlLabel, Hint } from "../../ui/fields";
import { IconButton } from "../../ui/IconButton";
import { Notice } from "../../ui/Notice";
import { Segmented } from "../../ui/Segmented";
import { Slider } from "../../ui/Slider";
import { Tile } from "../../ui/Tile";
import { MockupCornerDialog } from "./MockupCornerDialog";

const fits: readonly { value: MockupFit; label: string }[] = [
  { value: "fill", label: "Fill" },
  { value: "fit", label: "Show all" },
  { value: "stretch", label: "Stretch" },
];

const layers: readonly { value: MockupSettings["layer"]; label: string }[] = [
  { value: "over", label: "On top" },
  { value: "under", label: "Behind" },
];

function MockupThumbnail({ mockup }: { mockup: MockupSettings }): React.JSX.Element {
  const file = useMockupFile(mockup.path);
  return (
    <span className="grid size-full place-items-center bg-content/6 p-1.5">
      {file?.status === "ready"
        ? <img alt="" className="size-full object-contain" draggable={false} loading="lazy" src={file.url} />
        : <span className="text-caption text-content/60">{file?.status === "missing" ? "Missing" : ""}</span>}
    </span>
  );
}

type MockupControlsProps = {
  frame: FrameSettings;
  /** The picture or recording that goes on the screen. */
  mediaSize: Size;
  onPatchFrame: (patch: Partial<FrameSettings>, mergeKey?: string) => void;
};

/** The user's own mockup images: add one, say where its screen is, choose how the picture sits on it. */
export function MockupControls({ frame, mediaSize, onPatchFrame }: MockupControlsProps): React.JSX.Element {
  const mockup = shownMockup(frame);
  const saved = useMockupLibrary();
  const file = useMockupFile(mockup?.path ?? null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // Choosing a file takes a while, and the design may have changed meanwhile.
  const patchFrame = useRef(onPatchFrame);
  useEffect(() => { patchFrame.current = onPatchFrame; });

  // A design can use a mockup that is no longer on the list.
  const tiles = mockup === null || saved.some((entry) => entry.path === mockup.path) ? saved : [mockup, ...saved];

  function apply(next: MockupSettings, mergeKey?: string): void {
    rememberMockup(next);
    patchFrame.current({ frameEnabled: true, device: null, mockup: next }, mergeKey);
  }

  async function choose(replacing: MockupSettings | null): Promise<void> {
    setPicking(true);
    setError(null);
    try {
      const picked = await pickMockup(replacing);
      if (picked === null) return;
      if (replacing !== null && replacing.path !== picked.mockup.path) forgetMockup(replacing.path);
      apply(picked.mockup);
      setEditing(!picked.placed);
    } catch (cause: unknown) {
      setError(describeInvokeError(cause, "That image could not be opened."));
    } finally {
      setPicking(false);
    }
  }

  function remove(entry: MockupSettings): void {
    forgetMockup(entry.path);
    if (mockup?.path === entry.path) patchFrame.current({ mockup: null });
  }

  return (
    <div className="space-y-2">
      <ControlLabel label="Your mockups" />
      <div aria-label="Your mockups" className="grid grid-cols-3 gap-2" role="group">
        <Tile
          active={false}
          caption={picking ? "Opening…" : "Add image"}
          className="aspect-[1.1]"
          disabled={picking}
          label="Add a mockup image from this computer"
          preview={<span className="grid size-full place-items-center bg-content/6 text-content/60"><Add aria-hidden="true" size={18} /></span>}
          onClick={() => void choose(null)}
        />
        {tiles.map((entry) => (
          <div className="group/mockup relative min-w-0" key={entry.path}>
            <Tile
              active={mockup?.path === entry.path}
              caption={entry.name}
              className="aspect-[1.1]"
              label={`Use the mockup ${entry.name}`}
              preview={<MockupThumbnail mockup={entry} />}
              title={entry.name}
              onClick={() => { if (mockup?.path !== entry.path) { setEditing(false); apply(entry); } }}
            />
            <IconButton
              className="surface-floating absolute right-1 top-1 opacity-0 focus-visible:opacity-100 group-hover/mockup:opacity-100"
              label={`Remove ${entry.name} from your mockups`}
              onClick={() => remove(entry)}
            >
              <Cancel aria-hidden="true" size={11} />
            </IconButton>
          </div>
        ))}
      </div>
      {error === null ? null : <Notice tone="danger">{error}</Notice>}

      {mockup === null ? (
        <Hint>Any picture of a screen works. If the screen is see-through, CapKit finds it for you.</Hint>
      ) : (
        <div className="space-y-3.5 border-t border-content/8 pt-3">
          {file?.status === "missing" ? (
            <Notice action={<Button disabled={picking} onClick={() => void choose(mockup)}>Choose it again</Button>} tone="warning">
              This mockup can’t be opened. It may have been moved, renamed or deleted, so the picture is shown without it.
            </Notice>
          ) : null}
          <Button className="w-full" disabled={file?.status !== "ready"} onClick={() => setEditing(true)}>Place the screen corners</Button>
          <MockupOptions mediaSize={mediaSize} mockup={mockup} onChange={(patch, key) => apply({ ...mockup, ...patch }, key)} />
          <Hint>CapKit never changes your file. Only use images you have the right to use.</Hint>
        </div>
      )}

      {editing && mockup !== null && file?.status === "ready" ? (
        <MockupCornerDialog
          key={mockup.path}
          mockup={mockup}
          url={file.url}
          onCancel={() => setEditing(false)}
          onDone={(placement) => { setEditing(false); apply({ ...mockup, ...placement }); }}
        />
      ) : null}
    </div>
  );
}

type MockupOptionsProps = {
  mockup: MockupSettings;
  mediaSize: Size;
  onChange: (patch: Partial<MockupSettings>, mergeKey: string) => void;
};

function MockupOptions({ mockup, mediaSize, onChange }: MockupOptionsProps): React.JSX.Element {
  const crop = mockupCrop(mockup, mediaSize);
  const hints: Record<MockupFit, string> = {
    fill: `Cuts ${String(Math.round(crop.share * 100))}% off ${crop.axis === "x" ? "the sides" : "the height"}`,
    fit: "Shows bars",
    stretch: "Changes the shape",
  };
  return (
    <>
      <div className="space-y-2">
        <ControlLabel hint={mockup.layer === "over" ? "Covers the mockup" : "Seen through the screen"} label="Picture goes" />
        <Segmented label="Picture on top of or behind the mockup" options={layers} value={mockup.layer} onChange={(layer) => onChange({ layer }, "mockupLayer")} />
      </div>
      {crop.share <= 0.01 ? null : (
        <div className="space-y-2">
          <ControlLabel hint={hints[mockup.fit]} label="Picture" />
          <Segmented label="How the picture fits the screen" options={fits} value={mockup.fit} onChange={(fit) => onChange({ fit }, "mockupFit")} />
          {mockup.fit !== "fill" ? null : crop.axis === "x" ? (
            <Slider label="Keep, left to right" max={100} min={0} suffix="%" value={mockup.focusX} onChange={(focusX) => onChange({ focusX }, "mockupFocus")} />
          ) : (
            <Slider label="Keep, top to bottom" max={100} min={0} suffix="%" value={mockup.focusY} onChange={(focusY) => onChange({ focusY }, "mockupFocus")} />
          )}
        </div>
      )}
      <Slider label="Screen corner rounding" max={50} min={0} suffix="%" value={mockup.radius} onChange={(radius) => onChange({ radius }, "mockupRadius")} />
    </>
  );
}
