import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedCapture } from "../../domain/capture";
import type { RecordingArtifacts } from "../../domain/recording";
import type { MediaItem } from "../../domain/showcase";
import type { ReadDesign } from "../../lib/motionMedia";
import { StudioPage, type StudioMode } from "./StudioPage";

const recording: RecordingArtifacts = {
  id: "rec-1",
  directory: "C:/Temp/CapKit/recordings/one",
  videoPath: "C:/Temp/CapKit/recordings/one/video.mp4",
  cursorPath: null,
  systemAudioPath: null,
  microphonePath: null,
  cameraPath: null,
  cursorInVideo: false,
  width: 1920,
  height: 1080,
  fps: 30,
  durationSeconds: 10,
  stats: { paused: false, elapsedSeconds: 10, encodedFrames: 300, droppedFrames: 0, bytesWritten: 4096 },
};

const capture: SavedCapture = {
  path: "C:/Pictures/Capkit/capture.png",
  fileName: "capture.png",
  thumbnailPath: "C:/Temp/Capkit/library-thumbnails/capture.png",
  thumbnailUrl: "asset://capture.png",
  width: 1200,
  height: 800,
  sizeBytes: 2048,
  modifiedAt: "2026-12-20T09:30:00+05:30",
};

type Exported = { path: string; size: number; dimensions: { width: number; height: number } };
const exporter = vi.hoisted(() => ({
  exportStudio: vi.fn<() => Promise<Exported>>(),
  chooseStudioDestination: (): Promise<string> => Promise.resolve("D:\\clip.mp4"),
}));

vi.mock("../../lib/recordingTauri", () => ({
  recordingSrc: (path: string): string => path,
}));

vi.mock("../../lib/tauri", () => ({
  describeInvokeError: (_error: unknown, fallback: string): string => fallback,
  listStudioPacks: (): Promise<readonly never[]> => Promise.resolve([]),
  savedCaptureToMedia: (source: SavedCapture): MediaItem => ({
    path: source.path,
    fileName: source.fileName,
    sizeBytes: source.sizeBytes,
    modifiedAt: source.modifiedAt,
    url: source.thumbnailUrl,
  }),
}));

vi.mock("../../lib/videoExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/videoExport")>();
  return {
    ...actual,
    canEncodeVideo: (): Promise<boolean> => Promise.resolve(true),
  };
});

type HarnessProps = { start: StudioMode; onOpenRecordings?: () => void; onAnimate?: (read: ReadDesign) => Promise<void> };

/** Stands in for the dashboard, which owns the mode and the arriving capture. */
function Harness({ start, onOpenRecordings = vi.fn(), onAnimate = (): Promise<void> => Promise.resolve() }: HarnessProps): React.JSX.Element {
  const [mode, setMode] = useState<StudioMode>(start);
  const [sent, setSent] = useState<SavedCapture | null>(null);
  return (
    <>
      <button type="button" onClick={() => { setSent(capture); setMode("image"); }}>Send a capture</button>
      <StudioPage
        applyDefaultStyle={false}
        capture={sent}
        mode={mode}
        recording={recording}
        onAnimate={onAnimate}
        onDefaultStyleApplied={vi.fn()}
        onModeChange={setMode}
        onOpenRecordings={onOpenRecordings}
      />
    </>
  );
}

const choose = (name: "Image" | "Video"): void => {
  fireEvent.click(screen.getByRole("radio", { name }));
};

vi.mock("../../lib/studioExport", () => exporter);

describe("StudioPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("capkit.recordings.v1", JSON.stringify([recording]));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("keeps image work and its undo steps while the video side is open", async () => {
    render(<Harness start="image" />);
    fireEvent.click(screen.getByRole("switch", { name: "Background" }));
    expect(screen.getByRole("switch", { name: "Background" })).not.toBeChecked();

    choose("Video");
    expect(await screen.findByRole("img", { name: "Composed preview" })).toBeVisible();
    expect(screen.queryByRole("main", { name: "Image preview" })).toBeNull();

    choose("Image");
    expect(screen.queryByRole("img", { name: "Composed preview" })).toBeNull();
    expect(screen.getByRole("switch", { name: "Background" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Undo the last change" })).toBeEnabled();
  });

  it("hands the design that is on screen to Motion", async () => {
    const onAnimate = vi.fn<(read: ReadDesign) => Promise<void>>(() => Promise.resolve());
    render(<Harness start="video" onAnimate={onAnimate} />);
    await screen.findByRole("img", { name: "Composed preview" });
    fireEvent.click(screen.getByRole("button", { name: "Animate in Motion" }));

    await waitFor(() => expect(onAnimate).toHaveBeenCalledOnce());
    const seed = await onAnimate.mock.calls[0]?.[0]();
    expect(seed).toMatchObject({ origin: { kind: "video", id: "rec-1" }, media: [{ kind: "video", recording: { id: "rec-1" } }] });
    expect(seed?.style).not.toBeNull();
  });

  it("ignores undo and paste on the image side while it is hidden", async () => {
    // jsdom has no object URLs.
    URL.createObjectURL = (): string => "blob:pasted";
    URL.revokeObjectURL = (): void => undefined;
    render(<Harness start="image" />);
    fireEvent.click(screen.getByRole("switch", { name: "Background" }));
    choose("Video");
    await screen.findByRole("img", { name: "Composed preview" });

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    pasteImage();
    choose("Image");

    expect(screen.getByRole("switch", { name: "Background" })).not.toBeChecked();
    expect(screen.queryByRole("img", { name: "Preview of shot.png" })).toBeNull();

    // The same two actions work again as soon as it is on screen.
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(screen.getByRole("switch", { name: "Background" })).toBeChecked();
    pasteImage();
    expect(screen.getByRole("img", { name: "Preview of shot.png" })).toBeInTheDocument();
  });

  it("offers the way back to the recordings only for video", async () => {
    const onOpenRecordings = vi.fn();
    render(<Harness start="video" onOpenRecordings={onOpenRecordings} />);
    await screen.findByRole("img", { name: "Composed preview" });

    fireEvent.click(screen.getByRole("button", { name: "Back to recordings" }));
    expect(onOpenRecordings).toHaveBeenCalledOnce();

    choose("Image");
    expect(screen.queryByRole("button", { name: "Back to recordings" })).toBeNull();
  });

  it("holds the video side during an export and shows an arriving capture afterwards", async () => {
    let finish: (result: Exported) => void = () => undefined;
    exporter.exportStudio.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    render(<Harness start="video" />);
    await screen.findByRole("img", { name: "Composed preview" });
    const exportButton = screen.getByRole("button", { name: "Export as MP4" });
    await waitFor(() => expect(exportButton).toBeEnabled());

    fireEvent.click(exportButton);
    await waitFor(() => expect(exporter.exportStudio).toHaveBeenCalledOnce());
    expect(screen.getByRole("radio", { name: "Image" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Back to recordings" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Send a capture" }));
    expect(screen.getByRole("img", { name: "Composed preview" })).toBeVisible();

    await act(async () => {
      finish({ path: "D:\\clip.mp4", size: 1024, dimensions: { width: 1920, height: 1080 } });
      await Promise.resolve();
    });
    expect(await screen.findByRole("img", { name: "Preview of capture.png" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Composed preview" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Video" })).toBeEnabled();
  });

  it("offers flowing backdrops for an image without the video-only options", () => {
    render(<Harness start="image" />);
    fireEvent.click(screen.getByRole("button", { name: /^Flowing backdrop/ }));
    const [first] = screen.getAllByRole("button", { name: /^Use the flowing .+ backdrop$/ });
    if (first === undefined) throw new Error("The image side must list the flowing backdrops");

    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("slider", { name: "Grain" })).toBeVisible();
    expect(screen.queryByRole("slider", { name: "Speed" })).toBeNull();
    expect(screen.queryByRole("switch", { name: /Move in GIFs/ })).toBeNull();
    // jsdom has no graphics card, which is exactly the case the note is for.
    expect(screen.getByText(/can’t use this computer’s graphics card/)).toBeVisible();
  });
});

function pasteImage(): void {
  const event = new Event("paste", { cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { files: [new File(["x"], "shot.png", { type: "image/png" })] } });
  act(() => { window.dispatchEvent(event); });
}
