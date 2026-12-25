import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runAiTool } from "../../ai/tools";
import type { AiMedia, AiStatus } from "../../domain/ai";
import type { RecordingArtifacts } from "../../domain/recording";
import { newMotionProject, motionTemplates } from "../../domain/motionTemplates";
import { listMotionProjects, saveMotionProject } from "../../domain/motionProject";
import { readStudioProject } from "../../domain/studioProject";
import { liveEditor } from "../../lib/liveEditors";
import { DashboardPanel } from "./DashboardPanel";

/* What AI apps do, through the real page. Only the native side is replaced. */

const on: AiStatus = { enabled: true, state: "listening", error: null, clients: [], command: "C:\\capkit.exe" };
const native = vi.hoisted(() => ({
  status: null,
  stop: vi.fn(),
  listening: vi.fn(),
  shown: vi.fn(() => Promise.resolve()),
}));

const events = vi.hoisted((): { status: unknown; change: (status: unknown) => void } => ({ status: null, change: () => undefined }));

vi.mock("../../ai/listen", () => ({
  startAiControl: (): Promise<() => void> => { native.listening(); return Promise.resolve(native.stop); },
}));
vi.mock("../../lib/aiTauri", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/aiTauri")>(),
  readAiStatus: (): Promise<unknown> => Promise.resolve(events.status),
  listenForAiStatus: (handler: (status: unknown) => void): Promise<() => void> => {
    events.change = handler;
    return Promise.resolve(() => undefined);
  },
  aiOpenMedia: (_request: string, path: string): Promise<AiMedia> =>
    Promise.resolve({ path, name: path.split("/").at(-1) ?? path, kind: "image", sizeBytes: 10, modifiedAt: "2026-12-01T00:00:00.000Z" }),
  aiShowDashboard: native.shown,
}));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tauri-apps/api/core")>(),
  convertFileSrc: (path: string): string => `asset://${path}`,
}));

const recording: RecordingArtifacts = {
  id: "rec-1", directory: "C:/r", videoPath: "C:/r/video.mp4", cursorPath: null, systemAudioPath: null, microphonePath: null,
  cameraPath: null, cursorInVideo: false, width: 1920, height: 1080, fps: 30, durationSeconds: 10,
  stats: { paused: false, elapsedSeconds: 10, encodedFrames: 300, droppedFrames: 0, bytesWritten: 4096 },
};

const answerSchema = z.record(z.string(), z.unknown());

async function call(name: string, args: unknown): Promise<Record<string, unknown>> {
  const [content] = await runAiTool(name, args, { request: "1", client: "Test", signal: new AbortController().signal, progress: () => undefined });
  return content?.type === "text" && content.text.startsWith("{") ? answerSchema.parse(JSON.parse(content.text)) : {};
}

async function run(name: string, args: unknown): Promise<Record<string, unknown>> {
  let answer: Record<string, unknown> = {};
  await act(async () => { answer = await call(name, args); });
  return answer;
}

/** jsdom loads no pictures, so the size arrives by hand. */
async function load(name: string): Promise<void> {
  const image = await waitFor(() => {
    const found = document.querySelector<HTMLImageElement>(`img[alt="Preview of ${name}"]`);
    if (found === null) throw new Error("Not open yet");
    return found;
  });
  Object.defineProperty(image, "naturalWidth", { configurable: true, value: 1200 });
  Object.defineProperty(image, "naturalHeight", { configurable: true, value: 800 });
  fireEvent.load(image);
}

async function openDashboard(): Promise<void> {
  render(<DashboardPanel />);
  await waitFor(() => expect(liveEditor("dashboard")).not.toBeNull());
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("capkit.recordings.v1", JSON.stringify([recording]));
  events.status = on;
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("AI control in the dashboard", () => {
  it("listens only while it is on", async () => {
    events.status = { ...on, enabled: false, state: "off" };
    render(<DashboardPanel />);
    await act(async () => { await Promise.resolve(); });
    expect(native.listening).not.toHaveBeenCalled();
    expect(liveEditor("dashboard")).toBeNull();

    act(() => events.change(on));
    await waitFor(() => expect(native.listening).toHaveBeenCalledOnce());
    act(() => events.change({ ...on, enabled: false, state: "off" }));
    await waitFor(() => expect(native.stop).toHaveBeenCalledOnce());
    expect(liveEditor("dashboard")).toBeNull();
  });

  it("works on a picture out of sight, and the user finds it in Studio with undo", async () => {
    await openDashboard();
    // Not inside act, which would hold back the page until the picture has loaded.
    const opening = call("studio_image_open", { path: "D:/pics/shot.png" });
    await load("shot.png");
    const opened = await opening;
    expect(opened.picture).toMatchObject({ path: "D:/pics/shot.png", width: 1200, height: 800 });
    expect(screen.getByRole("button", { name: "Open Screenshots" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("heading", { name: "Image studio" })).toBeNull();

    const edited = await run("studio_image_edit", { version: opened.version, design: { scene: { cornerRadius: 33 } } });
    expect(edited.changed).toEqual({ scene: { cornerRadius: 33 } });
    await expect(run("studio_image_edit", { version: opened.version, design: { scene: { cornerRadius: 1 } } })).rejects.toThrow(/Read it again/);

    await run("show_in_capkit", { what: "studio_image" });
    expect(native.shown).toHaveBeenCalledOnce();
    expect(await screen.findByRole("heading", { name: "Image studio" })).toBeInTheDocument();
    expect(liveEditor("image")?.read().design.scene.cornerRadius).toBe(33);
    fireEvent.click(screen.getByRole("button", { name: "Undo the last change" }));
    expect(liveEditor("image")?.read().design.scene.cornerRadius).not.toBe(33);
    expect(liveEditor("image")?.read().media?.path).toBe("D:/pics/shot.png");
  });

  it("tells when a picture can't be read", async () => {
    await openDashboard();
    const opening = call("studio_image_open", { path: "D:/pics/broken.png" }).catch((error: unknown) => error);
    await waitFor(() => expect(document.querySelector('img[alt="Preview of broken.png"]')).not.toBeNull());
    const image = document.querySelector('img[alt="Preview of broken.png"]');
    if (image !== null) fireEvent.error(image);
    expect(String(await opening)).toContain("could not be read");
  });

  it("edits a stored video, and an open one through its editor", async () => {
    await openDashboard();
    const read = await run("studio_video_read", { id: "rec-1" });
    const stored = await run("studio_video_edit", { id: "rec-1", version: read.version, fadeIn: 0.5 });
    expect(readStudioProject(window.localStorage, "rec-1")?.fadeIn).toBe(0.5);

    await run("show_in_capkit", { what: "studio_video", id: "rec-1" });
    await waitFor(() => expect(liveEditor("video")?.id).toBe("rec-1"));
    await run("studio_video_edit", { id: "rec-1", version: stored.version, fadeOut: 0.75 });
    expect(liveEditor("video")?.read()).toMatchObject({ fadeIn: 0.5, fadeOut: 0.75 });
    await expect(run("show_in_capkit", { what: "studio_video", id: "gone" })).rejects.toThrow("no recording “gone”");
  });

  it("edits a film before and after it is opened, without going back to an older one", async () => {
    const [template] = motionTemplates;
    if (template === undefined) throw new Error("No templates");
    const film = saveMotionProject(window.localStorage, newMotionProject({
      template, name: "Launch", media: [{ kind: "image", id: "a", path: "C:/a.png", name: "a.png", width: 1600, height: 1000, edits: null }],
    }), Date.now());
    await openDashboard();
    fireEvent.click(screen.getByRole("button", { name: /^Open Motion/ }));
    await screen.findByRole("heading", { level: 1, name: "Motion" });
    const shot = film.shots[0]?.id ?? "";
    const shotsOf = (): readonly number[] | undefined => listMotionProjects(window.localStorage)[0]?.shots.map(({ seconds }) => seconds);

    const read = await run("motion_read", { id: film.id });
    const first = await run("motion_edit_shots", { id: film.id, version: read.version, operations: [{ op: "update", id: shot, shot: { seconds: 9 } }] });
    expect(shotsOf()?.[0]).toBe(9);

    await run("show_in_capkit", { what: "motion", id: film.id });
    await waitFor(() => expect(liveEditor("motion")?.id).toBe(film.id));
    await run("motion_edit_shots", { id: film.id, version: first.version, operations: [{ op: "update", id: shot, shot: { seconds: 11 } }] });
    expect(liveEditor("motion")?.read().shots[0]?.seconds).toBe(11);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(liveEditor("motion")?.read().shots[0]?.seconds).toBe(9);
  });
});
