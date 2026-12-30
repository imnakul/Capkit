/** Draws SVGs, which are instructions rather than pixels, so CapKit can treat them like any image. */

/** Small icons are drawn at least this large, because an SVG stays sharp at any size. */
const smallestSide = 2048;
/** Past this, some apps refuse to open the picture. */
const largestSide = 8192;

export function isSvg(name: string, type = ""): boolean {
  return type === "image/svg+xml" || name.toLowerCase().endsWith(".svg");
}

/** Drawn as an image, an SVG runs no scripts and loads nothing from outside. */
async function paint(svg: Blob | string): Promise<HTMLCanvasElement> {
  const picture = new Image();
  picture.src = typeof svg === "string" ? svg : await dataUrl(svg);
  await picture.decode();
  const { naturalWidth, naturalHeight } = picture;
  if (naturalWidth === 0 || naturalHeight === 0) throw new Error("The drawing has no size");
  const longest = Math.max(naturalWidth, naturalHeight);
  const scale = Math.min(Math.max(longest, smallestSide), largestSide) / longest;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("There is nothing to draw on");
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The SVG as a PNG. */
export async function drawSvg(svg: Blob | string, name: string): Promise<Uint8Array> {
  try {
    const canvas = await paint(svg);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (png === null) throw new Error("The drawing could not be stored");
    return new Uint8Array(await png.arrayBuffer());
  } catch (reason: unknown) {
    throw new Error(`CapKit can't open ${name} as an image`, { cause: reason });
  }
}

/** Any picture as pixels. `createImageBitmap` can't read SVG files itself, so those are drawn first. */
export async function pictureBitmap(file: Blob, url: string): Promise<ImageBitmap> {
  return createImageBitmap(isSvg(url, file.type) ? await paint(file) : file);
}

/** Tauri serves a file as an SVG only when its name ends in small letters. Windows opens the same file either way. */
export function svgPath(path: string): string {
  return isSvg(path) ? `${path.slice(0, -4)}.svg` : path;
}

/** Not an object URL: with one, Chromium won't give back drawings that contain web content. */
function dataUrl(svg: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (): void => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("The file has no text"));
    };
    reader.onerror = (): void => reject(reader.error ?? new Error("The file could not be read"));
    reader.readAsDataURL(svg.slice(0, svg.size, "image/svg+xml"));
  });
}
