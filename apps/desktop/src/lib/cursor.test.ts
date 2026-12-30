import { describe, expect, it } from "vitest";
import { iconMarkup, NotePin } from "../components/icons";
import { toolbarCatalog } from "../components/toolbarCatalog";
import { defaultSnaphubSettings } from "../domain/settings";
import { toolCursor } from "./cursor";

function parseCursor(cursor: string): Document {
  const encoded = /^url\("data:image\/svg\+xml,(.+)"\) /.exec(cursor)?.[1] ?? "";
  return new DOMParser().parseFromString(decodeURIComponent(encoded), "image/svg+xml");
}

describe("toolCursor", () => {
  it("draws every tool's icon as valid SVG", () => {
    for (const tool of toolbarCatalog) {
      const markup = iconMarkup(tool.icon);
      expect(markup, tool.id).not.toBe("");
      const document = parseCursor(toolCursor(defaultSnaphubSettings.cursor, "#d9ff43", markup));
      expect(document.querySelector("parsererror"), tool.id).toBeNull();
      expect(document.querySelector("svg"), tool.id).not.toBeNull();
    }
    expect(iconMarkup(NotePin)).toContain('stroke-linecap="round"');
  });

  it("points with the middle of the crosshair at every size", () => {
    const at = (size: "small" | "medium" | "large"): string => toolCursor({ enabled: true, style: "crosshair", size }, "#d9ff43", "").split('") ')[1] ?? "";
    expect([at("small"), at("medium"), at("large")]).toEqual(["8 8, crosshair", "9 9, crosshair", "12 12, crosshair"]);
  });

  it("keeps the Windows crosshair when the custom cursor is off", () => {
    expect(toolCursor({ enabled: false, style: "crosshair", size: "medium" }, "#d9ff43", "")).toBe("crosshair");
  });
});
