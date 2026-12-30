import { describe, expect, it, vi } from "vitest";
import { canDrop, readDrop } from "./pileDrop";
import { drawSvg } from "./svgPicture";

vi.mock("./svgPicture", async (original) => ({
  ...(await original<typeof import("./svgPicture")>()),
  drawSvg: vi.fn(() => Promise.resolve(new Uint8Array([9]))),
}));

function transfer(files: readonly File[], data: Record<string, string> = {}): DataTransfer {
  const stand = { files, getData: (type: string): string => data[type] ?? "" };
  // jsdom has no DataTransfer; readDrop uses only these two members.
  return stand as unknown as DataTransfer;
}

describe("pileDrop", () => {
  it("takes files and browser images, not plain text", () => {
    expect(canDrop(["Files"])).toBe(true);
    expect(canDrop(["text/plain", "text/html"])).toBe(true);
    expect(canDrop(["text/plain"])).toBe(false);
  });

  it("prefers the file a browser sends along with its link", async () => {
    const dropped = readDrop(transfer([new File(["ab"], "cat.png")], { "text/html": '<img src="https://example.com/cat.png">' }));
    expect(dropped.isLinkOnly).toBe(false);
    expect(dropped.images.map(({ name }) => name)).toEqual(["cat.png"]);
    expect(await dropped.images[0]?.read()).toEqual(new Uint8Array([97, 98]));
  });

  it("reads an image written into the page", async () => {
    const dropped = readDrop(transfer([], { "text/html": '<p><img src="data:image/png;base64,AQID"></p>' }));
    expect(dropped.images[0]?.name).toBe("Image.png");
    expect(await dropped.images[0]?.read()).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("draws a dropped SVG file", async () => {
    const file = new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" });
    expect(await readDrop(transfer([file])).images[0]?.read()).toEqual(new Uint8Array([9]));
    expect(drawSvg).toHaveBeenLastCalledWith(file, "logo.svg");
  });

  it.each(["data:image/svg+xml;utf8,%3Csvg/%3E", "data:image/svg+xml;base64,PHN2Zy8+"])("draws an SVG written into the page: %s", async (source) => {
    const [image] = readDrop(transfer([], { "text/html": `<img src="${source}">` })).images;
    expect(image?.name).toBe("Image.svg");
    expect(await image?.read()).toEqual(new Uint8Array([9]));
    expect(drawSvg).toHaveBeenLastCalledWith(source, "Image.svg");
  });

  it("never follows a link", () => {
    expect(readDrop(transfer([], { "text/html": '<img src="https://example.com/cat.png">' }))).toEqual({ images: [], isLinkOnly: true });
  });

  it("refuses a file over the limit without reading it", async () => {
    const file = new File(["a"], "huge.png");
    Object.defineProperty(file, "size", { value: 101 * 1024 * 1024 });
    await expect(readDrop(transfer([file])).images[0]?.read()).rejects.toThrow("huge.png is larger than 100 MB");
  });
});
