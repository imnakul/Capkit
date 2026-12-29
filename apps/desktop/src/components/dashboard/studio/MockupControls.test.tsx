import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newMockup } from "../../../domain/mockups";
import { mockupLibraryStorageKey, type MockupSettings } from "../../../domain/mockupSettings";
import { defaultFrameSettings, type FrameSettings, type MediaItem } from "../../../domain/showcase";
import { rememberMockup, resetMockupLibrary } from "../../../lib/mockupLibrary";
import { DeviceControls } from "./DeviceControls";

const dialog = vi.hoisted(() => ({ open: vi.fn<() => Promise<string | null>>() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: (): boolean => true }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);
const tauri = vi.hoisted(() => ({
  importMediaFiles: vi.fn<(paths: readonly string[]) => Promise<readonly MediaItem[]>>(),
  describeInvokeError: (_error: unknown, fallback: string): string => fallback,
}));
vi.mock("../../../lib/tauri", () => tauri);
const decoder = vi.hoisted(() => ({ decodeBackgroundImage: vi.fn<(url: string) => Promise<ImageBitmap>>() }));
vi.mock("../../../lib/backgroundLibrary", () => decoder);

const desk = newMockup({ path: "D:/desk.png", name: "desk.png", width: 100, height: 100 }, null);
const patches = vi.fn<(patch: Partial<FrameSettings>) => void>();

function Harness({ mockup = null }: { mockup?: MockupSettings | null }): React.JSX.Element {
  const [frame, setFrame] = useState<FrameSettings>({ ...defaultFrameSettings, frameEnabled: mockup !== null, mockup });
  return (
    <>
      <DeviceControls frame={frame} mediaSize={{ width: 1920, height: 1080 }} onPatchFrame={(patch) => { patches(patch); setFrame((current) => ({ ...current, ...patch })); }} />
      <pre data-testid="mockup">{JSON.stringify(frame.mockup)}</pre>
    </>
  );
}

const shown = (): MockupSettings | null => JSON.parse(screen.getByTestId("mockup").textContent) as MockupSettings | null;
const click = (name: string): void => { fireEvent.click(screen.getByRole("button", { name })); };
const corner = (name: string): HTMLElement => screen.getByRole("button", { name: new RegExp(`^${name} corner`) });

async function open(mockup: MockupSettings | null): Promise<void> {
  render(<Harness mockup={mockup} />);
  await act(() => Promise.resolve());
}

async function openCorners(): Promise<void> {
  await open(desk);
  click("Place the screen corners");
}

beforeEach(() => {
  window.localStorage.clear();
  resetMockupLibrary();
  patches.mockClear();
  dialog.open.mockReset().mockResolvedValue("D:/desk.png");
  tauri.importMediaFiles.mockReset().mockImplementation((paths) => Promise.resolve(paths.map((path) => (
    { path, fileName: "desk.png", sizeBytes: 1, modifiedAt: "2026-12-01T00:00:00.000Z", url: `asset://${path}` }
  ))));
  decoder.decodeBackgroundImage.mockReset().mockImplementation(() => Promise.resolve({ width: 100, height: 100, close: vi.fn() }));
  vi.stubGlobal("OffscreenCanvas", class {
    constructor(readonly width: number, readonly height: number) {}
    getContext(): object {
      const data = new Uint8ClampedArray(this.width * this.height * 4).fill(255);
      return { drawImage: (): void => undefined, getImageData: (): object => ({ data }) };
    }
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("MockupControls", () => {
  it("adds an image, uses it and asks where its screen is", async () => {
    await open(null);
    click("Add a mockup image from this computer");
    const dialogBox = await screen.findByRole("dialog", { name: "Place the screen corners" });
    expect(dialogBox).toBeVisible();
    expect(shown()).toMatchObject({ path: "D:/desk.png", layer: "over" });
    expect(screen.getByRole("button", { name: "Use the mockup desk.png" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Use no device" })).toHaveAttribute("aria-pressed", "false");
    expect(window.localStorage.getItem(mockupLibraryStorageKey)).toContain("desk.png");
  });

  it("explains a file that is not an image and changes nothing", async () => {
    decoder.decodeBackgroundImage.mockRejectedValue(new Error("not an image"));
    await open(null);
    click("Add a mockup image from this computer");
    expect(await screen.findByText("That image could not be opened.")).toBeVisible();
    expect(shown()).toBeNull();
    expect(screen.getByRole("button", { name: "Add a mockup image from this computer" })).toBeEnabled();
  });

  it("steps aside for a drawn device, and comes back from the list", async () => {
    act(() => { rememberMockup(desk); });
    await open(desk);
    click("Use the Phone device");
    expect(shown()).toBeNull();
    click("Use the mockup desk.png");
    expect(shown()).toEqual(desk);
    click("Remove desk.png from your mockups");
    expect(shown()).toBeNull();
    expect(screen.queryByRole("button", { name: "Use the mockup desk.png" })).toBeNull();
  });

  it("lets the user choose how a wide picture sits on a square screen", async () => {
    await open(desk);
    expect(screen.getByText(/^Cuts 44% off the sides$/)).toBeVisible();
    fireEvent.change(screen.getByRole("slider", { name: "Keep, left to right" }), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("radio", { name: "Stretch" }));
    fireEvent.click(screen.getByRole("radio", { name: "Behind" }));
    fireEvent.change(screen.getByRole("slider", { name: "Screen corner rounding" }), { target: { value: "12" } });
    expect(shown()).toMatchObject({ focusX: 80, fit: "stretch", layer: "under", radius: 12 });
    expect(screen.queryByRole("slider", { name: "Keep, left to right" })).toBeNull();
  });

  it("offers to choose a missing file again and keeps its corners", async () => {
    tauri.importMediaFiles.mockResolvedValueOnce([]);
    const placed: MockupSettings = { ...desk, path: "C:/old/desk.png", radius: 9 };
    await open(placed);
    expect(await screen.findByText(/This mockup can’t be opened/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Place the screen corners" })).toBeDisabled();
    click("Choose it again");
    expect(await screen.findByRole("button", { name: "Place the screen corners" })).toBeInTheDocument();
    await vi.waitFor(() => { expect(shown()).toMatchObject({ path: "D:/desk.png", radius: 9 }); });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("placing the corners", () => {
  it("moves a corner with the arrow keys and saves once", async () => {
    await openCorners();
    expect(corner("Top left")).toHaveFocus();
    fireEvent.keyDown(corner("Top left"), { key: "ArrowRight", shiftKey: true });
    fireEvent.keyDown(corner("Top left"), { key: "ArrowDown" });
    expect(patches).not.toHaveBeenCalled();
    click("Done");
    expect(patches).toHaveBeenCalledTimes(1);
    expect(shown()?.corners[0].x).toBeCloseTo(0.22, 5);
    expect(shown()?.corners[0].y).toBeCloseTo(0.202, 5);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("drags a corner from where it was grabbed and never lets the sides cross", async () => {
    await openCorners();
    const box = within(screen.getByRole("dialog")).getByRole("img", { name: "Mockup desk.png" }).parentElement;
    if (box === null) throw new Error("The image needs a box");
    vi.spyOn(box, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 200));
    const handle = corner("Top left");
    fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 44, clientY: 40 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 64, clientY: 60 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 190, clientY: 190 });
    fireEvent.pointerUp(handle, { pointerId: 1 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 10, clientY: 10 });
    click("Done");
    expect(shown()?.corners[0].x).toBeCloseTo(0.3, 5);
    expect(shown()?.corners[0].y).toBeCloseTo(0.3, 5);
  });

  it("leaves everything as it was on Escape, and keeps keys from the page behind", async () => {
    await openCorners();
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    fireEvent.keyDown(corner("Top left"), { key: "ArrowRight" });
    fireEvent.keyDown(corner("Top left"), { key: "Escape" });
    window.removeEventListener("keydown", behind);
    expect(behind).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(shown()).toEqual(desk);
    expect(screen.getByRole("button", { name: "Place the screen corners" })).toBeInTheDocument();
  });

  it("keeps the keyboard inside when empty space is clicked", async () => {
    await openCorners();
    const dialog = screen.getByRole("dialog");
    const backdrop = dialog.parentElement;
    if (backdrop === null) throw new Error("The dialog needs a backdrop");
    expect(fireEvent.mouseDown(backdrop)).toBe(false);
    dialog.focus();
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "Done" })).toHaveFocus();
  });

  it("turns the picture, resets, and says when there is no see-through screen", async () => {
    await openCorners();
    click("Turn the picture");
    expect(corner("Top left")).toHaveAccessibleName("Top left corner, 80% across, 20% down");
    click("Reset");
    expect(corner("Top left")).toHaveAccessibleName("Top left corner, 20% across, 20% down");
    click("Find the screen");
    expect(await screen.findByText("No see-through screen in this image. Drag the corners instead.")).toBeVisible();
  });
});
