import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { animatedBackground } from "../domain/animatedBackgrounds";
import type { RecordingArtifacts } from "../domain/recording";
import { newStudioProject, type StudioProject } from "../domain/studioProject";
import { defaultVideoScene } from "../domain/videoScene";
import { exportStudio } from "./studioExport";

const tauri = vi.hoisted(() => ({ invoke: vi.fn<(command: string) => Promise<unknown>>() }));
vi.mock("@tauri-apps/api/core", () => tauri);
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: (): Promise<string> => Promise.resolve("D:/out.gif") }));
vi.mock("./videoExport", () => ({
  GifEncoder: class { addFrame(): void { /* frames are not checked here */ } finish(): void { /* nothing to write */ } },
}));
const state = vi.hoisted(() => ({ mockup: true, supported: true, failsAt: Infinity, frames: 0, held: false, closed: 0 }));
vi.mock("./studioMedia", () => ({
  studioAudioTracks: (): [] => [],
  StudioMediaPool: class {
    holdBackground = false;
    prepareEffects(): boolean { return state.supported; }
    get effectsAvailable(): boolean { return state.supported && state.frames < state.failsAt; }
    loadBackground(): Promise<void> { return Promise.resolve(); }
    loadMockup(): Promise<void> { return state.mockup ? Promise.resolve() : Promise.reject(new Error("gone")); }
    prime(): Promise<void> { return Promise.resolve(); }
    render(): void { state.frames += 1; state.held = this.holdBackground; }
    close(): void { state.closed += 1; }
  },
}));

const source: RecordingArtifacts = {
  id: "one", directory: "recordings", videoPath: "one.mp4", cursorPath: null, microphonePath: null,
  systemAudioPath: null, cameraPath: null, cursorInVideo: true, width: 640, height: 360, fps: 30, durationSeconds: 1,
  stats: { paused: false, elapsedSeconds: 1, encodedFrames: 30, droppedFrames: 0, bytesWritten: 10 },
};

function project(moveInGif: boolean): StudioProject {
  const scene = defaultVideoScene(1);
  return newStudioProject(source, { ...scene, scene: { ...scene.scene, background: { ...animatedBackground("mesh"), moveInGif } } });
}

const run = (moveInGif = false): ReturnType<typeof exportStudio> => exportStudio({
  project: project(moveInGif), destination: "D:\\clip.gif", format: "gif", targetBytes: null, signal: new AbortController().signal, onProgress: () => undefined,
});

beforeEach(() => {
  Object.assign(state, { mockup: true, supported: true, failsAt: Infinity, frames: 0, held: false, closed: 0 });
  tauri.invoke.mockReset().mockImplementation((command) => Promise.resolve(command === "finish_studio_export" ? { path: "D:\\clip.gif", size: 42 } : command === "begin_studio_export" ? "job" : null));
  vi.stubGlobal("OffscreenCanvas", class {
    getContext(): object { return { getImageData: (): object => ({}) }; }
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("exporting with effects", () => {
  it("keeps a moving backdrop still in a GIF unless it is asked to move", async () => {
    await expect(run()).resolves.toMatchObject({ size: 42 });
    expect(state.held).toBe(true);
    await run(true);
    expect(state.held).toBe(false);
  });

  it("stops with a clear message when the graphics card is lost midway", async () => {
    state.failsAt = 4;
    await expect(run()).rejects.toThrow("The graphics card stopped responding during the export. Try the export again.");
    expect(state.closed).toBe(1);
    expect(tauri.invoke).toHaveBeenCalledWith("cancel_studio_export", { id: "job" });
    expect(tauri.invoke).not.toHaveBeenCalledWith("finish_studio_export", expect.anything());
  });

  it("never exports without the mockup that was chosen", async () => {
    state.mockup = false;
    await expect(run()).rejects.toThrow("The mockup image could not be loaded. Choose it again or use the design without it.");
    expect(state.frames).toBe(0);
    expect(state.closed).toBe(1);
  });

  it("finishes with plain effects when there was no graphics card to begin with", async () => {
    state.supported = false;
    await expect(run()).resolves.toMatchObject({ size: 42 });
  });

  it("lets the caller begin the file itself and reports where it ended up", async () => {
    const begin = vi.fn(() => Promise.resolve("own-job"));
    await expect(exportStudio({
      project: project(false), destination: begin, format: "gif", targetBytes: null,
      signal: new AbortController().signal, onProgress: () => undefined,
    })).resolves.toMatchObject({ path: "D:\\clip.gif" });
    expect(begin).toHaveBeenCalledOnce();
    expect(tauri.invoke).not.toHaveBeenCalledWith("begin_studio_export", expect.anything());
    expect(tauri.invoke).toHaveBeenCalledWith("finish_studio_export", expect.objectContaining({ id: "own-job" }));
  });
});
