import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newMockup } from "../domain/mockups";
import { mockupLibraryStorageKey } from "../domain/mockupSettings";
import type { MediaItem } from "../domain/showcase";
import {
  forgetMockup, openMockup, pickMockup, rememberMockup, reportMissingMockup, resetMockupLibrary, useMockupFile, useMockupLibrary,
} from "./mockupLibrary";

const dialog = vi.hoisted(() => ({ open: vi.fn<() => Promise<string | null>>() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: (): boolean => true }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);
const tauri = vi.hoisted(() => ({ importMediaFiles: vi.fn<(paths: readonly string[]) => Promise<readonly MediaItem[]>>() }));
vi.mock("./tauri", () => tauri);
const decoder = vi.hoisted(() => ({ decodeBackgroundImage: vi.fn<(url: string) => Promise<ImageBitmap>>() }));
vi.mock("./backgroundLibrary", () => decoder);

const item = (path: string): MediaItem => ({ path, fileName: "desk.png", sizeBytes: 1, modifiedAt: "2026-12-01T00:00:00.000Z", url: `asset://${path}` });
const desk = newMockup({ path: "D:/desk.png", name: "desk.png", width: 100, height: 50 }, null);

/** An image of 100 by 50 that is solid, or see-through in the middle. */
function stubCanvas(hole: boolean): void {
  vi.stubGlobal("OffscreenCanvas", class {
    constructor(readonly width: number, readonly height: number) {}
    getContext(): object {
      const pixels = new Uint8ClampedArray(this.width * this.height * 4).fill(255);
      if (hole) for (let y = 10; y < 40; y += 1) for (let x = 20; x < 80; x += 1) pixels[(y * this.width + x) * 4 + 3] = 0;
      return { drawImage: (): void => undefined, getImageData: (): object => ({ data: pixels }) };
    }
  });
}

beforeEach(() => {
  window.localStorage.clear();
  resetMockupLibrary();
  dialog.open.mockReset().mockResolvedValue("D:\\desk.png");
  tauri.importMediaFiles.mockReset().mockImplementation((paths) => Promise.resolve(paths.map(item)));
  decoder.decodeBackgroundImage.mockReset().mockImplementation(() => Promise.resolve({ width: 100, height: 50, close: vi.fn() }));
  stubCanvas(true);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("the list of mockups", () => {
  it("survives a restart and forgets only what is removed", () => {
    rememberMockup(desk);
    rememberMockup({ ...desk, path: "D:/phone.png" });
    resetMockupLibrary();
    const { result, rerender } = renderHook(() => useMockupLibrary());
    expect(result.current.map((entry) => entry.path)).toEqual(["D:/phone.png", "D:/desk.png"]);
    forgetMockup("D:/phone.png");
    rerender();
    expect(result.current).toEqual([desk]);
    expect(window.localStorage.getItem(mockupLibraryStorageKey)).not.toContain("phone");
  });
});

describe("opening a mockup", () => {
  it("asks for access once", async () => {
    await expect(Promise.all([openMockup("D:/desk.png"), openMockup("D:/desk.png")])).resolves.toEqual(["asset://D:/desk.png", "asset://D:/desk.png"]);
    expect(tauri.importMediaFiles).toHaveBeenCalledTimes(1);
  });

  it("says when the file is gone, and finds it again once it is chosen", async () => {
    tauri.importMediaFiles.mockResolvedValueOnce([]);
    const { result } = renderHook(() => useMockupFile("D:\\desk.png"));
    expect(result.current).toEqual({ status: "loading" });
    await waitFor(() => { expect(result.current).toEqual({ status: "missing" }); });
    await pickMockup();
    await waitFor(() => { expect(result.current).toEqual({ status: "ready", url: "asset://D:\\desk.png" }); });
  });

  it("marks a file that turned out not to be an image", async () => {
    const { result } = renderHook(() => useMockupFile("D:/desk.png"));
    await waitFor(() => { expect(result.current?.status).toBe("ready"); });
    reportMissingMockup("D:/desk.png");
    await waitFor(() => { expect(result.current?.status).toBe("missing"); });
  });
});

describe("choosing a mockup", () => {
  it("places the picture behind a see-through screen", async () => {
    const picked = await pickMockup();
    expect(picked).toMatchObject({ placed: true, mockup: { name: "desk.png", width: 100, height: 50, layer: "under" } });
    expect(picked?.mockup.corners[0].x).toBeCloseTo(0.2, 2);
    expect(picked?.mockup.corners[2].y).toBeCloseTo(0.8, 2);
  });

  it("asks for the corners of a solid picture, but not twice", async () => {
    stubCanvas(false);
    const first = await pickMockup();
    expect(first).toMatchObject({ placed: false, mockup: { layer: "over" } });
    rememberMockup({ ...desk, path: "D:\\desk.png", radius: 7 });
    await expect(pickMockup()).resolves.toMatchObject({ placed: true, mockup: { radius: 7 } });
  });

  it("keeps the corners when the file moved", async () => {
    stubCanvas(false);
    await expect(pickMockup({ ...desk, path: "C:/old/desk.png", radius: 9 })).resolves.toMatchObject({ placed: true, mockup: { path: "D:\\desk.png", radius: 9 } });
  });

  it("changes nothing when the dialog is dismissed or the file is not an image", async () => {
    dialog.open.mockResolvedValueOnce(null);
    await expect(pickMockup()).resolves.toBeNull();
    decoder.decodeBackgroundImage.mockRejectedValueOnce(new Error("not an image"));
    await expect(pickMockup()).rejects.toThrow("not an image");
    expect(window.localStorage.getItem(mockupLibraryStorageKey)).toBeNull();
  });
});
