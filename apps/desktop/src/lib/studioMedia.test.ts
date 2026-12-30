import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecordingArtifacts } from "../domain/recording";
import { animatedBackground } from "../domain/animatedBackgrounds";
import { newMockup } from "../domain/mockups";
import { newClip, newStudioProject, positionClips } from "../domain/studioProject";
import { defaultVideoScene, type VideoScene } from "../domain/videoScene";
import { backgroundImageUrl, setMediaTime, StudioMediaPool } from "./studioMedia";

const decoder = vi.hoisted(() => ({ decodeBackgroundImage: vi.fn<(url: string) => Promise<ImageBitmap>>() }));
vi.mock("./backgroundLibrary", () => decoder);
const mockups = vi.hoisted(() => ({
  openMockup: vi.fn((path: string): Promise<string> => Promise.resolve(`asset://${path}`)),
  reportMissingMockup: vi.fn<(path: string) => void>(),
}));
vi.mock("./mockupLibrary", () => mockups);
const compositor = vi.hoisted(() => ({ paintFrame: vi.fn() }));
vi.mock("./videoCompositor", () => compositor);
vi.mock("./recordingTauri", () => ({ recordingSrc: (path: string): string => `asset://${path}`, loadCursorTrack: vi.fn() }));

function bitmap(): ImageBitmap {
  return { width: 1600, height: 900, close: vi.fn() };
}

function imageScene(url: string, enabled = true): VideoScene {
  const scene = defaultVideoScene(10);
  return { ...scene, scene: { ...scene.scene, backgroundEnabled: enabled, background: { kind: "image", path: "D:/dunes.jpg", url } } };
}

function media(state: { readyState: number; seeking: boolean; currentTime: number }): HTMLVideoElement {
  const video = document.createElement("video");
  let time = state.currentTime;
  Object.defineProperty(video, "readyState", { value: state.readyState });
  Object.defineProperty(video, "seeking", { value: state.seeking });
  Object.defineProperty(video, "currentTime", { get: () => time, set: (next: number) => { time = next; } });
  return video;
}

describe("setMediaTime", () => {
  it("seeks a ready element to the playhead", () => {
    const video = media({ readyState: 4, seeking: false, currentTime: 0 });
    setMediaTime(video, 5, false);
    expect(video.currentTime).toBe(5);
  });

  it("never restarts a seek that is still in flight", () => {
    const video = media({ readyState: 1, seeking: true, currentTime: 2 });
    setMediaTime(video, 5, false);
    expect(video.currentTime).toBe(2);
  });

  it("tolerates small drift while playing instead of seeking every frame", () => {
    const video = media({ readyState: 4, seeking: false, currentTime: 5 });
    setMediaTime(video, 5.2, false);
    expect(video.currentTime).toBe(5.2);
    const playing = media({ readyState: 4, seeking: false, currentTime: 5 });
    Object.defineProperty(playing, "paused", { value: false });
    setMediaTime(playing, 5.2, true);
    expect(playing.currentTime).toBe(5);
  });
});

describe("crossfade preview", () => {
  const recording = (id: string, audio: boolean): RecordingArtifacts => ({
    id, directory: "recordings", videoPath: `${id}.mp4`, cursorPath: null,
    microphonePath: null, systemAudioPath: audio ? `${id}-system.m4a` : null, cameraPath: null, cursorInVideo: true,
    width: 1920, height: 1080, fps: 30, durationSeconds: 4,
    stats: { paused: false, elapsedSeconds: 4, encodedFrames: 120, droppedFrames: 0, bytesWritten: 10 },
  });
  const playing = new Set<HTMLMediaElement>();

  afterEach(() => {
    vi.restoreAllMocks();
    playing.clear();
  });

  it("holds the clock and the audio until the incoming clip has a frame", () => {
    // The outgoing recording is decoded; the incoming one is still loading.
    vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockImplementation(function (this: HTMLMediaElement) {
      return this.src.includes("slow") ? 0 : 4;
    });
    vi.spyOn(HTMLMediaElement.prototype, "seeking", "get").mockReturnValue(false);
    vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(function (this: HTMLMediaElement) {
      return !playing.has(this);
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
      playing.add(this);
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
      playing.delete(this);
    });
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
    compositor.paintFrame.mockClear();

    const first = recording("fast", true);
    const draft = newStudioProject(first, defaultVideoScene(4));
    const project = { ...draft, clips: [...draft.clips, { ...newClip(recording("slow", true), "slow"), dissolve: 1 }] };
    const clips = positionClips(project.clips);
    const pool = new StudioMediaPool(() => undefined, () => undefined);
    // jsdom has no 2D canvas; a held frame must not touch the context at all.
    const calls: string[] = [];
    const record = (name: string) => (): void => { calls.push(name); };
    const fake = { save: record("save"), restore: record("restore"), fillRect: record("fillRect"), drawImage: record("drawImage") };
    const context = fake as unknown as CanvasRenderingContext2D;

    const midFade = (clips[1]?.start ?? 0) + 0.5;
    expect(pool.render(context, project, clips, midFade, { width: 640, height: 360 }, true)).toBe(true);
    expect(compositor.paintFrame).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(playing.size).toBe(0);
    pool.close();
  });
});

describe("background images", () => {
  it("only decodes an enabled image backdrop", () => {
    expect(backgroundImageUrl(imageScene("asset://dunes.jpg"))).toBe("asset://dunes.jpg");
    expect(backgroundImageUrl(imageScene("asset://dunes.jpg", false))).toBeNull();
    expect(backgroundImageUrl(defaultVideoScene(10))).toBeNull();
  });

  it("decodes each image once and redraws when it is ready", async () => {
    decoder.decodeBackgroundImage.mockReset().mockResolvedValue(bitmap());
    const onReady = vi.fn();
    const pool = new StudioMediaPool(onReady, () => undefined);
    await Promise.all([pool.loadBackground(imageScene("asset://dunes.jpg")), pool.loadBackground(imageScene("asset://dunes.jpg"))]);
    expect(decoder.decodeBackgroundImage).toHaveBeenCalledTimes(1);
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("releases the old bitmap when the backdrop changes", async () => {
    const close = vi.fn();
    const first: ImageBitmap = { width: 1600, height: 900, close };
    decoder.decodeBackgroundImage.mockReset().mockResolvedValueOnce(first).mockResolvedValueOnce(bitmap());
    const pool = new StudioMediaPool(() => undefined, () => undefined);
    await pool.loadBackground(imageScene("asset://dunes.jpg"));
    await pool.loadBackground(imageScene("asset://forest.jpg"));
    expect(close).toHaveBeenCalled();
  });

  it("reports an unreadable image once and retries after a reset", async () => {
    decoder.decodeBackgroundImage.mockReset().mockRejectedValueOnce(new Error("missing")).mockResolvedValueOnce(bitmap());
    const onError = vi.fn();
    const pool = new StudioMediaPool(() => undefined, () => undefined, onError);
    const scene = imageScene("asset://dunes.jpg");
    await expect(pool.loadBackground(scene)).rejects.toThrow("missing");
    await expect(pool.loadBackground(scene)).rejects.toThrow("missing");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith("asset://dunes.jpg");
    pool.resetBackground();
    await expect(pool.loadBackground(scene)).resolves.toBeUndefined();
    expect(decoder.decodeBackgroundImage).toHaveBeenCalledTimes(2);
  });
});

describe("mockup images", () => {
  const withMockup = (path: string | null): VideoScene => {
    const scene = defaultVideoScene(4);
    const mockup = path === null ? null : newMockup({ path, name: path, width: 1600, height: 900 }, null);
    return { ...scene, frame: { ...scene.frame, frameEnabled: true, mockup } };
  };

  it("opens a mockup once, draws with it and lets it go", async () => {
    const close = vi.fn();
    const image: ImageBitmap = { width: 1600, height: 900, close };
    decoder.decodeBackgroundImage.mockReset().mockResolvedValue(image);
    compositor.paintFrame.mockClear();
    const onReady = vi.fn();
    const pool = new StudioMediaPool(onReady, () => undefined);
    await Promise.all([pool.loadMockup(withMockup("desk.png")), pool.loadMockup(withMockup("desk.png"))]);
    expect(decoder.decodeBackgroundImage).toHaveBeenCalledExactlyOnceWith("asset://desk.png");
    expect(onReady).toHaveBeenCalledTimes(1);

    const source: RecordingArtifacts = {
      id: "one", directory: "recordings", videoPath: "one.mp4", cursorPath: null, microphonePath: null,
      systemAudioPath: null, cameraPath: null, cursorInVideo: true, width: 1920, height: 1080, fps: 30, durationSeconds: 4,
      stats: { paused: false, elapsedSeconds: 4, encodedFrames: 120, droppedFrames: 0, bytesWritten: 10 },
    };
    const project = newStudioProject(source, withMockup("desk.png"));
    const context = {} as CanvasRenderingContext2D; // Only handed on to the mocked paintFrame.
    pool.render(context, project, positionClips(project.clips), 2, { width: 640, height: 360 });
    expect(compositor.paintFrame.mock.calls[0]?.[2]).toMatchObject({ mockup: image });

    await pool.loadMockup(withMockup(null));
    expect(close).toHaveBeenCalledTimes(1);
    pool.close();
  });

  it("reports a file that is not a readable image", async () => {
    decoder.decodeBackgroundImage.mockReset().mockRejectedValue(new Error("not an image"));
    const pool = new StudioMediaPool(() => undefined, () => undefined);
    await expect(pool.loadMockup(withMockup("desk.png"))).rejects.toThrow("not an image");
    expect(mockups.reportMissingMockup).toHaveBeenCalledExactlyOnceWith("desk.png");
    pool.close();
  });

  it("drops an image that arrives after another one was chosen", async () => {
    const close = vi.fn();
    const late: ImageBitmap = { width: 1600, height: 900, close };
    const arrive: { now: (image: ImageBitmap) => void } = { now: () => undefined };
    decoder.decodeBackgroundImage.mockReset()
      .mockImplementationOnce(() => new Promise((resolve) => { arrive.now = resolve; }))
      .mockResolvedValue(bitmap());
    const pool = new StudioMediaPool(() => undefined, () => undefined);
    const first = pool.loadMockup(withMockup("desk.png"));
    await pool.loadMockup(withMockup("phone.png"));
    arrive.now(late);
    await first;
    expect(close).toHaveBeenCalledTimes(1);
    pool.close();
  });
});

describe("effects while drawing", () => {
  it("passes the effects on, and holds a moving backdrop still when asked", () => {
    compositor.paintFrame.mockClear();
    const source: RecordingArtifacts = {
      id: "one", directory: "recordings", videoPath: "one.mp4", cursorPath: null, microphonePath: null,
      systemAudioPath: null, cameraPath: null, cursorInVideo: true, width: 1920, height: 1080, fps: 30, durationSeconds: 4,
      stats: { paused: false, elapsedSeconds: 4, encodedFrames: 120, droppedFrames: 0, bytesWritten: 10 },
    };
    const scene = defaultVideoScene(4);
    const project = newStudioProject(source, { ...scene, scene: { ...scene.scene, background: animatedBackground("mesh") } });
    const pool = new StudioMediaPool(() => undefined, () => undefined);
    const context = {} as CanvasRenderingContext2D; // Only handed on to the mocked paintFrame.
    const size = { width: 640, height: 360 };
    pool.render(context, project, positionClips(project.clips), 2, size);
    pool.holdBackground = true;
    pool.render(context, project, positionClips(project.clips), 2, size);
    const calls = compositor.paintFrame.mock.calls;
    expect(calls.map((call: unknown[]) => call[2])).toEqual([
      expect.objectContaining({ backgroundTime: 2 }), expect.objectContaining({ backgroundTime: 0 }),
    ]);
    expect(calls[0]?.[6]).toBeDefined();
    pool.close();
  });
});
