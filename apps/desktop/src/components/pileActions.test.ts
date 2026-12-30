import { describe, expect, it } from "vitest";
import { resultText } from "./pileActions";

describe("resultText", () => {
  it.each([
    ["copy", 2, 0, "Copied 2 images"],
    ["save", 1, 0, "Saved 1 image"],
    ["save", 3, 1, "Saved 2 images, 1 already saved"],
    ["save", 3, 3, "Already saved"],
    ["copy-and-save", 2, 0, "Copied and saved 2 images"],
    ["copy-and-save", 3, 1, "Copied 3 images, saved 2, 1 already saved"],
    ["copy-and-save", 2, 2, "Copied 2 images, already saved"],
  ] as const)("%s of %i with %i saved before: %s", (action, count, alreadySaved, text) => {
    expect(resultText(action, { count, alreadySaved })).toBe(text);
  });
});
