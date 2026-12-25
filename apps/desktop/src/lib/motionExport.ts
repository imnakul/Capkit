import type { MotionModelId, MotionProject } from "../domain/motionProject";
import { outputSize, projectSeconds } from "../domain/motionProject";
import type { Size } from "../domain/showcase";
import { evenSize, exportFilm, paintFrames, type ExportDestination, type ExportedFilm, type FilmPainter } from "./exportSession";
import { planEncode, type EncodePlan } from "./exportSize";
import { MotionRenderer } from "./motionRenderer";
import type { ExportFormat } from "./videoExport";

/** A GIF grows with every pixel and frame, so it stays smaller and slower than a video. */
const gif = { edge: 720, fps: 20 } as const;
/** Bytes for one pixel of one frame of a moving picture. A cautious guess, shown as an estimate. */
const gifBytesPerPixel = 0.28;
/** From here on a GIF is too heavy for most places that show one. */
export const largeGif = 15 * 1_000_000;

export function motionPlan(project: MotionProject, format: ExportFormat, targetBytes: number | null): EncodePlan {
  const size = outputSize(project);
  if (format === "mp4") return planEncode(size, project.fps, projectSeconds(project), targetBytes);
  const scale = Math.min(1, gif.edge / Math.max(size.width, size.height));
  return { width: Math.round(size.width * scale), height: Math.round(size.height * scale), fps: gif.fps, bitrate: 0 };
}

export function estimatedGifBytes(project: MotionProject): number {
  const plan = motionPlan(project, "gif", null);
  return plan.width * plan.height * plan.fps * projectSeconds(project) * gifBytesPerPixel;
}

/** Every file the export reads. None of them may be written over. */
export function motionSources(project: MotionProject): readonly string[] {
  const { background } = project.look.scene;
  return [...new Set([...project.media.flatMap((media) => media.kind === "image"
    ? [media.path]
    : [media.recording.videoPath, ...(media.recording.cameraPath === null ? [] : [media.recording.cameraPath])]), ...(background.kind === "image" ? [background.path] : [])])];
}

export type MotionExport = {
  readonly project: MotionProject;
  readonly destination: ExportDestination;
  readonly format: ExportFormat;
  readonly targetBytes: number | null;
  readonly modelPath: (id: MotionModelId) => string | null;
  readonly signal: AbortSignal;
  readonly onProgress: (fraction: number) => void;
};

async function openMotion({ project, format, modelPath, signal }: Pick<MotionExport, "project" | "format" | "modelPath" | "signal">, plan: Size): Promise<FilmPainter> {
  const renderer = new MotionRenderer({ onReady: (): void => undefined, onMissing: (): void => undefined }, modelPath);
  try {
    const effects = renderer.prepareEffects();
    const backdrop = project.look.scene.background;
    renderer.holdBackground = format === "gif" && backdrop.kind === "animated" && !backdrop.moveInGif;
    await renderer.load(project);
    return {
      frame: async (context, time): Promise<void> => {
        await renderer.prime(project, time, signal);
        renderer.render(context, project, time, plan);
        // Half a film in 3D and half in its plain form would look like a bug.
        if (effects && !renderer.effectsAvailable) {
          throw new Error("The graphics card stopped responding during the export. Try the export again.");
        }
      },
      close: (): void => renderer.close(),
    };
  } catch (error: unknown) {
    renderer.close();
    throw error;
  }
}

/** Single frames as the export draws them, no larger than `edge`. */
export async function previewMotion(options: Pick<MotionExport, "project" | "modelPath" | "signal"> & {
  readonly times: readonly number[];
  readonly edge: number;
}): Promise<readonly OffscreenCanvas[]> {
  const { project, modelPath, signal, times, edge } = options;
  const last = Math.max(0, projectSeconds(project) - 1 / project.fps);
  const size = evenSize(outputSize(project), edge);
  return paintFrames(await openMotion({ project, format: "mp4", modelPath, signal }, size), times.map((time) => Math.min(last, time)), size);
}

/** Motion films have no sound yet. */
export function exportMotion(options: MotionExport): Promise<ExportedFilm> {
  const { project, destination, format, targetBytes, signal, onProgress } = options;
  return exportFilm({
    destination,
    sources: motionSources(project),
    format,
    plan: motionPlan(project, format, targetBytes),
    seconds: projectSeconds(project),
    budget: format === "mp4" ? targetBytes : null,
    audio: null,
    signal,
    onProgress,
    open: (plan) => openMotion(options, plan),
  });
}
