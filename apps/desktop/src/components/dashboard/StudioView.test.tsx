import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CursorTrack } from "../../domain/cursorTrack";
import type { RecordingArtifacts } from "../../domain/recording";
import type { MediaItem } from "../../domain/showcase";
import { newMockup } from "../../domain/mockups";
import { newStudioProject, readStudioProject, saveStudioProject } from "../../domain/studioProject";
import { defaultVideoScene } from "../../domain/videoScene";
import { spaceTogglesPlayback } from "../../lib/playbackKeys";
import { StudioView } from "./StudioView";

const dunes: MediaItem = { path: "D:/Wallpapers/dunes.jpg", fileName: "dunes.jpg", sizeBytes: 2048, modifiedAt: "2026-12-01T00:00:00.000Z", url: "asset://dunes.jpg" };
const backgrounds = vi.hoisted(() => ({
  loadBackgroundLibrary: vi.fn((): Promise<readonly MediaItem[]> => Promise.resolve([])),
  pickBackgroundImage: vi.fn((): Promise<MediaItem | null> => Promise.resolve(null)),
  rememberBackgroundImage: vi.fn(),
}));

vi.mock("../../lib/backgroundLibrary", () => backgrounds);

const recording: RecordingArtifacts = {
  id: "rec-1",
  directory: "C:/Temp/CapKit/recordings/one",
  videoPath: "C:/Temp/CapKit/recordings/one/video.mp4",
  cursorPath: "C:/Temp/CapKit/recordings/one/cursor.json",
  systemAudioPath: "C:/Temp/CapKit/recordings/one/audio-system.m4a",
  microphonePath: null,
  cameraPath: null,
  cursorInVideo: false,
  width: 1920,
  height: 1080,
  fps: 30,
  durationSeconds: 10,
  stats: { paused: false, elapsedSeconds: 10, encodedFrames: 300, droppedFrames: 0, bytesWritten: 4096 },
};

const track: CursorTrack = {
  version: 1,
  times: [0, 1, 2],
  xs: [10, 400, 900],
  ys: [10, 300, 700],
  events: [
    { time: 1, kind: "down", button: "left", x: 400, y: 300 },
    { time: 1.1, kind: "up", button: "left", x: 400, y: 300 },
  ],
  shapes: [{ time: 0, shape: "default" }],
  keysRecorded: false,
  keys: [],
  displayBounds: { x: 0, y: 0, width: 1920, height: 1080 },
  scaleFactor: 1,
};

const picker = vi.hoisted(() => ({
  pickStudioVideo: vi.fn((): Promise<RecordingArtifacts | null> => Promise.resolve(null)),
}));

vi.mock("../../lib/recordingTauri", () => ({
  loadCursorTrack: (): Promise<CursorTrack> => Promise.resolve(track),
  recordingSrc: (path: string): string => path,
  pickStudioVideo: picker.pickStudioVideo,
}));

vi.mock("../../lib/tauri", () => ({
  // No file can be opened, as after it was deleted.
  importMediaFiles: (): Promise<readonly MediaItem[]> => Promise.resolve([]),
  describeInvokeError: (_error: unknown, fallback: string): string => fallback,
  listStudioPacks: (): Promise<readonly never[]> => Promise.resolve([]),
}));

vi.mock("../../lib/videoExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/videoExport")>();
  return {
    ...actual,
    canEncodeVideo: (): Promise<boolean> => Promise.resolve(true),
    exportVideo: (): Promise<Blob> => Promise.resolve(new Blob(["x"])),
    downloadExport: (): void => undefined,
  };
});

describe("StudioView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("capkit.recordings.v1", JSON.stringify([recording]));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("invites a recording when the library is empty", () => {
    window.localStorage.clear();
    render(<StudioView />);
    expect(screen.getByRole("heading", { name: "Nothing to edit yet" })).toBeVisible();
  });

  it("opens the newest recording with a preview and a timeline", async () => {
    render(<StudioView />);
    expect(await screen.findByRole("img", { name: "Composed preview" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Timeline" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Play the preview" })).toBeVisible();
  });

  it("plays and pauses with Space", async () => {
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });
    fireEvent.keyDown(document.body, { code: "Space", key: " " });
    expect(screen.getByRole("button", { name: "Pause the preview" })).toBeVisible();
    fireEvent.keyDown(document.body, { code: "Space", key: " " });
    expect(screen.getByRole("button", { name: "Play the preview" })).toBeVisible();
  });

  it("plays and pauses when the preview is clicked", async () => {
    render(<StudioView />);
    const preview = await screen.findByRole("img", { name: "Composed preview" });
    fireEvent.pointerDown(preview, { button: 0, pointerId: 1 });
    expect(screen.getByRole("button", { name: "Pause the preview" })).toBeVisible();
    fireEvent.pointerDown(preview, { button: 0, pointerId: 1 });
    expect(screen.getByRole("button", { name: "Play the preview" })).toBeVisible();
  });

  it("leaves Space to text fields and lists", () => {
    const field = document.createElement("input");
    const list = document.createElement("select");
    const slider = Object.assign(document.createElement("input"), { type: "range" });
    expect(spaceTogglesPlayback(field)).toBe(false);
    expect(spaceTogglesPlayback(list)).toBe(false);
    expect(spaceTogglesPlayback(slider)).toBe(true);
    expect(spaceTogglesPlayback(document.body)).toBe(true);
  });

  it("trims non-destructively and reports the remaining duration", async () => {
    render(<StudioView />);
    await screen.findByRole("group", { name: "Timeline" });

    // jsdom lays nothing out, so the timeline is given a 1000px track.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 1000, height: 32 }));
    const handle = screen.getByRole("button", { name: "Trim end" });
    const lanes = handle.closest(".space-y-1");
    if (lanes === null) throw new Error("The timeline lanes are missing");

    fireEvent.pointerDown(handle, { pointerId: 1, clientX: 1000 });
    fireEvent.pointerMove(lanes, { pointerId: 1, clientX: 500 });
    fireEvent.pointerUp(lanes, { pointerId: 1, clientX: 500 });
    expect(await screen.findByText("Trim 0:00 – 0:05")).toBeVisible();

    // The edited timeline now ends at 0:05, yet dragging outward past it
    // restores the footage, bounded by the 10-second source.
    fireEvent.pointerDown(handle, { pointerId: 1, clientX: 1000 });
    fireEvent.pointerMove(lanes, { pointerId: 1, clientX: 5000 });
    fireEvent.pointerUp(lanes, { pointerId: 1, clientX: 5000 });
    expect(await screen.findByText("Trim 0:00 – 0:10")).toBeVisible();
  });

  it("keeps edits made while an imported MP4 is still copying", async () => {
    const imported: RecordingArtifacts = { ...recording, id: "import-2", directory: "C:/Temp/CapKit/recordings/import-2", videoPath: "C:/Temp/CapKit/recordings/import-2/video.mp4", cursorPath: null };
    let finishCopy: (source: RecordingArtifacts) => void = () => undefined;
    picker.pickStudioVideo.mockReturnValueOnce(new Promise((resolve) => { finishCopy = resolve; }));
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });

    fireEvent.click(screen.getByRole("button", { name: "Import MP4" }));
    const background = screen.getByRole("switch", { name: "Background" });
    const enabledBefore = background instanceof HTMLInputElement && background.checked;
    fireEvent.click(background);
    finishCopy(imported);

    await waitFor(() => {
      const saved = readStudioProject(window.localStorage, "rec-1");
      expect(saved?.clips.map((clip) => clip.source.id)).toEqual(["rec-1", "import-2"]);
      expect(saved?.scene.scene.backgroundEnabled).toBe(!enabledBefore);
    });
  });

  it("shows the camera empty state and disables its toggle without a track", async () => {
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });

    fireEvent.click(screen.getByRole("tab", { name: "Show Motion controls" }));
    fireEvent.click(screen.getByRole("button", { name: "Camera" }));
    expect(await screen.findByText("This recording has no camera")).toBeVisible();
    expect(screen.getByRole("switch", { name: "Show camera" })).toBeDisabled();
  });

  it("exposes the stage, motion, and audio panels", async () => {
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });

    expect(screen.getByRole("button", { name: "Apply the Spotlight look — Colours pulled from the image" })).toBeVisible();

    fireEvent.click(screen.getByRole("tab", { name: "Show Motion controls" }));
    expect(await screen.findByRole("switch", { name: "Automatic zoom" })).toBeChecked();
    expect(screen.getByRole("slider", { name: "Smoothing" })).toBeVisible();

    fireEvent.click(screen.getByRole("tab", { name: "Show Audio controls" }));
    // The recording has system audio but no microphone, so only one is offered.
    expect(await screen.findByRole("slider", { name: "Volume" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Microphone/ })).toBeNull();
  });

  it("changes the click effect, backdrop and tilt, and saves them", async () => {
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });
    fireEvent.click(screen.getByRole("button", { name: "Use the moving Silk backdrop" }));
    fireEvent.click(screen.getByRole("button", { name: "Use the Lagoon colours" }));
    fireEvent.click(screen.getByRole("button", { name: /^3D tilt/ }));
    fireEvent.click(screen.getByRole("button", { name: "Tilt the video: Lean back" }));

    fireEvent.click(screen.getByRole("tab", { name: "Show Motion controls" }));
    expect(await screen.findByRole("button", { name: "Use the Water click effect" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Use the Shockwave click effect" }));
    fireEvent.click(screen.getByRole("radio", { name: "Calm" }));

    await waitFor(() => {
      const scene = readStudioProject(window.localStorage, recording.id)?.scene;
      expect(scene?.scene.background).toMatchObject({ kind: "animated", id: "silk", colors: ["#04202b", "#0b7285", "#3fc1b0", "#d6fff3"] });
      expect(scene?.tilt.preset).toBe("back");
      expect(scene?.click.effect).toBe("shockwave");
      expect(scene?.zoom).toMatchObject({ feel: "calm", transitionSeconds: 0.9 });
    });

    fireEvent.click(screen.getByRole("button", { name: "Show nothing on click" }));
    expect(screen.queryByRole("slider", { name: "Reach" })).toBeNull();
  });

  it("keeps a composition per recording", async () => {
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });

    fireEvent.click(screen.getByRole("switch", { name: "Background" }));
    await waitFor(
      () => {
        expect(window.localStorage.getItem("capkit.studio.project.v1.rec-1")).toContain("rec-1");
      },
      { timeout: 3000 },
    );
  });

  it("uses an image chosen from this PC as the backdrop and remembers it", async () => {
    backgrounds.pickBackgroundImage.mockResolvedValueOnce(dunes);
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });

    fireEvent.click(screen.getByRole("button", { name: "Choose a background image from this computer" }));

    const thumbnail = await screen.findByRole("button", { name: "Use dunes.jpg as the background" });
    expect(thumbnail).toHaveAttribute("aria-pressed", "true");
    expect(backgrounds.rememberBackgroundImage).toHaveBeenCalledWith(window.localStorage, dunes.path);
    await waitFor(() => {
      const scene = readStudioProject(window.localStorage, "rec-1")?.scene.scene;
      expect(scene?.backgroundEnabled).toBe(true);
      expect(scene?.background).toEqual({ kind: "image", path: dunes.path, url: dunes.url });
    });
  });

  it("keeps the current backdrop when the picker is dismissed", async () => {
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });

    fireEvent.click(screen.getByRole("button", { name: "Choose a background image from this computer" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Choose a background image from this computer" })).toBeEnabled();
    });
    expect(backgrounds.rememberBackgroundImage).not.toHaveBeenCalled();
    expect(readStudioProject(window.localStorage, "rec-1")?.scene.scene.background.kind).not.toBe("image");
  });

  it("explains when a chosen image cannot be imported", async () => {
    backgrounds.pickBackgroundImage.mockRejectedValueOnce(new Error("unsupported"));
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });

    fireEvent.click(screen.getByRole("button", { name: "Choose a background image from this computer" }));

    expect(await screen.findByText("That image could not be used as a background")).toBeVisible();
  });

  it("lists the background images shared with the image side", async () => {
    backgrounds.loadBackgroundLibrary.mockResolvedValueOnce([dunes]);
    render(<StudioView />);
    const thumbnail = await screen.findByRole("button", { name: "Use dunes.jpg as the background" });
    expect(thumbnail).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(thumbnail);
    expect(thumbnail).toHaveAttribute("aria-pressed", "true");
  });

  it("says when the mockup image is gone, and keeps it in the project", async () => {
    const scene = defaultVideoScene(10);
    const mockup = newMockup({ path: "D:/desk.png", name: "desk.png", width: 1600, height: 900 }, null);
    saveStudioProject(window.localStorage, "rec-1", newStudioProject(recording, { ...scene, frame: { ...scene.frame, frameEnabled: true, mockup } }));
    render(<StudioView />);
    expect(await screen.findByText("Mockup image unavailable. Choose it again.")).toBeVisible();
    expect(screen.getByRole("img", { name: "Composed preview" })).toBeInTheDocument();
    expect(readStudioProject(window.localStorage, "rec-1")?.scene.frame.mockup).toEqual(mockup);
  });

  it("offers both export formats", async () => {
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });
    expect(screen.getByRole("button", { name: "Export as MP4" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Export as GIF" })).toBeEnabled();
  });
});
