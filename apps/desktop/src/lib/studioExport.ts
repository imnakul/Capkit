import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { Muxer, StreamTarget } from "mp4-muxer";
import { z } from "zod";
import { fitRatioBox, stageAspectRatio, type Size } from "../domain/showcase";
import { clipDuration, frameAt, positionClips, type StudioProject } from "../domain/studioProject";
import { planEncode, retryBitrate, type EncodePlan } from "./exportSize";
import { StudioMediaPool, studioAudioTracks } from "./studioMedia";
import { GifEncoder, type ExportFormat } from "./videoExport";

const CHUNK = 1024 * 1024;
const MAX_PENDING = 8 * CHUNK;

function exportError(error: unknown): Error {
  return error instanceof Error ? error : new Error(typeof error === "string" ? error : "Studio could not write the export");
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

function sourceStage(project: StudioProject): Size {
  return fitRatioBox(stageAspectRatio(project.scene.scene) ?? project.width / project.height, {
    width: project.width,
    height: project.height,
  });
}

export function studioAudioPlan(project: StudioProject): {
  duration: number;
  fadeIn: number;
  fadeOut: number;
  clips: {
    at: number; start: number; length: number; fadeIn: number; fadeOut: number;
    tracks: ReturnType<typeof studioAudioTracks>;
  }[];
} {
  const clips = positionClips(project.clips);
  const first = clips.at(0);
  const last = clips.at(-1);
  return {
    duration: clipDuration(clips),
    fadeIn: first === undefined ? 0 : Math.min(project.fadeIn, (first.end - first.start) / 2),
    fadeOut: last === undefined ? 0 : Math.min(project.fadeOut, (last.end - last.start) / 2),
    clips: clips.map((entry, index) => ({
      at: entry.start,
      start: entry.clip.start,
      length: entry.end - entry.start,
      fadeIn: entry.overlap,
      fadeOut: clips[index + 1]?.overlap ?? 0,
      tracks: studioAudioTracks(entry.clip.source, project.scene),
    })),
  };
}

type ExportOptions = {
  project: StudioProject;
  format: ExportFormat;
  targetBytes: number | null;
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
};

type FrameWriter = { add: (canvas: OffscreenCanvas, index: number) => void; ready: () => Promise<void>; finish: () => Promise<void>; close: () => void };

function gifWriter(size: Size, queue: FileQueue): FrameWriter {
  let offset = 0;
  const encoder = new GifEncoder(size.width, size.height, (bytes) => {
    queue.append(bytes, offset);
    offset += bytes.length;
  });
  return {
    add: (canvas): void => {
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("GIF export could not read the preview");
      encoder.addFrame(context.getImageData(0, 0, size.width, size.height), 8);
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

async function writeFrames(id: string, options: ExportOptions, plan: EncodePlan): Promise<void> {
  const { project, format, signal, onProgress } = options;
  const clips = positionClips(project.clips);
  const count = Math.max(1, Math.ceil(clipDuration(clips) * plan.fps));
  const canvas = new OffscreenCanvas(plan.width, plan.height);
  const context = canvas.getContext("2d", { alpha: false });
  if (context === null) throw new Error("Studio could not create the export canvas");
  const queue = new FileQueue(id);
  const writer = format === "gif" ? gifWriter(plan, queue) : mp4Writer(plan, queue);
  const pool = new StudioMediaPool(() => undefined, () => undefined);
  try {
    const effects = pool.prepareEffects();
    const backdrop = project.scene.scene.background;
    pool.holdBackground = format === "gif" && backdrop.kind === "animated" && !backdrop.moveInGif;
    // An export must never silently swap the chosen image for the dark fallback.
    await pool.loadBackground(project.scene).catch((cause: unknown) => {
      throw new Error("The background image could not be loaded. Choose it again or pick another backdrop.", { cause });
    });
    await pool.loadMockup(project.scene).catch((cause: unknown) => {
      throw new Error("The mockup image could not be loaded. Choose it again or use the design without it.", { cause });
    });
    for (let index = 0; index < count; index += 1) {
      signal.throwIfAborted();
      const time = index / plan.fps;
      await pool.prime(frameAt(clips, time), signal);
      pool.render(context, project, clips, time, plan);
      // Half a video with effects and half without would look like a bug.
      if (effects && !pool.effectsAvailable) {
        throw new Error("The graphics card stopped responding during the export. Try the export again.");
      }
      writer.add(canvas, index);
      await writer.ready();
      if (index % Math.max(1, Math.floor(plan.fps / 4)) === 0) onProgress(index / count);
    }
    await writer.finish();
  } finally {
    writer.close();
    pool.close();
  }
}

export async function exportStudio(options: ExportOptions): Promise<{ size: number; dimensions: Size } | null> {
  const { project, format, targetBytes, signal } = options;
  const destination = await save({
    defaultPath: `capkit-studio.${format}`,
    filters: [{ name: format.toUpperCase(), extensions: [format] }],
  });
  if (destination === null) return null;
  const sources = [...new Set(project.clips.flatMap(({ source }) =>
    source.cameraPath === null ? [source.videoPath] : [source.videoPath, source.cameraPath],
  ))];
  const id = z.string().parse(await invoke("begin_studio_export", { destination, sources }));
  const cancel = (): void => { void invoke("cancel_studio_export", { id }).catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const stage = sourceStage(project);
    const audio = format === "mp4" ? studioAudioPlan(project) : null;
    const duration = clipDuration(positionClips(project.clips));
    const hasAudio = audio?.clips.some((clip) => clip.tracks.some((track) => track.gain > 0)) === true;
    const videoBudget = targetBytes === null ? null : Math.max(1, targetBytes - (hasAudio ? Math.ceil(duration * 16_000) : 0));
    const gifScale = Math.min(1, 640 / stage.width);
    const plan = format === "mp4"
      ? planEncode(stage, project.fps, duration, videoBudget)
      : { width: Math.round(stage.width * gifScale), height: Math.round(stage.height * gifScale), fps: 12, bitrate: 0 };
    await writeFrames(id, options, plan);
    signal.throwIfAborted();
    if (videoBudget !== null) {
      const size = z.number().parse(await invoke("studio_export_size", { id }));
      if (size > videoBudget) {
        await invoke("restart_studio_export", { id });
        await writeFrames(id, options, { ...plan, bitrate: retryBitrate(plan, size, videoBudget) });
      }
    }
    signal.throwIfAborted();
    const size = z.number().parse(await invoke("finish_studio_export", { id, audio }));
    return { size, dimensions: plan };
  } finally {
    signal.removeEventListener("abort", cancel);
    await invoke("cancel_studio_export", { id }).catch(() => undefined);
  }
}
