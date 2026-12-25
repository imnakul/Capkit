import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { outputSize, placeShots, projectSeconds, type MotionModelId, type MotionProject } from "../../../domain/motionProject";
import { fitRatioBox, type Size } from "../../../domain/showcase";
import { reopenMedia } from "../../../lib/motionMedia";
import { MotionRenderer } from "../../../lib/motionRenderer";

type PlayerOptions = {
  /** What the preview shows. It may differ from the saved project, for example without a missing mockup. */
  project: MotionProject;
  /** True while an export runs: the preview keeps its last picture. */
  held: boolean;
  modelPath: (id: MotionModelId) => string | null;
  onModelError: (id: MotionModelId) => void;
  /** Playback ended or was paused at this moment. */
  onRest: (time: number) => void;
};

export type MotionPlayer = {
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
  readonly areaRef: RefObject<HTMLDivElement | null>;
  /** The preview in CSS pixels. */
  readonly stageBox: Size;
  readonly time: number;
  readonly playing: boolean;
  /** Changes when a file finished loading. */
  readonly revision: number;
  /** Media whose file could not be opened. */
  readonly missing: ReadonlySet<string>;
  readonly failedBackground: string | null;
  readonly effectsMissing: boolean;
  /** Moves the playhead and stops playback. */
  readonly place: (time: number) => void;
  /** Plays from the playhead, or one stretch of the film. */
  readonly play: (stretch?: { readonly from: number; readonly until: number }) => void;
  readonly pause: () => void;
  /** Opens failed files again. */
  readonly retry: () => void;
  readonly paintMedia: (id: string, canvas: HTMLCanvasElement) => boolean;
};

/** Draws and plays a Motion project on a canvas. */
export function useMotionPlayer({ project, held, modelPath, onModelError, onRest }: PlayerOptions): MotionPlayer {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [run, setRun] = useState(0);
  const [revision, setRevision] = useState(0);
  const [areaSize, setAreaSize] = useState<Size>({ width: 960, height: 540 });
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [failedBackground, setFailedBackground] = useState<string | null>(null);
  const [effectsMissing, setEffectsMissing] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const renderer = useRef<MotionRenderer | null>(null);
  const playhead = useRef(0);
  const until = useRef<number | null>(null);
  const opened = useRef(project);
  const latest = useRef({ project, modelPath, onModelError, onRest });
  latest.current = { project, modelPath, onModelError, onRest };

  const duration = projectSeconds(project);
  const output = outputSize(project);
  const ratio = output.width / output.height;
  const stageBox = useMemo(() => {
    const box = fitRatioBox(ratio, { width: Math.max(320, areaSize.width), height: Math.max(200, areaSize.height) });
    return { width: Math.max(2, Math.round(box.width)), height: Math.max(2, Math.round(box.height)) };
  }, [areaSize, ratio]);

  const refresh = useCallback((): void => setRevision((current) => current + 1), []);
  const retry = useCallback((): void => {
    setMissing(new Set());
    setFailedBackground(null);
    renderer.current?.retry();
    refresh();
  }, [refresh]);

  useEffect(() => {
    // Access to files outside CapKit's folders lasts one session, so a saved
    // project asks for it again. Until then every file looks missing.
    const lifetime = { active: true, granted: false };
    const current = new MotionRenderer({
      onReady: refresh,
      onMissing: (id): void => { if (lifetime.active && lifetime.granted) setMissing((known) => known.has(id) ? known : new Set([...known, id])); },
      onBackgroundError: (url): void => { if (lifetime.active) setFailedBackground(url); },
      onModelError: (id): void => { if (lifetime.active) latest.current.onModelError(id); },
    }, (id) => latest.current.modelPath(id));
    renderer.current = current;
    void reopenMedia(opened.current).catch(() => undefined).then(() => {
      if (!lifetime.active) return;
      lifetime.granted = true;
      retry();
    });
    return (): void => {
      lifetime.active = false;
      renderer.current = null;
      current.close();
    };
  }, [refresh, retry]);

  useEffect(() => {
    const element = areaRef.current;
    if (element === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setAreaSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return (): void => observer.disconnect();
  }, []);

  /** Returns true while playback should wait for a file. */
  const draw = useCallback((at: number, moving: boolean): boolean => {
    const canvas = canvasRef.current;
    const current = renderer.current;
    const context = canvas?.getContext("2d", { alpha: false }) ?? null;
    if (canvas === null || current === null || context === null) return false;
    // Sharp on dense screens, but never more pixels than the export has.
    const scale = Math.min(window.devicePixelRatio, output.width / stageBox.width);
    const size = { width: Math.max(2, Math.round(stageBox.width * scale)), height: Math.max(2, Math.round(stageBox.height * scale)) };
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }
    const waiting = current.render(context, project, at, size, moving);
    setEffectsMissing(!current.effectsAvailable);
    return waiting;
  }, [output.width, project, stageBox]);

  useEffect(() => {
    if (!playing && !held) draw(Math.min(time, duration), false);
  }, [draw, duration, held, playing, revision, time]);

  useEffect(() => {
    if (!playing) return;
    let origin = performance.now() - playhead.current * 1000;
    let last = performance.now();
    let waiting = false;
    let frame = 0;
    const tick = (): void => {
      const now = performance.now();
      // The clock stands still while a file loads, so nothing is skipped.
      if (waiting) origin += now - last;
      last = now;
      const end = Math.min(duration, until.current ?? duration);
      const current = Math.min(end, (now - origin) / 1000);
      playhead.current = current;
      waiting = draw(current, current < end);
      setTime(current);
      if (current >= end) {
        setPlaying(false);
        latest.current.onRest(current);
      } else {
        frame = window.requestAnimationFrame(tick);
      }
    };
    frame = window.requestAnimationFrame(tick);
    return (): void => window.cancelAnimationFrame(frame);
  }, [draw, duration, playing, run]);

  const place = useCallback((next: number): void => {
    playhead.current = Math.max(0, next);
    setTime(playhead.current);
    setPlaying(false);
  }, []);

  const play = useCallback((stretch?: { readonly from: number; readonly until: number }): void => {
    const length = projectSeconds(latest.current.project);
    until.current = stretch?.until ?? null;
    if (stretch !== undefined) playhead.current = Math.max(0, stretch.from);
    else if (playhead.current >= length - 0.01) playhead.current = 0;
    setTime(playhead.current);
    setRun((current) => current + 1);
    setPlaying(true);
  }, []);

  const pause = useCallback((): void => {
    setPlaying(false);
    latest.current.onRest(playhead.current);
  }, []);

  const paintMedia = useCallback((id: string, canvas: HTMLCanvasElement): boolean => {
    const context = canvas.getContext("2d");
    if (context === null || renderer.current === null) return false;
    return renderer.current.paintMedia(context, id, { width: canvas.width, height: canvas.height });
  }, []);

  return { canvasRef, areaRef, stageBox, time, playing, revision, missing, failedBackground, effectsMissing, place, play, pause, retry, paintMedia };
}

/** The end of a shot, just before the next one starts. */
export function lastMoment(project: MotionProject, id: string): number {
  const entry = placeShots(project.shots).find(({ shot }) => shot.id === id);
  return entry === undefined ? 0 : Math.max(entry.start, entry.end - 0.001);
}
