import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CursorTrack } from "../../domain/cursorTrack";
import type { RecordingArtifacts } from "../../domain/recording";
import type { MediaItem } from "../../domain/showcase";
import { readStudioProject } from "../../domain/studioProject";
import { spaceTogglesPlayback, StudioView } from "./StudioView";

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

vi.mock("../../lib/recordingTauri", () => ({
  loadCursorTrack: (): Promise<CursorTrack> => Promise.resolve(track),
  recordingSrc: (path: string): string => path,
}));

vi.mock("../../lib/tauri", () => ({
  describeInvokeError: (_error: unknown, fallback: string): string => fallback,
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

    const handle = screen.getByRole("button", { name: "Trim end" });
    // jsdom gives the track a zero-width rect, so the drag lands at 0 and the
    // trim clamps to the minimum — enough to prove the bounds are applied.
    fireEvent.pointerDown(handle, { pointerId: 1, clientX: 0 });
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 0 });

    await waitFor(() => {
      expect(screen.getByText(/Trim 0:00/)).toBeVisible();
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

  it("lists the background images shared with Showcase", async () => {
    backgrounds.loadBackgroundLibrary.mockResolvedValueOnce([dunes]);
    render(<StudioView />);
    const thumbnail = await screen.findByRole("button", { name: "Use dunes.jpg as the background" });
    expect(thumbnail).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(thumbnail);
    expect(thumbnail).toHaveAttribute("aria-pressed", "true");
  });

  it("offers both export formats", async () => {
    render(<StudioView />);
    await screen.findByRole("img", { name: "Composed preview" });
    expect(screen.getByRole("button", { name: "Export as MP4" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Export as GIF" })).toBeEnabled();
  });
});
