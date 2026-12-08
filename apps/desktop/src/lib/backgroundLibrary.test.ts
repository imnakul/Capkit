import { afterEach, describe, expect, it, vi } from "vitest";
import { showcaseLibraryStorageKey } from "../domain/showcase";
import { BACKGROUND_MAX_EDGE, decodeBackgroundImage, rememberBackgroundImage } from "./backgroundLibrary";

type FakeBitmap = { width: number; height: number; close: ReturnType<typeof vi.fn> };

function fakeBitmap(width: number, height: number): FakeBitmap {
  return { width, height, close: vi.fn() };
}

describe("rememberBackgroundImage", () => {
  afterEach(() => window.localStorage.clear());

  it("puts the newest image first without duplicates and keeps folders", () => {
    window.localStorage.setItem(showcaseLibraryStorageKey, JSON.stringify({ folders: ["D:/Wallpapers"], images: ["D:/a.jpg", "D:/b.jpg"] }));
    rememberBackgroundImage(window.localStorage, "D:/b.jpg");
    expect(JSON.parse(window.localStorage.getItem(showcaseLibraryStorageKey) ?? "null")).toEqual({ folders: ["D:/Wallpapers"], images: ["D:/b.jpg", "D:/a.jpg"] });
  });

  it("starts a fresh library when the stored one is unreadable", () => {
    window.localStorage.setItem(showcaseLibraryStorageKey, "{broken");
    rememberBackgroundImage(window.localStorage, "D:/a.jpg");
    expect(JSON.parse(window.localStorage.getItem(showcaseLibraryStorageKey) ?? "null")).toEqual({ folders: [], images: ["D:/a.jpg"] });
  });
});

describe("decodeBackgroundImage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps an image that already fits", async () => {
    const source = fakeBitmap(1920, 1080);
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(new Blob(["x"])))));
    vi.stubGlobal("createImageBitmap", vi.fn(() => Promise.resolve(source)));
    await expect(decodeBackgroundImage("asset://a.jpg")).resolves.toBe(source);
    expect(source.close).not.toHaveBeenCalled();
  });

  it("downscales an oversized photo once and frees the original", async () => {
    const source = fakeBitmap(7680, 4320);
    const scaled = fakeBitmap(BACKGROUND_MAX_EDGE, 2160);
    const create = vi.fn().mockResolvedValueOnce(source).mockResolvedValueOnce(scaled);
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(new Blob(["x"])))));
    vi.stubGlobal("createImageBitmap", create);
    await expect(decodeBackgroundImage("asset://a.jpg")).resolves.toBe(scaled);
    expect(create).toHaveBeenLastCalledWith(source, { resizeWidth: BACKGROUND_MAX_EDGE, resizeHeight: 2160, resizeQuality: "high" });
    expect(source.close).toHaveBeenCalled();
  });

  it("fails when the file cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(null, { status: 404 }))));
    await expect(decodeBackgroundImage("asset://gone.jpg")).rejects.toThrow("404");
  });
});
