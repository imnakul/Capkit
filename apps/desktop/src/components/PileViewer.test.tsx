import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Pile } from "../lib/pileTauri";
import { PileViewer } from "./PileViewer";

type Handler = (event: { payload: unknown }) => void;
const tauri = vi.hoisted(() => ({
  invoke: vi.fn<(command: string) => Promise<unknown>>(),
  changed: null as Handler | null,
}));

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (path: string): string => `asset://${path}`,
  invoke: tauri.invoke,
  isTauri: (): boolean => true,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (_name: string, handler: Handler): Promise<() => void> => {
    tauri.changed = handler;
    return Promise.resolve(() => undefined);
  },
}));

function pileOf(revision: number, ids: readonly string[]): Pile {
  return {
    revision,
    canUndo: false,
    open: true,
    items: ids.map((id) => ({ id, path: `${id}.png`, previewPath: `${id}-small.png`, width: 800, height: 600 })),
  };
}
const count = (command: string): number => tauri.invoke.mock.calls.filter(([name]) => name === command).length;
async function openViewer(id: string): Promise<HTMLElement> {
  render(<PileViewer imageId={id} />);
  await waitFor(() => expect(count("pile_view_show")).toBe(1));
  const dialog = await screen.findByRole("dialog", { name: "Pile image" });
  await waitFor(() => expect(dialog).toHaveClass("opacity-100"));
  return dialog;
}

describe("PileViewer", () => {
  beforeEach(() => {
    tauri.invoke.mockReset().mockImplementation((command) =>
      Promise.resolve(command === "pile_view_open" ? { glass: true, pile: pileOf(1, ["a", "b", "c"]) } : null));
    Object.defineProperty(HTMLImageElement.prototype, "decode", { configurable: true, value: () => Promise.resolve() });
  });
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
  });

  it("shows the full image and moves through the pile without wrapping", async () => {
    await openViewer("b");
    expect(screen.getByRole("img", { name: "Pile image 2 of 3" })).toHaveAttribute("src", "asset://b.png");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next image" })).toBeDisabled();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous image" }));
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
  });

  it.each<[string, (dialog: HTMLElement) => void]>([
    ["Escape", (): void => { fireEvent.keyDown(window, { key: "Escape" }); }],
    ["a click beside the image", (dialog): void => { fireEvent.click(dialog); }],
    ["the close button", (): void => { fireEvent.click(screen.getByRole("button", { name: "Close" })); }],
    ["another window taking focus", (): void => { fireEvent.blur(window); }],
    ["its image leaving the pile", (): void => { act(() => tauri.changed?.({ payload: pileOf(2, ["b"]) })); }],
  ])("closes once on %s", async (_name, leave) => {
    const dialog = await openViewer("a");
    fireEvent.click(screen.getByRole("img"));
    leave(dialog);
    leave(dialog);
    await waitFor(() => expect(count("pile_view_close")).toBe(1));
  });

  it("says so when the image can't be shown, and still closes", async () => {
    await openViewer("a");
    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByRole("alert")).toHaveTextContent("This image can't be shown");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(count("pile_view_close")).toBe(1));
  });
});
