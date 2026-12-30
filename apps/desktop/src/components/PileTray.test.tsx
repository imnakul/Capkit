import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PhysicalPosition } from "@tauri-apps/api/dpi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSnaphubSettings, saveSnaphubSettings } from "../domain/settings";
import type { Pile } from "../lib/pileTauri";
import { PileTray } from "./PileTray";

vi.mock("../lib/svgPicture", async (original) => ({
  ...(await original<typeof import("../lib/svgPicture")>()),
  drawSvg: (_svg: Blob | string, name: string): Promise<Uint8Array> =>
    name.startsWith("broken") ? Promise.reject(new Error(`CapKit can't open ${name} as an image`)) : Promise.resolve(new Uint8Array([9])),
}));

type Handler = (event: { payload: unknown }) => void;
const tauri = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args?: unknown, options?: unknown) => Promise<unknown>>(),
  changed: null as Handler | null,
  notice: null as Handler | null,
  drawing: null as Handler | null,
  moved: null as Handler | null,
  setPosition: vi.fn<(position: unknown) => Promise<void>>(),
  startDragging: vi.fn<() => Promise<void>>(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string): string => `asset://${path}`,
  invoke: tauri.invoke,
  isTauri: (): boolean => true,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, handler: Handler): Promise<() => void> => {
    if (name === "capkit://pile-changed") tauri.changed = handler;
    if (name === "capkit://pile-notice") tauri.notice = handler;
    if (name === "capkit://pile-drawing") tauri.drawing = handler;
    return Promise.resolve(() => undefined);
  },
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: (): Record<string, unknown> => ({
    onMoved: (handler: Handler): Promise<() => void> => {
      tauri.moved = handler;
      return Promise.resolve(() => undefined);
    },
    outerPosition: (): Promise<PhysicalPosition> => Promise.resolve(new PhysicalPosition(-300, 200)),
    setPosition: tauri.setPosition,
    startDragging: tauri.startDragging,
  }),
}));

function pileOf(revision: number, ids: readonly string[], canUndo = false, open = ids.length > 0, ticked: readonly string[] = []): Pile {
  return { revision, canUndo, open, hidden: false, items: ids.map((id) => ({ id, path: `C:/pile/${id}-full.png`, previewPath: `C:/pile/${id}.png`, width: 800, height: 600, selected: ticked.includes(id), clear: false })) };
}

const replies: Record<string, () => Promise<unknown>> = {};
const calls = (command: string): unknown[] => tauri.invoke.mock.calls.filter(([name]) => name === command).map(([, args]) => args);
const button = (name: string): HTMLElement => screen.getByRole("button", { name });
function change(pile: Pile): void {
  act(() => tauri.changed?.({ payload: pile }));
}
async function openTray(ids: readonly string[] = ["a", "b", "c"]): Promise<void> {
  replies.pile_open = (): Promise<unknown> => Promise.resolve({ glass: true, pile: pileOf(1, ids) });
  render(<PileTray />);
  await waitFor(() => expect(calls("pile_show")).toHaveLength(1));
}
function leaveAfterActions(): void {
  saveSnaphubSettings({ ...defaultSnaphubSettings, pile: { ...defaultSnaphubSettings.pile, keepOpen: false } });
}
/** Lets answered commands reach the page while the clock is held still. */
async function settle(milliseconds = 0): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

describe("PileTray", () => {
  beforeEach(() => {
    window.localStorage.clear();
    tauri.invoke.mockReset().mockImplementation((command) => replies[command]?.() ?? Promise.resolve(null));
    tauri.setPosition.mockReset().mockResolvedValue(undefined);
    tauri.startDragging.mockReset().mockResolvedValue(undefined);
    for (const command of Object.keys(replies)) Reflect.deleteProperty(replies, command);
    Object.defineProperty(HTMLImageElement.prototype, "decode", { configurable: true, value: () => Promise.resolve() });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
  });

  it("shows the images, newest first, and slides in", async () => {
    await openTray();
    expect(screen.getAllByRole("button", { name: /^Open image/ }).map((image) => image.getAttribute("aria-label"))).toEqual([
      "Open image 3 of 3",
      "Open image 2 of 3",
      "Open image 1 of 3",
    ]);
    expect(screen.getByText("3 images")).toBeInTheDocument();
    expect(calls("pile_show")).toEqual([{ position: null, reducedMotion: false }]);
    expect(calls("pile_watch_copies")).toEqual([{ enabled: true }]);
  });

  it("adds later images and ignores an update that arrives late", async () => {
    await openTray(["a"]);
    change(pileOf(3, ["a", "b", "c"]));
    change(pileOf(2, ["a", "b"]));
    expect(screen.getByText("3 images")).toBeInTheDocument();
  });

  it.each([
    ["Copy", "copy", "Copied 2 images"],
    ["Save", "save", "Saved 2 images"],
    ["Copy & Save", "copy-and-save", "Copied and saved 2 images"],
  ])("%s handles the whole pile, shows a tick, then leaves when it isn't kept open", async (name, action, message) => {
    leaveAfterActions();
    await openTray(["a", "b"]);
    vi.useFakeTimers();
    let answer: (value: unknown) => void = () => undefined;
    replies.pile_finish = (): Promise<unknown> => new Promise((resolve) => { answer = resolve; });
    fireEvent.click(button(name));
    expect(calls("pile_finish")).toEqual([{ action, keepOpen: false }]);
    expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();

    // The pile empties before the action reports back; the tray waits for it.
    change(pileOf(2, []));
    await settle(200);
    expect(calls("pile_dismiss")).toEqual([]);

    answer({ count: 2, alreadySaved: 0, pile: pileOf(2, []) });
    await settle();
    expect(screen.getByRole("status")).toHaveTextContent(message);
    await settle(1_000);
    expect(calls("pile_dismiss")).toEqual([{ reducedMotion: false }]);
  });

  it("keeps the pile and says why when an action fails", async () => {
    await openTray(["a", "b"]);
    replies.pile_finish = (): Promise<unknown> => Promise.reject(new Error("The disk is full"));
    fireEvent.click(button("Save"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full");
    expect(screen.getAllByRole("button", { name: /^Open image/ })).toHaveLength(2);
    fireEvent.click(button("OK"));
    expect(button("Save")).toBeEnabled();
    expect(calls("pile_dismiss")).toEqual([]);
  });

  it("keeps the images after an action and says what was saved before", async () => {
    await openTray(["a", "b", "c"]);
    vi.useFakeTimers();
    replies.pile_finish = (): Promise<unknown> => Promise.resolve({ count: 3, alreadySaved: 1, pile: pileOf(2, ["a", "b", "c"]) });
    fireEvent.click(button("Save"));
    await settle();
    expect(calls("pile_finish")).toEqual([{ action: "save", keepOpen: true }]);
    expect(screen.getByRole("status")).toHaveTextContent("Saved 2 images, 1 already saved");
    await settle(10_000);
    expect(screen.getAllByRole("button", { name: /^Open image/ })).toHaveLength(3);
    expect(button("Save")).toBeEnabled();
    expect(calls("pile_dismiss")).toEqual([]);
  });

  it("ticks images and says how many an action takes", async () => {
    await openTray();
    replies.pile_select = (): Promise<unknown> => Promise.resolve(pileOf(2, ["a", "b", "c"], false, true, ["b"]));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select image 2 of 3" }));
    expect(calls("pile_select")).toEqual([{ ids: ["b"], selected: true }]);
    expect(await screen.findByText("1 selected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select image 2 of 3" })).toBeChecked();
    expect(button("Copy")).toHaveAttribute("title", "Copy 1 image");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select image 2 of 3" }));
    expect(calls("pile_select").at(-1)).toEqual({ ids: ["b"], selected: false });
  });

  it("hides on Escape and keeps the images", async () => {
    await openTray();
    fireEvent.keyDown(screen.getByRole("main"), { key: "Escape" });
    expect(calls("pile_hide")).toHaveLength(1);
    expect(calls("pile_close")).toEqual([]);
  });

  it("leaves with a tick when the large view finished the pile", async () => {
    await openTray();
    vi.useFakeTimers();
    change(pileOf(2, []));
    expect(screen.getByRole("status")).toHaveTextContent("Done");
    await settle(1_000);
    expect(calls("pile_dismiss")).toHaveLength(1);
  });

  it("adds dropped files and names the one that can't join", async () => {
    await openTray();
    replies.pile_drop = (): Promise<unknown> =>
      calls("pile_drop").length === 1 ? Promise.reject(new Error("CapKit can't open notes.txt as an image")) : Promise.resolve(null);
    const files = [new File(["no"], "notes.txt"), new File(["ok"], "çat.png")];
    const dataTransfer = { types: ["Files"], files, dropEffect: "none", getData: (): string => "" };
    fireEvent.dragOver(screen.getByRole("main"), { dataTransfer });
    expect(screen.getByText("Drop to add")).toBeInTheDocument();
    fireEvent.drop(screen.getByRole("main"), { dataTransfer });
    expect(screen.queryByText("Drop to add")).not.toBeInTheDocument();
    await waitFor(() => expect(calls("pile_drop")).toHaveLength(2));
    expect(tauri.invoke.mock.calls.filter(([name]) => name === "pile_drop").at(-1)?.[2]).toEqual({ headers: { "x-capkit-name": '"\\u00e7at.png"' } });
    expect(await screen.findByRole("alert")).toHaveTextContent("notes.txt");
  });

  it("asks to copy the image when a site gives only a link", async () => {
    await openTray();
    const dataTransfer = { types: ["text/uri-list"], files: [], getData: (type: string): string => (type === "text/uri-list" ? "https://example.com/cat.png" : "") };
    fireEvent.drop(screen.getByRole("main"), { dataTransfer });
    expect(await screen.findByRole("alert")).toHaveTextContent("Copy the image instead");
    expect(calls("pile_drop")).toEqual([]);
  });

  it("doesn't add its own image when it is dropped back", async () => {
    await openTray();
    vi.useFakeTimers();
    let end: (value: unknown) => void = () => undefined;
    replies.pile_drag = (): Promise<unknown> => new Promise((resolve) => { end = resolve; });
    const drop = (): void => {
      fireEvent.drop(screen.getByRole("main"), { dataTransfer: { types: ["Files"], files: [new File(["ok"], "a.png")], getData: (): string => "" } });
    };
    fireEvent.dragStart(button("Open image 1 of 3").firstElementChild ?? document.body);
    drop();
    end(null);
    await settle(100);
    drop();
    await settle();
    expect(calls("pile_drop")).toEqual([]);
    await settle(600);
    vi.useRealTimers();
    drop();
    await waitFor(() => expect(calls("pile_drop")).toHaveLength(1));
  });

  it("draws copied SVG files and names the one that can't join", async () => {
    await openTray();
    act(() => {
      tauri.drawing?.({ payload: { name: "broken.svg", svg: "<svg" } });
      tauri.drawing?.({ payload: { name: "logo.svg", svg: "<svg/>" } });
    });
    await waitFor(() => expect(calls("pile_drop")).toEqual([new Uint8Array([9])]));
    expect(tauri.invoke.mock.calls.find(([name]) => name === "pile_drop")?.[2]).toEqual({ headers: { "x-capkit-name": '"logo.svg"', "x-capkit-copied": "true" } });
    expect(screen.getByRole("alert")).toHaveTextContent("broken.svg");
  });

  it("puts see-through images on a background they stand out from", async () => {
    await openTray(["a", "b"]);
    const pile = pileOf(2, ["a", "b"]);
    change({ ...pile, items: pile.items.map((item) => ({ ...item, clear: item.id === "a" })) });
    expect(button("Open image 1 of 2").firstElementChild).toHaveClass("pile-clear");
    expect(button("Open image 2 of 2").firstElementChild).not.toHaveClass("pile-clear");
  });

  it("says when a copied image can't join", async () => {
    await openTray();
    act(() => tauri.notice?.({ payload: "The pile is full (30 images). Remove some to add more" }));
    expect(screen.getByRole("alert")).toHaveTextContent("The pile is full");
  });

  it("stays when an image joins during an action", async () => {
    leaveAfterActions();
    await openTray(["a", "b"]);
    vi.useFakeTimers();
    replies.pile_finish = (): Promise<unknown> => Promise.resolve({ count: 2, alreadySaved: 0, pile: pileOf(3, ["c"]) });
    fireEvent.click(button("Copy"));
    await settle();
    await settle(3_000);
    expect(screen.getByText("1 image")).toBeInTheDocument();
    expect(button("Copy")).toBeEnabled();
    expect(calls("pile_dismiss")).toEqual([]);
  });

  it("offers Undo after closing, and leaves when the time is over", async () => {
    await openTray();
    vi.useFakeTimers();
    replies.pile_close = (): Promise<unknown> => Promise.resolve(pileOf(2, [], true));
    replies.pile_undo_close = (): Promise<unknown> => Promise.resolve(pileOf(3, ["a", "b", "c"]));
    fireEvent.click(button("Close pile"));
    await settle();
    await settle(4_000);
    fireEvent.click(button("Undo"));
    await settle();
    await settle(6_000);
    expect(screen.getAllByRole("button", { name: /^Open image/ })).toHaveLength(3);
    expect(calls("pile_dismiss")).toEqual([]);

    replies.pile_close = (): Promise<unknown> => Promise.resolve(pileOf(4, [], true));
    fireEvent.click(button("Close pile"));
    await settle();
    await settle(5_100);
    expect(calls("pile_dismiss")).toHaveLength(1);
  });

  it("holds the Undo while the pointer is on the tray", async () => {
    await openTray();
    vi.useFakeTimers();
    replies.pile_close = (): Promise<unknown> => Promise.resolve(pileOf(2, [], true));
    fireEvent.pointerEnter(screen.getByRole("main"));
    fireEvent.click(button("Close pile"));
    await settle();
    await settle(20_000);
    expect(calls("pile_dismiss")).toEqual([]);
    fireEvent.pointerLeave(screen.getByRole("main"));
    await settle();
    await settle(5_100);
    expect(calls("pile_dismiss")).toHaveLength(1);
  });

  it("opens empty, says how to fill it, and stays until it is closed", async () => {
    replies.pile_open = (): Promise<unknown> => Promise.resolve({ glass: true, pile: pileOf(1, [], false, true) });
    render(<PileTray />);
    await waitFor(() => expect(calls("pile_show")).toHaveLength(1));
    expect(screen.getByText("Copy or drop an image, or press Q in a screenshot")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy" })).not.toBeInTheDocument();
    vi.useFakeTimers();
    await settle(20_000);
    expect(calls("pile_dismiss")).toEqual([]);

    change(pileOf(2, ["a"]));
    expect(screen.getByText("1 image")).toBeInTheDocument();
    change(pileOf(3, [], false, true));
    replies.pile_close = (): Promise<unknown> => Promise.resolve(pileOf(4, []));
    fireEvent.click(button("Close pile"));
    await settle();
    await settle(300);
    expect(calls("pile_close")).toHaveLength(1);
    expect(calls("pile_dismiss")).toHaveLength(1);
  });

  it("keeps the emptied pile open with Undo after the last image is removed", async () => {
    await openTray(["a"]);
    replies.pile_remove = (): Promise<unknown> => Promise.resolve(pileOf(2, [], true, true));
    replies.pile_undo_close = (): Promise<unknown> => Promise.resolve(pileOf(3, ["a"]));
    fireEvent.click(button("Remove image 1 of 1"));
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("1 image")).toBeInTheDocument();
    expect(calls("pile_dismiss")).toEqual([]);
  });

  it("enlarges at the clicked image, or at the newest", async () => {
    await openTray();
    fireEvent.click(button("Open image 2 of 3"));
    fireEvent.click(button("Enlarge pile"));
    expect(calls("pile_view")).toEqual([{ id: "b" }, { id: "c" }]);
  });

  it("removes one image and drags one into another app", async () => {
    await openTray();
    replies.pile_remove = (): Promise<unknown> => Promise.resolve(pileOf(2, ["a", "c"]));
    fireEvent.dragStart(button("Open image 1 of 3").firstElementChild ?? document.body);
    expect(calls("pile_drag")).toEqual([{ id: "a" }]);
    fireEvent.click(button("Remove image 2 of 3"));
    expect(calls("pile_remove")).toEqual([{ id: "b" }]);
    await waitFor(() => expect(within(screen.getByRole("list")).getAllByRole("button", { name: /^Open image/ })).toHaveLength(2));
  });

  it("moves with the mouse and the arrow keys, and remembers only where the user put it", async () => {
    await openTray();
    vi.useFakeTimers();
    act(() => tauri.moved?.({ payload: { x: 5, y: 6 } }));
    await settle(500);
    expect(window.localStorage.getItem("snaphub.pile.position.v1")).toBeNull();

    const grip = button("Move pile");
    fireEvent.pointerDown(grip, { button: 2 });
    expect(tauri.startDragging).not.toHaveBeenCalled();
    fireEvent.pointerDown(grip, { button: 0 });
    expect(tauri.startDragging).toHaveBeenCalledOnce();
    fireEvent.keyDown(grip, { key: "ArrowLeft", shiftKey: true });
    await settle();
    expect(tauri.setPosition).toHaveBeenCalledWith(new PhysicalPosition(-350, 200));

    act(() => tauri.moved?.({ payload: { x: -350, y: 200 } }));
    await settle(500);
    expect(JSON.parse(window.localStorage.getItem("snaphub.pile.position.v1") ?? "null")).toEqual({ x: -350, y: 200 });
  });

  it("opens where it was last put", async () => {
    window.localStorage.setItem("snaphub.pile.position.v1", JSON.stringify({ x: -900, y: 40 }));
    await openTray();
    expect(calls("pile_show")).toEqual([{ position: { x: -900, y: 40 }, reducedMotion: false }]);
  });
});
