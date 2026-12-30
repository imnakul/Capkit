/** What was dropped on the pile, from File Explorer or a browser. */

import { drawSvg, isSvg } from "./svgPicture";

export type DroppedImage = { name: string; read: () => Promise<Uint8Array> };
export type Dropped = {
  images: readonly DroppedImage[];
  /** The page gave only an address, which CapKit never downloads. */
  isLinkOnly: boolean;
};

/** The same limit as DROP_LIMIT in pile.rs, checked before the file is read. */
const sizeLimit = 100 * 1024 * 1024;
const dataSvg = /^data:image\/svg\+xml[;,]/i;
const dataImage = /^data:image\/([a-z0-9.+-]+);base64,(.+)$/is;

/** Checked while something hovers, when only the kinds of content are known. */
export function canDrop(types: readonly string[]): boolean {
  return ["Files", "text/html", "text/uri-list"].some((type) => types.includes(type));
}

/** Reads the drop at once: its contents are gone when the event is over. */
export function readDrop(data: DataTransfer): Dropped {
  const files = Array.from(data.files);
  if (files.length > 0) {
    return {
      images: files.map((file) => ({ name: file.name, read: () => readFile(file) })),
      isLinkOnly: false,
    };
  }
  const image = embeddedImage(data.getData("text/html")) ?? embeddedImage(data.getData("text/uri-list"));
  return image === null ? { images: [], isLinkOnly: true } : { images: [image], isLinkOnly: false };
}

async function readFile(file: File): Promise<Uint8Array> {
  if (file.size > sizeLimit) throw new Error(`${file.name} is larger than 100 MB`);
  if (isSvg(file.name, file.type)) return drawSvg(file, file.name);
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    // A folder, or a file that was moved or locked meanwhile.
    throw new Error(`${file.name} could not be read`);
  }
}

/** An image written into the page itself, as in search results. */
function embeddedImage(text: string): DroppedImage | null {
  // A parsed document runs no scripts and loads nothing.
  const source = text.startsWith("data:")
    ? text.trim()
    : new DOMParser().parseFromString(text, "text/html").querySelector("img")?.getAttribute("src") ?? "";
  // Often plain text instead of base64, so the browser reads it.
  if (dataSvg.test(source)) return { name: "Image.svg", read: () => drawSvg(source, "Image.svg") };
  const [, type, content] = dataImage.exec(source) ?? [];
  if (type === undefined || content === undefined) return null;
  return {
    name: `Image.${type}`,
    read: () => Promise.resolve(Uint8Array.from(atob(content), (character) => character.charCodeAt(0))),
  };
}
