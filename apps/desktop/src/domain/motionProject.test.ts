import { beforeEach, describe, expect, it } from "vitest";
import { compileShot, joinSeconds, layersAt, layoutSlots, mixPose, motionEase, cameraFor, multiply, poseAt, project as projectPoint, sharpnessOf, sortKeys, subjectBox, type Subject } from "./motionCamera";
import {
  deleteMotionProject, insertShot, listMotionProjects, mediaSize, moveShot, motionProjectSchema, newShot, outputSize, patchShot, placeShots, projectPrefix, projectSeconds,
  readMotionProject, removeMedia, removeShot, saveMotionProject, shotIndexAt, videoTime, type MotionMedia, type MotionProject,
} from "./motionProject";
import { motionTemplates, newMotionProject, type MotionTemplate } from "./motionTemplates";
import { defaultImageSettings } from "./showcase";

const image = (id: string, width = 1600, height = 1000): MotionMedia => ({ kind: "image", id, path: `C:\\${id}.png`, name: id, width, height, edits: null });
const video: MotionMedia = {
  kind: "video", id: "v", name: "Recording",
  recording: {
    id: "r", directory: "", videoPath: "r.mp4", cursorPath: null, systemAudioPath: null, microphonePath: null, cameraPath: null, cursorInVideo: false,
    width: 1920, height: 1080, fps: 30, durationSeconds: 6, stats: { paused: false, elapsedSeconds: 6, encodedFrames: 180, droppedFrames: 0, bytesWritten: 1 },
  },
};
const flat: Subject = { ratio: 1.6, picture: { x: 0, y: 0, width: 1, height: 1 } };

function firstTemplate(): MotionTemplate {
  const [first] = motionTemplates;
  if (first === undefined) throw new Error("No templates");
  return first;
}
const template = firstTemplate();

function sample(patch: Partial<MotionProject> = {}): MotionProject {
  return { ...newMotionProject({ template, media: [image("a"), image("b")] }), ...patch };
}

/** Where a point of the first item is seen, in shares of the stage from its middle. */
function seen(pose: Parameters<typeof cameraFor>[0], box: { width: number; height: number }, aspect: number, u: number, v: number): { x: number; y: number } {
  const camera = cameraFor(pose, box, aspect);
  const point = projectPoint(multiply(camera.projection, camera.view), (u - 0.5) * box.width, (0.5 - v) * box.height, 0);
  return { x: point.x / point.w / 2, y: -point.y / point.w / 2 };
}

describe("camera", () => {
  it("shows a facing item at its own size", () => {
    const box = subjectBox(1.6, 16 / 9, 74);
    const pose = { yaw: 0, pitch: 0, roll: 0, zoom: 1, x: 0.5, y: 0.5 };
    expect(seen(pose, box, 16 / 9, 0.5, 0)).toEqual({ x: 0, y: expect.closeTo(-0.37, 5) as number });
    expect(seen({ ...pose, zoom: 2 }, box, 16 / 9, 0.5, 0).y).toBeCloseTo(-0.74, 5);
  });

  it("keeps the focus area inside the stage and in its middle", () => {
    for (const layout of ["single", "pair", "trio", "stack", "wall"] as const) {
      const aspect = 16 / 9;
      const shot = newShot(["a", "b", "c"], { layout, move: "push", focus: { x: 0.1, y: 0.1, width: 0.3, height: 0.2 } });
      const last = compileShot(shot, flat, aspect, 74).at(-1);
      if (last === undefined) throw new Error("No keyframes");
      const box = subjectBox(flat.ratio, aspect, 74);
      const slot = layoutSlots(layout, 3, box, aspect)[0];
      if (slot === undefined) throw new Error("No slot");
      const place = (u: number, v: number): { x: number; y: number } =>
        seen(last.pose, box, aspect, 0.5 + slot.x / box.width + (u - 0.5) * slot.scale, 0.5 - slot.y / box.height + (v - 0.5) * slot.scale);
      expect(place(0.25, 0.2)).toEqual({ x: expect.closeTo(0, 5) as number, y: expect.closeTo(0, 5) as number });
      expect(Math.abs(place(0.1, 0.1).x)).toBeLessThan(0.5);
      expect(Math.abs(place(0.4, 0.3).y)).toBeLessThan(0.5);
    }
  });

  it("turns the right edge and the top away", () => {
    const box = { width: 1, height: 1 };
    const depth = (yaw: number, pitch: number, u: number, v: number): number => {
      const { view, projection } = cameraFor({ yaw, pitch, roll: 0, zoom: 1, x: 0.5, y: 0.5 }, box, 1);
      return projectPoint(multiply(projection, view), u - 0.5, 0.5 - v, 0).w;
    };
    expect(depth(30, 0, 1, 0.5)).toBeGreaterThan(depth(30, 0, 0, 0.5));
    expect(depth(0, 30, 0.5, 0)).toBeGreaterThan(depth(0, 30, 0.5, 1));
  });

  it("holds before the first and after the last keyframe", () => {
    const keys = compileShot(newShot(["a"], { move: "push" }), flat, 1, 74);
    expect(poseAt(keys, -1)).toEqual(keys[0]?.pose);
    expect(poseAt(keys, 2)).toEqual(keys.at(-1)?.pose);
    expect(poseAt([], 0.5).zoom).toBe(1);
  });

  it("uses the user's keyframes once there are some", () => {
    const keys = [{ id: "k", at: 0, ease: "glide" as const, pose: { yaw: 7, pitch: 0, roll: 0, zoom: 1, x: 0.5, y: 0.5 } }];
    expect(compileShot(newShot(["a"], { keys, move: "orbit" }), flat, 1, 74)).toBe(keys);
  });

  it("eases from 0 to 1 without leaving that range", () => {
    for (const ease of ["steady", "glide", "calm", "natural", "snappy"] as const) {
      expect(motionEase(ease, 0)).toBeCloseTo(0);
      expect(motionEase(ease, 1)).toBeCloseTo(1);
      for (let step = 1; step <= 50; step += 1) expect(motionEase(ease, step / 50)).toBeGreaterThanOrEqual(motionEase(ease, (step - 1) / 50));
    }
  });

  it("keeps keyframes in order for every length, move and feel", () => {
    for (const seconds of [0.5, 2, 30]) for (const move of ["still", "push", "pull", "orbit", "sway", "drift", "rise"] as const) for (const focus of [null, { x: 0, y: 0, width: 0.02, height: 0.02 }]) {
      const keys = compileShot(newShot(["a"], { seconds, move, focus, feel: "calm" }), flat, 1, 74);
      expect(sortKeys(keys)).toEqual(keys);
      expect(keys.every((key) => key.at >= 0 && key.at <= 1)).toBe(true);
      expect(motionProjectSchema.shape.shots.element.shape.keys.safeParse(keys).success).toBe(true);
    }
  });

  it("reports how sharp the closest moment is", () => {
    const box = subjectBox(1.6, 16 / 9, 74);
    const slot = layoutSlots("single", 1, box, 16 / 9)[0];
    if (slot === undefined) throw new Error("No slot");
    const wide = sharpnessOf(compileShot(newShot(["a"], { move: "still" }), flat, 16 / 9, 74), { width: 1600, height: 1000 }, flat, slot, box, 1080);
    expect(wide).toBeCloseTo(1000 / (0.74 * 1080));
    const close = compileShot(newShot(["a"], { focus: { x: 0, y: 0, width: 0.1, height: 0.1 } }), flat, 16 / 9, 74);
    expect(sharpnessOf(close, { width: 1600, height: 1000 }, flat, slot, box, 1080)).toBeLessThan(0.6);
  });
});

describe("shots over time", () => {
  const keysOf = (shot: Parameters<typeof compileShot>[0]): ReturnType<typeof compileShot> => compileShot(shot, flat, 1, 74);

  it("draws one shot at a time around a cut", () => {
    const placed = placeShots([newShot(["a"], { seconds: 2 }), newShot(["b"], { seconds: 2 })]);
    expect(layersAt({ float: 0 }, placed, 1.99, keysOf)).toHaveLength(1);
    expect(layersAt({ float: 0 }, placed, 2, keysOf).map((layer) => layer.index)).toEqual([1]);
    expect(layersAt({ float: 0 }, placed, 99, keysOf).map((layer) => layer.index)).toEqual([1]);
    expect(shotIndexAt(placed, 99)).toBe(1);
  });

  it("blends a dissolve, and travels between shots of the same picture", () => {
    const first = newShot(["a"], { seconds: 2 });
    const blend = layersAt({ float: 0 }, placeShots([first, newShot(["b"], { seconds: 2, join: "dissolve" })]), 2.1, keysOf);
    expect(blend[1]?.opacity).toBeLessThan(1);
    expect((blend[0]?.opacity ?? 0) + (blend[1]?.opacity ?? 0)).toBeCloseTo(1);
    const next = newShot(["a"], { seconds: 2, angle: "side", join: "glide" });
    const glide = layersAt({ float: 0 }, placeShots([first, next]), 2, keysOf);
    expect(glide).toHaveLength(1);
    expect(glide[0]?.pose.yaw).toBeCloseTo(keysOf(first).at(-1)?.pose.yaw ?? NaN);
    expect(joinSeconds(newShot(["a"], { seconds: 0.5, join: "glide" }), first)).toBe(0.25);
    expect(joinSeconds(next, undefined)).toBe(0);
  });

  it("floats back to where it began", () => {
    const placed = placeShots([newShot(["a"], { seconds: 5, move: "sway" })]);
    const start = layersAt({ float: 100 }, placed, 0, keysOf)[0]?.pose;
    const end = layersAt({ float: 100 }, placed, 5, keysOf)[0]?.pose;
    expect(end?.yaw).toBeCloseTo(start?.yaw ?? NaN, 5);
  });

  it("continues a video, or starts where it is told, and holds the last frame", () => {
    const project = sample({ media: [video, image("a")], shots: [newShot(["v"], { seconds: 2 }), newShot(["a"], { seconds: 3 }), newShot(["v"], { seconds: 2 }), newShot(["v"], { videoStart: 1 })] });
    expect(videoTime(project, 0, "v", 1)).toBe(1);
    expect(videoTime(project, 2, "v", 0.5)).toBe(2.5);
    expect(videoTime(project, 3, "v", 0.5)).toBe(1.5);
    expect(videoTime(project, 3, "v", 60)).toBeCloseTo(6 - 1 / 30);
    expect(videoTime(project, 0, "a", 1)).toBe(0);
  });

  it("mixes poses evenly in scale", () => {
    const pose = { yaw: 0, pitch: 0, roll: 0, zoom: 1, x: 0, y: 0 };
    expect(mixPose(pose, { ...pose, zoom: 4 }, 0.5).zoom).toBeCloseTo(2);
    expect(mixPose(pose, { ...pose, zoom: 4, x: 1 }, 1).x).toBeCloseTo(1);
  });
});

describe("editing", () => {
  it("keeps at least one shot", () => {
    const project = sample({ shots: [newShot(["a"])] });
    const [only] = project.shots;
    expect(removeShot(project, only?.id ?? "").shots).toHaveLength(1);
  });

  it("adds, moves, changes and removes shots", () => {
    const [a, b, c] = [newShot(["a"]), newShot(["a"]), newShot(["a"])];
    let project = insertShot(sample({ shots: [a, b] }), a.id, c);
    expect(project.shots.map((shot) => shot.id)).toEqual([a.id, c.id, b.id]);
    project = moveShot(project, a.id, 1);
    expect(project.shots.map((shot) => shot.id)).toEqual([c.id, a.id, b.id]);
    expect(moveShot(project, c.id, -1)).toBe(project);
    expect(projectSeconds(patchShot(project, a.id, { seconds: 1 }))).toBe(9);
  });

  it("falls back to another picture when one is taken out", () => {
    const project = sample({ shots: [newShot(["a"], { focus: { x: 0, y: 0, width: 1, height: 1 } }), newShot(["b", "a"], { focus: { x: 0, y: 0, width: 1, height: 1 } })] });
    const next = removeMedia(project, "a");
    expect(next.shots.map((shot) => shot.media)).toEqual([["b"], ["b"]]);
    expect(next.shots.map((shot) => shot.focus === null)).toEqual([true, false]);
    expect(removeMedia(next, "b")).toBe(next);
  });

  it("measures an edited picture", () => {
    const edits = { ...defaultImageSettings, crop: { top: 0, right: 0.25, bottom: 0, left: 0.25 }, quarterTurns: 1 as const };
    expect(mediaSize({ ...image("a", 1000, 400), edits } as MotionMedia)).toEqual({ width: 400, height: 500 });
    expect(outputSize({ aspect: "9:16", uhd: true })).toEqual({ width: 2160, height: 3840 });
  });
});

describe("templates", () => {
  it("make valid projects from one picture or many", () => {
    for (const entry of motionTemplates) for (const count of [1, 3, 14]) {
      const [first, ...rest] = Array.from({ length: count }, (_, index) => image(`m${String(index)}`));
      if (first === undefined) continue;
      const project = newMotionProject({ template: entry, media: [first, ...rest] });
      expect(motionProjectSchema.safeParse(project).error).toBeUndefined();
      expect(project.shots.every((shot) => shot.media.every((id) => project.media.some((item) => item.id === id)))).toBe(true);
    }
  });

  it("loop where they say so", () => {
    for (const entry of motionTemplates.filter((item) => item.loops)) {
      const [shot] = entry.shots(["a"]);
      if (shot === undefined) throw new Error("No shot");
      const keys = compileShot(shot, flat, 1, 74);
      expect(keys.at(-1)?.pose).toEqual(keys[0]?.pose);
    }
  });
});

describe("storage", () => {
  beforeEach(() => { localStorage.clear(); });

  it("saves, lists newest first and deletes", () => {
    const first = saveMotionProject(localStorage, sample({ id: "one" }), 1);
    saveMotionProject(localStorage, sample({ id: "two" }), 2);
    expect(first.revision).toBe(1);
    expect(listMotionProjects(localStorage).map((project) => project.id)).toEqual(["two", "one"]);
    expect(readMotionProject(localStorage, "one")).toEqual(first);
    deleteMotionProject(localStorage, "one");
    expect(readMotionProject(localStorage, "one")).toBeNull();
  });

  it("skips a damaged project and leaves it in place", () => {
    localStorage.setItem(`${projectPrefix}bad`, "{");
    localStorage.setItem(`${projectPrefix}old`, JSON.stringify({ version: 9 }));
    expect(listMotionProjects(localStorage)).toEqual([]);
    expect(localStorage.getItem(`${projectPrefix}bad`)).toBe("{");
  });
});
