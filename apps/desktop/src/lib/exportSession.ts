import { invoke } from "@tauri-apps/api/core";
import { Muxer, StreamTarget } from "mp4-muxer";
import { z } from "zod";
import type { Size } from "../domain/showcase";
import { retryBitrate, type EncodePlan } from "./exportSize";
import { GifEncoder, type ExportFormat } from "./videoExport";

/* Writes the frames of Studio and Motion to a file, through a temporary file that Rust renames at the end. */

const CHUNK = 1024 * 1024;
const MAX_PENDING = 8 * CHUNK;

function exportError(error: unknown): Error {
  return error instanceof Error ? error : new Error(typeof error === "string" ? error : "The export could not be written");
}

class FileQueue {
  private pending: Promise<void> = Promise.resolve();
  private bytes = 0;
  private failure: Error | null = null;

  constructor(private readonly id: string) {}

  append(bytes: Uint8Array, position: number): void {
    if (this.failure !== null) return;
    if (bytes.length > MAX_PENDING - this.bytes) {
      this.failure = new Error("The export file writer could not keep up");
      return;
    }
    for (let offset = 0; offset < bytes.length; offset += CHUNK) {
      const chunk = bytes.slice(offset, offset + CHUNK);
      this.bytes += chunk.length;
      this.pending = this.pending
        .then(async () => {
          if (this.failure !== null) return;
          await invoke("write_studio_export", chunk, {
            headers: { "x-capkit-export": this.id, "x-capkit-position": String(position + offset) },
          });
        })
        .catch((error: unknown) => { this.failure = exportError(error); })
        .finally(() => { this.bytes -= chunk.length; });
    }
  }

  async drain(): Promise<void> {
    await this.pending;
    if (this.failure !== null) throw this.failure;
  }
}

type FrameWriter = { add: (canvas: OffscreenCanvas, index: number) => void; ready: () => Promise<void>; finish: () => Promise<void>; close: () => void };

function gifWriter(plan: EncodePlan, queue: FileQueue): FrameWriter {
  let offset = 0;
  const encoder = new GifEncoder(plan.width, plan.height, (bytes) => {
    queue.append(bytes, offset);
    offset += bytes.length;
  });
  return {
    add: (canvas): void => {
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("GIF export could not read the preview");
      encoder.addFrame(context.getImageData(0, 0, plan.width, plan.height), Math.round(100 / plan.fps));
    },
    ready: (): Promise<void> => queue.drain(),
    finish: async (): Promise<void> => { encoder.finish(); await queue.drain(); },
    close: (): void => undefined,
  };
}

function mp4Writer(plan: EncodePlan, queue: FileQueue): FrameWriter {
  const target = new StreamTarget({ onData: (bytes, position): void => queue.append(bytes, position), chunked: true, chunkSize: CHUNK });
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: plan.width, height: plan.height, frameRate: plan.fps },
    fastStart: false,
  });
  let failure: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, metadata): void => {
      try { muxer.addVideoChunk(chunk, metadata); }
      catch (error: unknown) { failure = exportError(error); }
    },
    error: (error): void => { failure = error; },
  });
  try {
    encoder.configure({
      codec: "avc1.640034",
      width: plan.width,
      height: plan.height,
      framerate: plan.fps,
      bitrate: plan.bitrate,
      bitrateMode: "variable",
      hardwareAcceleration: "prefer-hardware",
    });
  } catch (error: unknown) {
    encoder.close();
    throw error;
  }
  return {
    add: (canvas, index): void => {
      if (failure !== null) throw failure;
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(index * 1e6 / plan.fps),
        duration: Math.round((index + 1) * 1e6 / plan.fps) - Math.round(index * 1e6 / plan.fps),
      });
      try { encoder.encode(frame, { keyFrame: index % Math.max(1, Math.round(plan.fps * 2)) === 0 }); }
      finally { frame.close(); }
    },
    ready: async (): Promise<void> => {
      if (encoder.encodeQueueSize >= 8) await encoder.flush();
      await queue.drain();
      if (failure !== null) throw failure;
    },
    finish: async (): Promise<void> => {
      await encoder.flush();
      if (failure !== null) throw failure;
      muxer.finalize();
      await queue.drain();
    },
    close: (): void => { if (encoder.state !== "closed") encoder.close(); },
  };
}

/** Draws one export. It is opened again when the file has to be written twice. */
export type FilmPainter = {
  readonly frame: (context: OffscreenCanvasRenderingContext2D, time: number) => Promise<void>;
  readonly close: () => void;
};

/** `size` within `edge`, in the even numbers a video encoder needs. */
export function evenSize(size: Size, edge: number): Size {
  const scale = Math.min(1, edge / Math.max(size.width, size.height));
  const even = (value: number): number => Math.max(2, 2 * Math.round(value * scale / 2));
  return { width: even(size.width), height: even(size.height) };
}

/** Draws single frames of a film, then closes it. */
export async function paintFrames(painter: FilmPainter, times: readonly number[], size: Size): Promise<readonly OffscreenCanvas[]> {
  try {
    const canvases: OffscreenCanvas[] = [];
    for (const time of times) {
      const canvas = new OffscreenCanvas(size.width, size.height);
      const context = canvas.getContext("2d", { alpha: false });
      if (context === null) throw new Error("The preview could not be drawn");
      await painter.frame(context, time);
      canvases.push(canvas);
    }
    return canvases;
  } finally {
    painter.close();
  }
}

/** Where the file goes: a path the user chose, or a function that begins the export itself and returns its id. */
export type ExportDestination = string | (() => Promise<string>);

export type ExportedFilm = { readonly path: string; readonly size: number; readonly dimensions: Size };

const exportedFileSchema = z.object({ path: z.string(), size: z.number() });

export type Film = {
  readonly destination: ExportDestination;
  /** Media the export reads, which Rust refuses to write over. */
  readonly sources: readonly string[];
  readonly format: ExportFormat;
  readonly plan: EncodePlan;
  readonly seconds: number;
  /** Bytes the picture may use, or null for no limit. */
  readonly budget: number | null;
  /** The sound to mix in, or null for a silent file. */
  readonly audio: unknown;
  readonly signal: AbortSignal;
  readonly onProgress: (fraction: number) => void;
  readonly open: (plan: EncodePlan) => Promise<FilmPainter>;
};

async function writeFrames(id: string, film: Film, plan: EncodePlan): Promise<void> {
  const { format, signal, onProgress } = film;
  const count = Math.max(1, Math.ceil(film.seconds * plan.fps));
  const canvas = new OffscreenCanvas(plan.width, plan.height);
  const context = canvas.getContext("2d", { alpha: false });
  if (context === null) throw new Error("The export canvas could not be created");
  const queue = new FileQueue(id);
  const writer = format === "gif" ? gifWriter(plan, queue) : mp4Writer(plan, queue);
  let painter: FilmPainter | null = null;
  try {
    painter = await film.open(plan);
    for (let index = 0; index < count; index += 1) {
      signal.throwIfAborted();
      await painter.frame(context, index / plan.fps);
      writer.add(canvas, index);
      await writer.ready();
      if (index % Math.max(1, Math.floor(plan.fps / 4)) === 0) onProgress(index / count);
    }
    await writer.finish();
  } finally {
    writer.close();
    painter?.close();
  }
}

/** Cancelling or failing removes the temporary file and leaves the destination as it was. */
export async function exportFilm(film: Film): Promise<ExportedFilm> {
  const { destination, sources, signal, budget, plan } = film;
  const id = typeof destination === "string"
    ? z.string().parse(await invoke("begin_studio_export", { destination, sources }))
    : await destination();
  const cancel = (): void => { void invoke("cancel_studio_export", { id }).catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    await writeFrames(id, film, plan);
    signal.throwIfAborted();
    if (budget !== null) {
      const size = z.number().parse(await invoke("studio_export_size", { id }));
      if (size > budget) {
        await invoke("restart_studio_export", { id });
        await writeFrames(id, film, { ...plan, bitrate: retryBitrate(plan, size, budget) });
      }
    }
    signal.throwIfAborted();
    const { path, size } = exportedFileSchema.parse(await invoke("finish_studio_export", { id, audio: film.audio }));
    return { path, size, dimensions: plan };
  } finally {
    signal.removeEventListener("abort", cancel);
    await invoke("cancel_studio_export", { id }).catch(() => undefined);
  }
}
