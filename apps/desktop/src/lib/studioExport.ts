import { save } from "@tauri-apps/plugin-dialog";
import { fitRatioBox, stageAspectRatio, type Size } from "../domain/showcase";
import { clipDuration, frameAt, positionClips, type StudioProject } from "../domain/studioProject";
import { evenSize, exportFilm, paintFrames, type ExportDestination, type ExportedFilm, type FilmPainter } from "./exportSession";
import { planEncode } from "./exportSize";
import { StudioMediaPool, studioAudioTracks } from "./studioMedia";
import type { ExportFormat } from "./videoExport";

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
  destination: ExportDestination;
  format: ExportFormat;
  targetBytes: number | null;
  signal: AbortSignal;
  onProgress: (fraction: number) => void;
};

async function openStudio({ project, format, signal }: Pick<ExportOptions, "project" | "format" | "signal">, plan: Size): Promise<FilmPainter> {
  const clips = positionClips(project.clips);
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
    return {
      frame: async (context, time): Promise<void> => {
        await pool.prime(frameAt(clips, time), signal);
        pool.render(context, project, clips, time, plan);
        // Half a video with effects and half without would look like a bug.
        if (effects && !pool.effectsAvailable) {
          throw new Error("The graphics card stopped responding during the export. Try the export again.");
        }
      },
      close: (): void => pool.close(),
    };
  } catch (error: unknown) {
    pool.close();
    throw error;
  }
}

/** Single frames as the export draws them, no larger than `edge`. */
export async function previewStudio(options: {
  readonly project: StudioProject;
  readonly times: readonly number[];
  readonly edge: number;
  readonly signal: AbortSignal;
}): Promise<readonly OffscreenCanvas[]> {
  const { project, times, edge, signal } = options;
  const last = Math.max(0, clipDuration(positionClips(project.clips)) - 1 / project.fps);
  const size = evenSize(sourceStage(project), edge);
  return paintFrames(await openStudio({ project, format: "mp4", signal }, size), times.map((time) => Math.min(last, time)), size);
}

/** Asks where the video goes. Null when the user changed their mind. */
export function chooseStudioDestination(format: ExportFormat): Promise<string | null> {
  return save({
    defaultPath: `capkit-studio.${format}`,
    filters: [{ name: format.toUpperCase(), extensions: [format] }],
  });
}

export function exportStudio(options: ExportOptions): Promise<ExportedFilm> {
  const { project, destination, format, targetBytes, signal, onProgress } = options;
  const sources = [...new Set(project.clips.flatMap(({ source }) =>
    source.cameraPath === null ? [source.videoPath] : [source.videoPath, source.cameraPath],
  ))];
  const stage = sourceStage(project);
  const audio = format === "mp4" ? studioAudioPlan(project) : null;
  const seconds = clipDuration(positionClips(project.clips));
  const hasAudio = audio?.clips.some((clip) => clip.tracks.some((track) => track.gain > 0)) === true;
  const budget = targetBytes === null ? null : Math.max(1, targetBytes - (hasAudio ? Math.ceil(seconds * 16_000) : 0));
  const gifScale = Math.min(1, 640 / stage.width);
  const plan = format === "mp4"
    ? planEncode(stage, project.fps, seconds, budget)
    : { width: Math.round(stage.width * gifScale), height: Math.round(stage.height * gifScale), fps: 12, bitrate: 0 };
  return exportFilm({ destination, sources, format, plan, seconds, budget, audio, signal, onProgress, open: (size) => openStudio(options, size) });
}
