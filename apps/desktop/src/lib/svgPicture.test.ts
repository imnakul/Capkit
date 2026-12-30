import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { drawSvg, isSvg, pictureBitmap, svgPath } from "./svgPicture";

const drawImage = vi.fn();
let size = { width: 24, height: 12 };
let sources: string[] = [];
let canvases: HTMLCanvasElement[] = [];

describe("svgPicture", () => {
  beforeEach(() => {
    drawImage.mockReset();
    size = { width: 24, height: 12 };
    sources = [];
    canvases = [];
    vi.stubGlobal("Image", class {
      src = "";
      get naturalWidth(): number { return size.width; }
      get naturalHeight(): number { return size.height; }
      decode(): Promise<void> {
        sources.push(this.src);
        return this.src.includes("broken") ? Promise.reject(new Error("bad")) : Promise.resolve();
      }
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      canvases.push(this);
      // Only drawImage is used.
      return { drawImage } as unknown as null;
    });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob([new Uint8Array([7])])));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("knows an SVG by its name or its type", () => {
    expect(isSvg("Logo.SVG")).toBe(true);
    expect(isSvg("logo", "image/svg+xml")).toBe(true);
    expect(isSvg("logo.svg.png", "image/png")).toBe(false);
  });

  it.each([
    [24, 12, 2048, 1024],
    [4000, 3000, 4000, 3000],
    [100, 16_384, 50, 8192],
  ])("draws %i×%i at %i×%i", async (width, height, drawnWidth, drawnHeight) => {
    size = { width, height };
    expect(await drawSvg("data:image/svg+xml,x", "logo.svg")).toEqual(new Uint8Array([7]));
    expect([canvases[0]?.width, canvases[0]?.height]).toEqual([drawnWidth, drawnHeight]);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, drawnWidth, drawnHeight);
  });

  it("reads a file as an SVG whatever its type says", async () => {
    await drawSvg(new Blob(["<svg/>"], { type: "text/plain" }), "logo.svg");
    expect(sources).toEqual([`data:image/svg+xml;base64,${btoa("<svg/>")}`]);
  });

  it("draws an SVG before decoding it and leaves other pictures alone", async () => {
    const decode = vi.fn(() => Promise.resolve({}));
    vi.stubGlobal("createImageBitmap", decode);
    await pictureBitmap(new Blob(["<svg/>"], { type: "image/svg+xml" }), "blob:1");
    await pictureBitmap(new Blob(["<svg/>"], { type: "text/html" }), "http://asset.localhost/Logo.SVG");
    expect(decode.mock.calls).toEqual([[canvases[0]], [canvases[1]]]);
    const photo = new Blob(["x"], { type: "image/png" });
    await pictureBitmap(photo, "http://asset.localhost/photo.png");
    expect(decode).toHaveBeenLastCalledWith(photo);
    expect(canvases).toHaveLength(2);
  });

  it("asks for SVG files in small letters", () => {
    expect(svgPath("D:/Art/Logo.SVG")).toBe("D:/Art/Logo.svg");
    expect(svgPath("D:/Art/Photo.PNG")).toBe("D:/Art/Photo.PNG");
  });

  it("names the file it can't draw", async () => {
    await expect(drawSvg("data:image/svg+xml,broken", "logo.svg")).rejects.toThrow("CapKit can't open logo.svg as an image");
    size = { width: 0, height: 0 };
    await expect(drawSvg("data:image/svg+xml,x", "empty.svg")).rejects.toThrow("empty.svg");
  });
});
