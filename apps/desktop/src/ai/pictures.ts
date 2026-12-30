import type { AiContent } from "../domain/ai";
import type { Size } from "../domain/showcase";

/* Pictures for an AI app to look at. Small, because a large one only costs it time. */

export const previewEdge = 1280;
const quality = 0.82;

export function fitEdge(size: Size, edge: number): Size {
  const scale = Math.min(1, edge / Math.max(size.width, size.height));
  return { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) };
}

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (): void => {
      const { result } = reader;
      if (typeof result === "string") resolve(result.slice(result.indexOf(",") + 1));
      else reject(new Error("The picture could not be read"));
    };
    reader.onerror = (): void => reject(new Error("The picture could not be read"));
    reader.readAsDataURL(blob);
  });
}

export async function pictureContent(blob: Blob): Promise<AiContent> {
  return { type: "image", mimeType: blob.type, data: await base64(blob) };
}

export async function canvasContent(canvas: OffscreenCanvas): Promise<AiContent> {
  return pictureContent(await canvas.convertToBlob({ type: "image/jpeg", quality }));
}

export async function sourceContent(source: CanvasImageSource, size: Size): Promise<AiContent> {
  const fitted = fitEdge(size, previewEdge);
  const canvas = new OffscreenCanvas(fitted.width, fitted.height);
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("The picture could not be drawn");
  // JPEG has no transparency; without this it would turn black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, fitted.width, fitted.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, fitted.width, fitted.height);
  return canvasContent(canvas);
}

export async function blobContent(blob: Blob): Promise<AiContent> {
  const bitmap = await createImageBitmap(blob);
  try { return await sourceContent(bitmap, bitmap); }
  finally { bitmap.close(); }
}
