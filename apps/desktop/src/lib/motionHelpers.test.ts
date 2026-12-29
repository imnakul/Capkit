import { beforeEach, describe, expect, it } from "vitest";
import { compileShot, titleHeight, titleMargin, type Subject } from "../domain/motionCamera";
import { defaultTitle, mediaForLayout, motionAngles, newShot, placeShots, type MotionMedia, type MotionProject } from "../domain/motionProject";
import { motionTemplates, newMotionProject } from "../domain/motionTemplates";
import { estimatedGifBytes, largeGif, motionPlan, motionSources } from "./motionExport";
import { blurMoments, nearShots } from "./motionRenderer";
import { aspectOf, instancesOf, sheetScale, sheetSize, subjectOf } from "./motionScene";
import { titleArrival, titlePresence, wrapTitle } from "./motionTitles";
import { isNewFeature, markFeatureSeen, newestFeature } from "./newFeature";

const image = (id: string, width = 1600, height = 1000): MotionMedia => ({ kind: "image", id, path: `C:\\${id}.png`, name: id, width, height, edits: null });
const [template] = motionTemplates;
if (template === undefined) throw new Error("No templates");
const make = (patch: Partial<MotionProject> = {}): MotionProject => ({ ...newMotionProject({ template, media: [image("a"), image("b"), image("c")] }), ...patch });

describe("motion blur", () => {
  it("adds up more pictures the farther something moves, within the limit", () => {
    expect(blurMoments(0.5, 16)).toBe(1);
    expect(blurMoments(2, 16)).toBe(2);
    expect(blurMoments(40, 16)).toBe(10);
    expect(blurMoments(4000, 16)).toBe(16);
  });
});

describe("loading ahead", () => {
  const placed = placeShots([newShot(["a"]), newShot(["b"]), newShot(["c"]), newShot(["a"])]);
  const at = (index: number): number[] => nearShots(placed, index).map((entry) => placed.indexOf(entry));

  it("keeps the current shot, the next and the one before", () => {
    expect(at(1)).toEqual([1, 2, 0]);
  });

  it("prepares the first shot at the end of the film", () => {
    expect(at(3)).toEqual([3, 0, 2]);
    expect(nearShots(placed.slice(0, 1), 0)).toHaveLength(1);
  });
});

describe("titles", () => {
  const measure = (text: string): number => text.length;

  it("breaks between words, inside a word that is too wide, and at line breaks", () => {
    expect(wrapTitle("one two three", 7, measure)).toEqual([["one", "two"], ["three"]]);
    expect(wrapTitle("abcdefgh", 3, measure)).toEqual([["abc"], ["def"], ["gh"]]);
    expect(wrapTitle("one\ntwo", 20, measure)).toEqual([["one"], ["two"]]);
    expect(wrapTitle("   ", 20, measure)).toEqual([]);
  });

  it("never fills more than four lines", () => {
    expect(wrapTitle("a b c d e f", 1, measure)).toHaveLength(4);
  });

  it("arrives in order and has left when the shot ends", () => {
    for (const motion of ["rise", "words", "type"] as const) {
      expect(titleArrival(motion, 0, 10, 0)).toBe(0);
      expect(titleArrival(motion, 0, 10, 0.3)).toBeGreaterThanOrEqual(titleArrival(motion, 5, 10, 0.3));
      expect(titleArrival(motion, 9, 10, 3)).toBe(1);
    }
    expect(titlePresence({ seconds: 3 }, 1)).toBe(1);
    expect(titlePresence({ seconds: 3 }, 3)).toBe(0);
  });
});

describe("room for a title", () => {
  const flat: Subject = { ratio: 1.6, picture: { x: 0, y: 0, width: 1, height: 1 } };
  const text = { ...defaultTitle, text: "Made to be quick" };

  it("moves the picture down for a title above it and up for one below", () => {
    const y = (place: "top" | "bottom" | "center"): number =>
      compileShot(newShot(["a"], { move: "still", title: { ...text, place } }), flat, 16 / 9, 90)[0]?.pose.y ?? Number.NaN;
    expect(y("top")).toBeLessThan(y("center"));
    expect(y("bottom")).toBeGreaterThan(y("center"));
  });

  it("leaves the picture alone while the title is empty", () => {
    const plain = compileShot(newShot(["a"], { move: "still" }), flat, 16 / 9, 90)[0]?.pose;
    expect(compileShot(newShot(["a"], { move: "still", title: defaultTitle }), flat, 16 / 9, 90)[0]?.pose).toEqual(plain);
  });

  it("keeps letters smaller on a narrow film", () => {
    expect(titleHeight(text, 9 / 16)).toBeLessThan(titleHeight(text, 16 / 9));
    expect(titleMargin(9 / 16)).toBeLessThan(titleMargin(16 / 9));
  });
});

describe("a standing device", () => {
  it("is seen from a little above at every angle", () => {
    const stands: Subject = { ratio: 1.6, picture: { x: 0, y: 0, width: 1, height: 1 }, stands: true };
    for (const angle of motionAngles) {
      const [key] = compileShot(newShot(["a"], { angle, move: "still" }), stands, 16 / 9, 80);
      expect(key?.pose.pitch).toBeLessThan(0);
      expect(key?.pose.pitch).toBeGreaterThan(-40);
    }
  });
});

describe("arrangements", () => {
  const project = make();

  it("fills an arrangement with other media of the project and drops what has no room", () => {
    expect(mediaForLayout(project, ["b"], "pair")).toEqual(["b", "a"]);
    expect(mediaForLayout(project, ["b"], "single")).toEqual(["b"]);
    expect(mediaForLayout(project, ["b", "a", "c"], "pair")).toHaveLength(2);
  });

  it("places one drawn item for each picture of a shot", () => {
    const shot = newShot(["a", "b", "c"], { layout: "trio" });
    const instances = instancesOf(make({ shots: [shot] }), { shot, local: 1 });
    expect(new Set(instances.map((instance) => instance.media.id))).toEqual(new Set(["a", "b", "c"]));
  });
});

describe("the drawn sheet", () => {
  it("has the shape of what is on it and the size that was asked for", () => {
    const { look, media } = make();
    const subject = subjectOf({ look, model: null }, media[0]);
    const sheet = sheetSize(look, { width: 1600, height: 1000 }, subject, 800);
    expect(sheet.width / sheet.height).toBeCloseTo(subject.ratio, 1);
    expect(sheetScale(sheet, { width: sheet.width, height: sheet.height })).toBeGreaterThan(0);
  });

  it("knows the shape of the film", () => {
    expect(aspectOf({ aspect: "16:9" })).toBeCloseTo(16 / 9);
    expect(aspectOf({ aspect: "9:16" })).toBeCloseTo(9 / 16);
  });
});

describe("exports", () => {
  it("keeps a GIF small and an MP4 at full size", () => {
    const project = make({ aspect: "16:9" });
    expect(motionPlan(project, "mp4", null)).toMatchObject({ width: 1920, height: 1080, fps: 60 });
    expect(motionPlan(project, "gif", null)).toMatchObject({ width: 720, height: 405, fps: 20 });
  });

  it("estimates a longer GIF as larger, past the warning in the end", () => {
    const seconds = (value: number): number => estimatedGifBytes(make({ shots: [newShot(["a"], { seconds: value })] }));
    expect(seconds(10)).toBeCloseTo(seconds(5) * 2);
    expect(seconds(2)).toBeLessThan(largeGif);
    expect(seconds(30)).toBeGreaterThan(largeGif);
  });

  it("protects every file it reads, once", () => {
    const project = make({ media: [image("a"), { ...image("a"), id: "b" }] });
    expect(motionSources(project)).toEqual(["C:\\a.png"]);
    const look = { ...project.look, scene: { ...project.look.scene, background: { kind: "image" as const, path: "C:\\sky.gif", url: "asset://sky" } } };
    expect(motionSources({ ...project, look })).toEqual(["C:\\a.png", "C:\\sky.gif"]);
  });
});

describe("the New label", () => {
  beforeEach(() => window.localStorage.clear());

  it("goes away for good once the feature was opened", () => {
    expect(isNewFeature(window.localStorage, newestFeature)).toBe(true);
    markFeatureSeen(window.localStorage, "studio");
    expect(isNewFeature(window.localStorage, newestFeature)).toBe(true);
    markFeatureSeen(window.localStorage, newestFeature);
    expect(isNewFeature(window.localStorage, newestFeature)).toBe(false);
  });

  it("never marks another feature, or anything without storage", () => {
    expect(isNewFeature(window.localStorage, "studio")).toBe(false);
    expect(isNewFeature({ getItem: () => { throw new Error("blocked"); } }, newestFeature)).toBe(false);
  });
});
