import { expect, it } from "vitest";
import { aiTools, toolList } from "./tools";

it("ships the tool list that AI apps are shown (run vitest with -u after changing a tool)", async () => {
  await expect(`${JSON.stringify(toolList(), null, 2)}\n`).toMatchFileSnapshot("../../src-tauri/ai-tools.json");
});

it("names every tool once", () => {
  expect(new Set(aiTools.map(({ name }) => name)).size).toBe(aiTools.length);
});
