import { describe, expect, it } from "vitest";
import type { RecordingArtifacts } from "./recording";
import {
  appendClip, clipDuration, frameAt, moveClip, newClip, newStudioProject, patchClip, positionClips, relinkClip, removeClip,
  splitClip, studioProjectSchema, timelineFade, visibleZooms, zoomForClip,
} from "./studioProject";
import { defaultVideoScene } from "./videoScene";

const video: RecordingArtifacts = {
  id: "first", directory: "recordings", videoPath: "video.mp4", cursorPath: null,
  microphonePath: null, systemAudioPath: null, cameraPath: null, cursorInVideo: false,
  width: 1920, height: 1080, fps: 30, durationSeconds: 10,
  stats: { paused: false, elapsedSeconds: 10, encodedFrames: 300, droppedFrames: 0, bytesWritten: 10 },
};

describe("Studio imports", () => {
  const longer: RecordingArtifacts = { ...video, id: "longer", videoPath: "longer.mp4", durationSeconds: 20 };
  const shorter: RecordingArtifacts = { ...video, id: "shorter", videoPath: "shorter.mp4", durationSeconds: 4 };

  it("appends to the project it is given, keeping edits made in the meantime", () => {
    const draft = newStudioProject(video, defaultVideoScene(10));
    const edited = patchClip(draft, "first", { start: 2 });
    const next = appendClip(edited, longer, "second");
    expect(next.clips.map((clip) => clip.id)).toEqual(["first", "second"]);
    expect(next.clips[0]?.start).toBe(2);
  });

  it("relinks inside the new file and ignores a clip that was deleted", () => {
    const draft = { ...newStudioProject(video, defaultVideoScene(10)), clips: [{ ...newClip(video, "first"), start: 3, end: 8 }] };
    expect(relinkClip(draft, "first", shorter).clips[0]).toMatchObject({ source: shorter, start: 3, end: 4 });
    expect(relinkClip(draft, "first", longer).clips[0]).toMatchObject({ source: longer, start: 3, end: 8 });
    expect(relinkClip(draft, "gone", longer)).toBe(draft);
  });
});

describe("Studio timeline", () => {
  it("migrates a legacy trim and preserves its stage settings", () => {
    const scene = defaultVideoScene(10);
    const project = newStudioProject(video, { ...scene, trim: { start: 3, end: 8 } });
    expect(project.clips[0]).toMatchObject({ start: 3, end: 8 });
    expect(project.scene.scene).toEqual(scene.scene);
    expect(studioProjectSchema.parse(project)).toEqual(project);
  });

  it("removes a middle range and keeps the remaining source time continuous in the edit", () => {
    const original = newStudioProject(video, defaultVideoScene(10));
    const split = splitClip(splitClip(original, "first", 2, "middle"), "middle", 7, "end");
    const edited = removeClip(split, "middle");
    const clips = positionClips(edited.clips);
    expect(clipDuration(clips)).toBe(5);
    expect(frameAt(clips, 1.5).at(0)?.time).toBe(1.5);
    expect(frameAt(clips, 2).at(0)).toMatchObject({ clip: { id: "end" }, time: 7 });
  });

  it("limits overlaps, maps both source times, and keeps audio and video fade weights available", () => {
    const project = newStudioProject(video, defaultVideoScene(10));
    const second = { ...newClip(video, "second"), start: 2, end: 2.4, dissolve: 1 };
    const joined = { ...project, fadeIn: 0.25, fadeOut: 0.25, clips: [...project.clips, second] };
    const clips = positionClips(joined.clips);
    expect(clips[1]?.overlap).toBeCloseTo(0.2);
    const frame = frameAt(clips, 9.9);
    expect(frame).toHaveLength(2);
    expect(frame[0]?.time).toBeCloseTo(9.9);
    expect(frame[1]?.time).toBeCloseTo(2.1);
    expect(frame[1]?.opacity).toBeCloseTo(0.5);
    expect(timelineFade(joined, clips, 0.125)).toBeCloseTo(0.5);
    expect(timelineFade(joined, clips, clipDuration(clips))).toBe(0);
  });

  it("keeps zoom edits with their source when reordering and clears an obsolete join", () => {
    const draft = newStudioProject(video, defaultVideoScene(10));
    const zoom = { id: "z", start: 3, end: 5, cx: 0.6, cy: 0.6, scale: 2 };
    const project = { ...draft, clips: [...draft.clips, { ...newClip(video, "second"), dissolve: 0.25, zooms: [zoom] }] };
    const moved = moveClip(project, "second", -1);
    expect(moved.clips.at(0)).toMatchObject({ id: "second", dissolve: 0, zooms: [zoom] });
  });

  it("uses manual zoom even when suggestions are off and ignores dismissed suggestions", () => {
    const auto = { id: "a", start: 0, end: 3, cx: 0.5, cy: 0.5, scale: 1.8 };
    const manual = { id: "m", start: 1, end: 2, cx: 0.7, cy: 0.6, scale: 2.5 };
    const project = patchClip(newStudioProject(video, defaultVideoScene(10)), "first", { autoZoom: false, zooms: [manual] });
    const clip = project.clips.at(0);
    if (clip === undefined) throw new Error("Expected the source clip");
    expect(visibleZooms(clip, [auto])).toEqual([manual]);
    expect(zoomForClip(clip, [], [auto], 1.5).scale).toBeCloseTo(2.5);
    expect(visibleZooms({ ...clip, autoZoom: true, dismissed: ["a"] }, [auto])).toEqual([manual]);
  });
});
