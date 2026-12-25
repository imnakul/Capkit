import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RecordingArtifacts } from "../domain/recording";
import { defaultFrameSettings, defaultImageSettings, defaultSceneSettings, type MediaItem } from "../domain/showcase";
import { newStudioProject, saveStudioProject } from "../domain/studioProject";
import { defaultVideoScene } from "../domain/videoScene";
import { newMotionProject, motionTemplates } from "../domain/motionTemplates";
import { captureSeed, changedStudioStyle, openMotionFiles, recordingSeed, reopenMedia, studioImageSeed, studioVideoSeed } from "./motionMedia";
import { readRecordingLibrary } from "./recordingLibrary";

const files = vi.hoisted(() => ({ importMediaFiles: vi.fn<(paths: readonly string[]) => Promise<readonly unknown[]>>(), importStudioVideo: vi.fn<(path: string) => Promise<unknown>>() }));
vi.mock("./tauri", () => ({ importMediaFiles: files.importMediaFiles }));
vi.mock("./recordingTauri", () => ({ importStudioVideo: files.importStudioVideo }));

const item = (path: string): MediaItem => ({ path, fileName: path.split("/").at(-1) ?? path, sizeBytes: 1, modifiedAt: "2026-12-20T09:30:00Z", url: `asset://${path}` });
const recording: RecordingArtifacts = {
  id: "rec-1", directory: "C:/one", videoPath: "C:/one/video.mp4", cursorPath: null, systemAudioPath: null, microphonePath: null, cameraPath: null, cursorInVideo: false,
  width: 1920, height: 1080, fps: 30, durationSeconds: 45, stats: { paused: false, elapsedSeconds: 45, encodedFrames: 1350, droppedFrames: 0, bytesWritten: 4096 },
};

beforeEach(() => {
  window.localStorage.clear();
  files.importMediaFiles.mockReset().mockImplementation((paths) => Promise.resolve(paths.map(item)));
  files.importStudioVideo.mockReset().mockResolvedValue(recording);
  // jsdom never loads pictures.
  vi.stubGlobal("Image", class {
    naturalWidth = 1200;
    naturalHeight = 800;
    onload: (() => void) | null = null;
    set src(_: string) { queueMicrotask(() => this.onload?.()); }
  });
});

describe("bringing files into Motion", () => {
  it("opens pictures and videos in the order they were chosen", async () => {
    const media = await openMotionFiles(["D:/any/one.png", "D:/any/two.MP4", "D:/any/three.jpg"]);

    expect(media.map(({ kind }) => kind)).toEqual(["image", "video", "image"]);
    expect(media[0]).toMatchObject({ path: "D:/any/one.png", width: 1200, height: 800 });
    expect(readRecordingLibrary().map(({ id }) => id)).toEqual(["rec-1"]);
  });

  it("asks again for pictures only, once for each file, and survives a missing one", async () => {
    const [template] = motionTemplates;
    const [picture] = await openMotionFiles(["D:/one.png"]);
    if (template === undefined || picture === undefined) throw new Error("Nothing to test with");
    files.importMediaFiles.mockReset().mockRejectedValue(new Error("gone"));
    const [video] = recordingSeed(recording).media;

    await expect(reopenMedia(newMotionProject({ template, media: [picture, { ...picture, id: "again" }, video] }))).resolves.toBeUndefined();
    expect(files.importMediaFiles.mock.calls).toEqual([[["D:/one.png"]]]);
  });

  it("starts from a screenshot without a style of its own", async () => {
    const seed = await captureSeed({ path: "C:/a.png", fileName: "a.png", thumbnailPath: "", thumbnailUrl: "", width: 1200, height: 800, sizeBytes: 1, modifiedAt: "" });
    expect(seed).toMatchObject({ name: "a.png", style: null, origin: null, shots: null });
  });
});

describe("bringing a Studio design into Motion", () => {
  const style = { scene: defaultSceneSettings, frame: defaultFrameSettings };

  it("keeps the picture's edits and styling", async () => {
    const seed = await studioImageSeed(item("C:/a.png"), { ...defaultImageSettings, zoom: 80 }, style);
    expect(seed.media[0]).toMatchObject({ kind: "image", edits: { zoom: 80 } });
    expect(seed).toMatchObject({ style, origin: { kind: "image", id: "C:/a.png" } });
  });

  it("makes a shot of every clip, within the longest a shot can be", () => {
    const project = newStudioProject(recording, defaultVideoScene(45));
    const [clip] = project.clips;
    if (clip === undefined) throw new Error("No clip");
    const seed = studioVideoSeed("rec-1", { ...project, clips: [{ ...clip, end: 40 }, { ...clip, id: "second", start: 40, end: 45 }] });

    expect(seed?.media).toHaveLength(1);
    expect(seed?.shots?.map(({ seconds, videoStart }) => [seconds, videoStart])).toEqual([[30, 0], [5, 40]]);
  });

  it("offers an update only when the design in Studio changed", () => {
    const project = newStudioProject(recording, defaultVideoScene(45));
    saveStudioProject(window.localStorage, "rec-1", project);
    const origin = { kind: "video" as const, id: "rec-1", style: { scene: project.scene.scene, frame: project.scene.frame } };
    expect(changedStudioStyle(window.localStorage, null)).toBeNull();
    expect(changedStudioStyle(window.localStorage, origin)).toBeNull();

    const scene = { ...project.scene.scene, backgroundEnabled: !project.scene.scene.backgroundEnabled };
    saveStudioProject(window.localStorage, "rec-1", { ...project, scene: { ...project.scene, scene } });
    expect(changedStudioStyle(window.localStorage, origin)?.scene).toEqual(scene);
    expect(changedStudioStyle(window.localStorage, { ...origin, id: "gone" })).toBeNull();
  });
});
