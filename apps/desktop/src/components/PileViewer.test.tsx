import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Pile } from "../lib/pileTauri";
import { PileViewer } from "./PileViewer";

type Handler = (event: { payload: unknown }) => void;
const tauri = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args?: unknown) => Promise<unknown>>(),
  changed: null as Handler | null,
  view: null as Handler | null,
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string): string => `asset://${path}`,
  invoke: tauri.invoke,
  isTauri: (): boolean => true,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, handler: Handler): Promise<() => void> => {
    if (name === "capkit://pile-changed") tauri.changed = handler;
    if (name === "capkit://pile-view") tauri.view = handler;
    return Promise.resolve(() => undefined);
  },
}));

function pileOf(revision: number, ids: readonly string[], change: Partial<Pile> = {}, ticked: readonly string[] = []): Pile {
  return {
    revision,
    canUndo: false,
    open: true,
    hidden: false,
    items: ids.map((id) => ({ id, path: `${id}.png`, previewPath: `${id}-small.png`, width: 800, height: 600, selected: ticked.includes(id), clear: false })),
    ...change,
  };
}
const viewOf = (turn: number, id: string): unknown => ({ turn, id, origin: { x: 700, y: 400, width: 264, height: 284 } });
const replies: Record<string, unknown> = {};
const calls = (command: string): unknown[] => tauri.invoke.mock.calls.filter(([name]) => name === command).map(([, args]) => args);
const button = (name: string): HTMLElement => screen.getByRole("button", { name });

async function prepare(): Promise<HTMLElement> {
  render(<PileViewer />);
  await waitFor(() => expect(calls("pile_view_open")).toHaveLength(1));
  return screen.findByRole("dialog", { name: "Pile images" });
}
async function openAt(id: string, turn = 1): Promise<HTMLElement> {
  const dialog = screen.queryByRole("dialog") ?? await prepare();
  act(() => tauri.view?.({ payload: viewOf(turn, id) }));
  await waitFor(() => expect(dialog).toHaveClass("opacity-100"));
  return dialog;
}

describe("PileViewer", () => {
  beforeEach(() => {
    window.localStorage.clear();
    for (const command of Object.keys(replies)) Reflect.deleteProperty(replies, command);
    replies.pile_view_open = { glass: true, pile: pileOf(1, ["a", "b", "c"]), view: null };
    tauri.invoke.mockReset().mockImplementation((command) => Promise.resolve(replies[command] ?? null));
  });
  afterEach(cleanup);

  it("waits hidden with its previews and shows itself only when asked", async () => {
    const dialog = await prepare();
    await waitFor(() => expect(dialog.querySelectorAll("img")).toHaveLength(3));
    expect(dialog).toHaveClass("opacity-0");
    expect(dialog.querySelector("[data-full]")).toBeNull();
    expect(calls("pile_view_show")).toEqual([]);

    await openAt("b");
    expect(calls("pile_view_show")).toEqual([{ turn: 1 }]);
    expect(screen.getByRole("img", { name: "Pile image 2 of 3" })).toHaveAttribute("src", "asset://b-small.png");
    expect(dialog.querySelector('[data-full="b"]')).toHaveAttribute("src", "asset://b.png");
  });

  it("opens at an image asked for while it was loading", async () => {
    replies.pile_view_open = { glass: true, pile: pileOf(1, ["a", "b", "c"]), view: viewOf(4, "c") };
    render(<PileViewer />);
    await waitFor(() => expect(calls("pile_view_show")).toEqual([{ turn: 4 }]));
    expect(await screen.findByText("3 of 3")).toBeInTheDocument();
  });

  it("moves with the wheel, the arrows and a click, without wrapping", async () => {
    const dialog = await openAt("a");
    fireEvent.wheel(dialog, { deltaY: 40 });
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    fireEvent.wheel(dialog, { deltaY: 60 });
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    fireEvent.click(button("Show image 3 of 3"));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  it("ticks one image or all of them, and acts on those", async () => {
    const dialog = await openAt("b");
    replies.pile_select = pileOf(2, ["a", "b", "c"], {}, ["b"]);
    fireEvent.keyDown(dialog, { key: " " });
    expect(calls("pile_select")).toEqual([{ ids: ["b"], selected: true }]);
    expect(await screen.findByText("2 of 3 · 1 selected")).toBeInTheDocument();
    expect(button("Save")).toHaveAttribute("title", "Save 1 image");

    fireEvent.click(button("Clear selection"));
    expect(calls("pile_select").at(-1)).toEqual({ ids: ["a", "b", "c"], selected: false });

    replies.pile_finish = { count: 1, alreadySaved: 0, pile: pileOf(3, ["a", "b", "c"]) };
    fireEvent.click(button("Save"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved 1 image"));
    expect(calls("pile_finish")).toEqual([{ action: "save", keepOpen: true }]);
    expect(dialog).toHaveClass("opacity-100");
  });

  it("moves to the next image when the current one is removed", async () => {
    await openAt("b");
    replies.pile_remove = pileOf(2, ["a", "c"]);
    fireEvent.click(button("Remove image 2 of 3"));
    expect(calls("pile_remove")).toEqual([{ id: "b" }]);
    expect(await screen.findByRole("img", { name: "Pile image 2 of 2" })).toHaveAttribute("src", "asset://c-small.png");
  });

  it("says why an action failed", async () => {
    await openAt("a");
    tauri.invoke.mockImplementation(() => Promise.reject(new Error("The disk is full")));
    fireEvent.click(button("Save"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full");
    fireEvent.click(button("OK"));
    expect(button("Save")).toBeEnabled();
  });

  it.each<[string, (dialog: HTMLElement) => void]>([
    ["Escape", (): void => { fireEvent.keyDown(window, { key: "Escape" }); }],
    ["a click beside the panel", (dialog): void => { fireEvent.click(dialog); }],
    ["the shrink button", (): void => { fireEvent.click(button("Shrink pile")); }],
    ["another window taking focus", (): void => { fireEvent.blur(window); }],
    ["an emptied pile", (): void => { act(() => tauri.changed?.({ payload: pileOf(2, []) })); }],
    ["the pile being hidden", (): void => { act(() => tauri.changed?.({ payload: pileOf(2, ["a"], { hidden: true }) })); }],
  ])("shrinks once on %s, and opens again", async (_name, leave) => {
    const dialog = await openAt("a");
    fireEvent.click(screen.getByRole("img"));
    leave(dialog);
    leave(dialog);
    await waitFor(() => expect(calls("pile_view_close")).toHaveLength(1));
    expect(dialog).toHaveClass("opacity-0");
    act(() => tauri.changed?.({ payload: pileOf(3, ["a", "b"]) }));
    await openAt("b", 2);
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
  });

  it("keeps the preview and says so when the full image can't be shown", async () => {
    const dialog = await openAt("a");
    fireEvent.error(dialog.querySelector('[data-full="a"]') ?? document.body);
    expect(screen.getByRole("alert")).toHaveTextContent("Only a small preview can be shown");
    expect(screen.getByRole("img", { name: "Pile image 1 of 3" })).toBeInTheDocument();
  });
});
