import { describe, expect, it } from "vitest";
import { defaultSnaphubSettings, startingTool, type SnaphubSettings } from "./settings";

function toolbar(changes: Partial<SnaphubSettings["toolbar"]> = {}): SnaphubSettings["toolbar"] {
  return { ...defaultSnaphubSettings.toolbar, ...changes };
}

describe("startingTool", () => {
  it("brings back the last used tool, or Select before there is one", () => {
    expect(startingTool(toolbar(), "arrow", false)).toBe("arrow");
    expect(startingTool(toolbar(), null, false)).toBe("select");
  });

  it("prefers a favourite or Select over the last used tool", () => {
    expect(startingTool(toolbar({ startWith: "rectangle" }), "arrow", false)).toBe("rectangle");
    expect(startingTool(toolbar({ startWith: "select" }), "arrow", false)).toBe("select");
  });

  it("falls back to Select when the tool is turned off in the current layout", () => {
    expect(startingTool(toolbar({ groups: [["rectangle"]] }), "arrow", false)).toBe("select");
    const individual = { ...defaultSnaphubSettings.toolbar.individual, arrow: false };
    expect(startingTool(toolbar({ mode: "individual", individual }), "arrow", false)).toBe("select");
    expect(startingTool(toolbar({ mode: "menu", individual }), "arrow", false)).toBe("arrow");
  });

  it("starts with Note only while Developer tools are on", () => {
    expect(startingTool(toolbar({ startWith: "note" }), null, false)).toBe("select");
    expect(startingTool(toolbar({ startWith: "note" }), null, true)).toBe("note");
  });
});
