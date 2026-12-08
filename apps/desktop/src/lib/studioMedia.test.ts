import { describe, expect, it, vi } from "vitest";
import { defaultVideoScene, type VideoScene } from "../domain/videoScene";
import { backgroundImageUrl, setMediaTime, StudioMediaPool } from "./studioMedia";

const decoder = vi.hoisted(() => ({ decodeBackgroundImage: vi.fn<(url: string) => Promise<ImageBitmap>>() }));
vi.mock("./backgroundLibrary", () => decoder);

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
