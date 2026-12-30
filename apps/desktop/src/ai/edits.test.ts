import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { RecordingArtifacts } from "../domain/recording";
import { newShot } from "../domain/motionProject";
import { motionTemplates, newMotionProject } from "../domain/motionTemplates";
import { newStudioProject } from "../domain/studioProject";
import { defaultVideoScene } from "../domain/videoScene";
import { editShots } from "./motionTools";
import { outline } from "./outline";
import { AiError, applyPatch, checkVersion, mergeJson, versionOf } from "./patch";
import { runAiTool } from "./tools";
import { editClips } from "./videoTools";

const recording: RecordingArtifacts = {
  id: "rec-1", directory: "C:/r", videoPath: "C:/r/video.mp4", cursorPath: null, systemAudioPath: null, microphonePath: null,
  cameraPath: null, cursorInVideo: false, width: 1920, height: 1080, fps: 30, durationSeconds: 10,
  stats: { paused: false, elapsedSeconds: 10, encodedFrames: 300, droppedFrames: 0, bytesWritten: 4096 },
};
const other: RecordingArtifacts = { ...recording, id: "rec-2", durationSeconds: 4 };

const schema = z.object({
  scene: z.object({ padding: z.number(), color: z.string() }),
  shape: z.enum(["round", "square"]),
  tags: z.array(z.string()),
});
const current: z.infer<typeof schema> = { scene: { padding: 10, color: "#ffffff" }, shape: "round", tags: ["a", "b"] };
const ranges = { "scene.padding": [0, 50] as const };

describe("applyPatch", () => {
  it("changes only what was sent and replaces lists", () => {
    expect(applyPatch(schema, current, { scene: { padding: 20 }, tags: ["c"] }, ranges))
      .toEqual({ scene: { padding: 20, color: "#ffffff" }, shape: "round", tags: ["c"] });
    expect(current.scene.padding).toBe(10);
  });

  it.each([
    ["an unknown setting", { scene: { paddng: 3 } }, "scene.paddng: there is no such setting"],
    ["a number out of range", { scene: { padding: 51 } }, "scene.padding: 51 should be 0 to 50"],
    ["a wrong choice", { shape: "star" }, "shape: "],
    ["text that is no colour", { scene: { color: "red" } }, "should be a colour like"],
    ["a value where settings belong", { scene: 4 }, "scene: "],
  ])("refuses %s and names it", (_name, patch, problem) => {
    expect(() => applyPatch(schema, current, patch, ranges)).toThrow(AiError);
    expect(() => applyPatch(schema, current, patch, ranges)).toThrow(problem);
  });

  it("cannot reach the prototype of settings", () => {
    const patch: unknown = JSON.parse('{"__proto__":{"polluted":true}}');
    mergeJson(current, patch);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

it("notices any change, and refuses an edit made from an older state", () => {
  const before = versionOf(current);
  expect(versionOf({ ...current })).toBe(before);
  const now = versionOf({ ...current, shape: "square" });
  expect(now).not.toBe(before);
  expect(() => checkVersion(before, before)).not.toThrow();
  expect(() => checkVersion(before, now)).toThrow(/Read it again/);
});

it("writes settings with their choices and limits, without file addresses", () => {
  const text = outline(z.object({ scene: z.object({ padding: z.number() }), shape: z.enum(["round", "square"]), url: z.string() }), ranges);
  expect(text).toContain("0–50");
  expect(text).toContain('"round" | "square"');
  expect(text).not.toContain("url");
});

describe("editClips", () => {
  const project = newStudioProject(recording, defaultVideoScene(10));
  const [first] = project.clips;
  if (first === undefined) throw new Error("A new project has a clip");
  const sources = new Map([["rec-2", other]]);

  it("keeps what is left out of a clip and adds clips from other recordings", () => {
    const clips = editClips(project, [{ recording: "rec-2" }, { id: first.id, end: 4 }], sources);
    expect(clips.map(({ source, start, end }) => [source.id, start, end])).toEqual([["rec-2", 0, 4], ["rec-1", 0, 4]]);
    expect(clips[1]?.autoZoom).toBe(first.autoZoom);
  });

  it.each([
    ["an unknown clip", [{ id: "nope" }], "there is no such clip"],
    ["a clip twice", [{ id: first.id, end: 2 }, { id: first.id, start: 3 }], "used twice"],
    ["a new clip without a recording", [{ start: 1 }], "needs a recording"],
    ["an end after the video", [{ id: first.id, end: 11 }], "within 0 to 10 seconds"],
    ["an empty clip", [{ id: first.id, start: 3, end: 3 }], "within 0 to 10 seconds"],
    ["a zoom after the video", [{ id: first.id, zooms: [{ start: 9, end: 12, scale: 2, cx: 0.5, cy: 0.5 }] }], "zooms.0"],
  ])("refuses %s", (_name, clips, problem) => {
    expect(() => editClips(project, clips, sources)).toThrow(problem);
  });
});

describe("editShots", () => {
  const [template] = motionTemplates;
  if (template === undefined) throw new Error("No templates");
  const film = {
    ...newMotionProject({ template, name: "Film", media: [{ kind: "image", id: "a", path: "C:/a.png", name: "a.png", width: 1600, height: 1000, edits: null }] }),
    shots: [newShot(["a"], { id: "one" }), newShot(["a"], { id: "two" })],
  };

  it("adds, changes, moves and removes in the order it was asked", () => {
    const next = editShots(film, [
      { op: "add", after: "one", shot: { seconds: 5 } },
      { op: "move", id: "two", to: 1 },
      { op: "update", id: "two", shot: { seconds: 7 } },
      { op: "remove", id: "one" },
    ]);
    expect(next.shots.map(({ seconds }) => seconds)).toEqual([7, 5]);
    expect(film.shots.map(({ id }) => id)).toEqual(["one", "two"]);
  });

  it("times the camera, also in a film with the earlier timing", () => {
    const old = { ...film, shots: film.shots.map((shot) => ({ ...shot, pace: "fixed" as const, focus: { x: 0, y: 0, width: 0.5, height: 0.5 } })) };
    const [first, second] = editShots(old, [{ op: "update", id: "one", shot: { moveSeconds: 3 } }, { op: "update", id: "two", shot: { joinLength: 2 } }]).shots;
    expect(first).toMatchObject({ pace: "smooth", moveSeconds: 3, moveStart: expect.closeTo((first?.seconds ?? 0) * 0.16) as number });
    expect(second).toMatchObject({ pace: "fixed", joinLength: 2, moveSeconds: null });
  });

  it("refuses unknown shots, wrong settings and an empty film", () => {
    expect(() => editShots(film, [{ op: "remove", id: "three" }])).toThrow("There is no shot “three”");
    expect(() => editShots(film, [{ op: "update", id: "one", shot: { seconds: 400 } }])).toThrow(/seconds/);
    expect(() => editShots(film, [{ op: "remove", id: "one" }, { op: "remove", id: "two" }])).toThrow("at least one shot");
  });
});

describe("runAiTool", () => {
  const call = { request: "1", client: "Test", signal: new AbortController().signal, progress: (): void => undefined };
  it("explains unknown tools and wrong arguments", async () => {
    await expect(runAiTool("fly", {}, call)).rejects.toThrow("no tool “fly”");
    await expect(runAiTool("pause_recording", { paused: "yes" }, call)).rejects.toThrow(/- paused: /);
  });
  it("describes the settings of every topic", async () => {
    for (const topic of ["studio_image", "studio_video"]) {
      const [content] = await runAiTool("describe", { topic }, call);
      expect(content?.type === "text" ? content.text.length : 0).toBeGreaterThan(500);
    }
  });
});
