import type { CursorPoint, CursorTrack } from "../domain/cursorTrack";
import { cursorAt, smoothCursorPath, toPoints } from "../domain/cursorTrack";
import type { Size } from "../domain/showcase";
import type { VideoScene } from "../domain/videoScene";
import { keystrokeEntries, type KeystrokeEntry } from "../domain/keystrokes";
import { clusterClicks, generateZoomKeyframes, mergeKeyframes, typingClusters, type ZoomKeyframe } from "../domain/zoomKeyframes";

export type ExportFormat = "mp4" | "gif";

/** Key and click labels for a composition, empty when the overlay is off. */
export function keystrokeEntriesFor(scene: VideoScene, track: CursorTrack | null): readonly KeystrokeEntry[] {
  if (track === null || !scene.keystrokes.show) return [];
  return keystrokeEntries(track.keys, track.events, scene.keystrokes);
}

function pointerLookup(track: CursorTrack): (time: number) => { x: number; y: number } | null {
  const points = toPoints(track);
  return (time) => cursorAt(points, time);
}

/** Zoom keyframes for a composition, auto-generated then overridden by manual ones. */
export function keyframesFor(scene: VideoScene, track: CursorTrack | null, media: Size): readonly ZoomKeyframe[] {
  if (!scene.zoom.enabled) return scene.zoom.manual;
  const events = (track?.events ?? []).filter((event) => event.x >= 0 && event.y >= 0 && event.x < media.width && event.y < media.height);
  const typing =
    track !== null && scene.zoom.followTyping && track.keys.length > 0
      ? typingClusters(track.keys, events, pointerLookup(track))
      : [];
  const clusters = [...clusterClicks(events), ...typing].sort((left, right) => left.start - right.start);
  const auto = generateZoomKeyframes(clusters, media, {
    scale: scene.zoom.scale,
    leadSeconds: scene.zoom.leadSeconds,
    holdSeconds: scene.zoom.holdSeconds,
    bridgeSeconds: scene.zoom.bridgeSeconds,
    transitionSeconds: scene.zoom.transitionSeconds,
  });
  return mergeKeyframes(auto, scene.zoom.manual);
}

/** The smoothed pointer path, ready to sample per frame. */
export function smoothedCursor(
  track: CursorTrack | null,
  scene: VideoScene,
): readonly CursorPoint[] {
  if (track === null || !scene.cursor.show) return [];
  return smoothCursorPath(toPoints(track), {
    fps: 60,
    alpha: Math.max(0.05, 1 - scene.cursor.smoothing / 100),
  });
}

/** True when this build can encode video in the WebView. */
export async function canEncodeVideo(): Promise<boolean> {
  if (typeof VideoEncoder === "undefined") return false;
  try {
    const support = await VideoEncoder.isConfigSupported({
      codec: "avc1.640028",
      width: 1280,
      height: 720,
      bitrate: 8_000_000,
    });
    return support.supported === true;
  } catch {
    return false;
  }
}

/** Seeks to a decoded frame and can be cancelled during export. */
function seek(video: HTMLVideoElement, requested: number, signal?: AbortSignal): Promise<void> {
  const time = Number.isFinite(video.duration) ? Math.min(requested, video.duration) : requested;
  if (signal?.aborted === true) return Promise.reject(new DOMException("Export cancelled", "AbortError"));
  if (video.readyState >= 2 && !video.seeking && Math.abs(video.currentTime - time) < 0.0001) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", done);
      video.removeEventListener("error", failed);
      signal?.removeEventListener("abort", aborted);
    };
    const done = (): void => { cleanup(); resolve(); };
    const failed = (): void => { cleanup(); reject(new Error("Could not seek to the next video frame")); };
    const aborted = (): void => { cleanup(); reject(new DOMException("Export cancelled", "AbortError")); };
    const timer = window.setTimeout(failed, 15_000);
    video.addEventListener("seeked", done, { once: true });
    video.addEventListener("error", failed, { once: true });
    signal?.addEventListener("abort", aborted, { once: true });
    video.currentTime = time;
  });
}

export async function seekAll(
  request: { readonly video: HTMLVideoElement; readonly camera: HTMLVideoElement | null },
  time: number,
  signal?: AbortSignal,
): Promise<void> {
  await seek(request.video, time, signal);
  if (request.camera !== null) await seek(request.camera, time, signal);
}

/* -------------------------------------------------------------------------- */
/* GIF writing                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * A minimal GIF89a writer with LZW compression.
 *
 * Written rather than pulled in: the encoder is about 120 lines and the
 * alternatives are an order of magnitude larger than the whole recorder.
 */
export class GifEncoder {
  private readonly parts: Uint8Array[] = [];
  private wroteHeader = false;

  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly output?: (bytes: Uint8Array) => void,
  ) {}

  private append(bytes: Uint8Array): void {
    if (this.output === undefined) this.parts.push(bytes);
    else this.output(bytes);
  }

  addFrame(image: ImageData, delayCentiseconds: number): void {
    const { palette, indices } = quantize(image, this.width, this.height);

    if (!this.wroteHeader) {
      this.append(header(this.width, this.height));
      this.append(applicationExtension());
      this.wroteHeader = true;
    }
    this.append(graphicControl(delayCentiseconds));
    this.append(imageDescriptor(this.width, this.height, palette));
    this.append(lzwCompress(indices, 8));
  }

  finish(): Blob {
    this.append(new Uint8Array([0x3b]));
    return new Blob(this.parts as BlobPart[], { type: "image/gif" });
  }
}

/** Median-cut is overkill for screen content; a fixed 6·7·6 cube reads clean. */
function quantize(image: ImageData, width: number, height: number): { palette: Uint8Array; indices: Uint8Array } {
  const palette = new Uint8Array(256 * 3);
  let entry = 0;
  for (let r = 0; r < 6; r += 1) {
    for (let g = 0; g < 7; g += 1) {
      for (let b = 0; b < 6; b += 1) {
        palette[entry * 3] = Math.round((r * 255) / 5);
        palette[entry * 3 + 1] = Math.round((g * 255) / 6);
        palette[entry * 3 + 2] = Math.round((b * 255) / 5);
        entry += 1;
      }
    }
  }
  // Remaining slots become a grey ramp, which matters for UI screenshots.
  for (let index = entry; index < 256; index += 1) {
    const value = Math.round(((index - entry) * 255) / Math.max(1, 255 - entry));
    palette[index * 3] = value;
    palette[index * 3 + 1] = value;
    palette[index * 3 + 2] = value;
  }

  const data = image.data;
  const indices = new Uint8Array(width * height);
  for (let pixel = 0; pixel < indices.length; pixel += 1) {
    const offset = pixel * 4;
    const r = data[offset] ?? 0;
    const g = data[offset + 1] ?? 0;
    const b = data[offset + 2] ?? 0;
    const ri = Math.round((r / 255) * 5);
    const gi = Math.round((g / 255) * 6);
    const bi = Math.round((b / 255) * 5);
    indices[pixel] = ri * 42 + gi * 6 + bi;
  }
  return { palette, indices };
}

function header(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(13);
  bytes.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  bytes[6] = width & 0xff;
  bytes[7] = (width >> 8) & 0xff;
  bytes[8] = height & 0xff;
  bytes[9] = (height >> 8) & 0xff;
  bytes[10] = 0x00;
  bytes[11] = 0x00;
  bytes[12] = 0x00;
  return bytes;
}

/** NETSCAPE2.0 loop block, without which the animation plays once. */
function applicationExtension(): Uint8Array {
  return new Uint8Array([
    0x21, 0xff, 0x0b, 0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30, 0x03, 0x01, 0x00, 0x00, 0x00,
  ]);
}

function graphicControl(delay: number): Uint8Array {
  return new Uint8Array([0x21, 0xf9, 0x04, 0x04, delay & 0xff, (delay >> 8) & 0xff, 0x00, 0x00]);
}

function imageDescriptor(width: number, height: number, palette: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(10 + palette.length);
  bytes[0] = 0x2c;
  bytes[5] = width & 0xff;
  bytes[6] = (width >> 8) & 0xff;
  bytes[7] = height & 0xff;
  bytes[8] = (height >> 8) & 0xff;
  // Local colour table, 256 entries.
  bytes[9] = 0x87;
  bytes.set(palette, 10);
  return bytes;
}

function lzwCompress(indices: Uint8Array, minimumCodeSize: number): Uint8Array {
  const clearCode = 1 << minimumCodeSize;
  const endCode = clearCode + 1;
  let codeSize = minimumCodeSize + 1;
  let next = endCode + 1;
  let dictionary = new Map<string, number>();

  const out: number[] = [minimumCodeSize];
  const block: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;

  const flushBlock = (): void => {
    while (block.length > 0) {
      const chunk = block.splice(0, 255);
      out.push(chunk.length, ...chunk);
    }
  };
  const write = (code: number): void => {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      block.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
      if (block.length >= 255) {
        out.push(255, ...block.splice(0, 255));
      }
    }
  };

  write(clearCode);
  let previous = String(indices[0] ?? 0);
  for (let index = 1; index < indices.length; index += 1) {
    const key = `${previous},${String(indices[index] ?? 0)}`;
    const existing = dictionary.get(key);
    if (existing !== undefined) {
      previous = key;
      continue;
    }
    write(codeFor(previous, dictionary, clearCode));
    dictionary.set(key, next);
    next += 1;
    if (next > (1 << codeSize) && codeSize < 12) codeSize += 1;
    if (next >= 4096) {
      write(clearCode);
      dictionary = new Map<string, number>();
      next = endCode + 1;
      codeSize = minimumCodeSize + 1;
    }
    previous = String(indices[index] ?? 0);
  }
  write(codeFor(previous, dictionary, clearCode));
  write(endCode);
  if (bitCount > 0) block.push(bitBuffer & 0xff);
  flushBlock();
  out.push(0);
  return new Uint8Array(out);
}

function codeFor(sequence: string, dictionary: Map<string, number>, clearCode: number): number {
  const known = dictionary.get(sequence);
  if (known !== undefined) return known;
  const single = Number(sequence.split(",").at(-1) ?? 0);
  return Number.isFinite(single) ? single : clearCode;
}
