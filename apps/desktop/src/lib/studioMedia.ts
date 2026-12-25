import { activeClicks, pressAt } from "../domain/clickEffects";
import { idleSpans, presenceAt, type IdleSpan } from "../domain/cursorPresence";
import { cursorAt, type CursorTrack } from "../domain/cursorTrack";
import { keystrokeChipsAt } from "../domain/keystrokes";
import { type RecordingArtifacts } from "../domain/recording";
import { automaticZoomBlocks, frameAt, timelineFade, zoomForClip, type ClipFrame, type PositionedClip, type StudioClip, type StudioProject } from "../domain/studioProject";
import { type Size } from "../domain/showcase";
import { type VideoScene } from "../domain/videoScene";
import { decodeBackgroundImage } from "./backgroundLibrary";
import { loadCursorTrack, recordingSrc } from "./recordingTauri";
import { StudioGl } from "./studioGl";
import { paintFrame } from "./videoCompositor";
import { keyframesFor, keystrokeEntriesFor, seekAll, smoothedCursor } from "./videoExport";

/** How long the shutter stays open at full motion blur, in seconds. */
const shutterSeconds = 1 / 24;

type PictureContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type StudioAudioTrack = { readonly path: string; readonly gain: number };

export function studioAudioTracks(source: RecordingArtifacts, scene: VideoScene): readonly StudioAudioTrack[] {
  const system = source.systemAudioPath ?? (source.microphonePath === null && source.embeddedAudio === true ? source.videoPath : null);
  const tracks: StudioAudioTrack[] = [];
  if (system !== null) tracks.push({ path: system, gain: scene.audio.systemMuted ? 0 : Math.max(0, Math.min(1.5, scene.audio.systemVolume / 100)) });
  if (source.microphonePath !== null) tracks.push({ path: source.microphonePath, gain: scene.audio.microphoneMuted ? 0 : Math.max(0, Math.min(1.5, scene.audio.microphoneVolume / 100)) });
  return tracks;
}

/** The URL of the scene's image backdrop, or null when nothing needs decoding. */
export function backgroundImageUrl(scene: VideoScene): string | null {
  const selection = scene.scene.background;
  return scene.scene.backgroundEnabled && selection.kind === "image" ? selection.url : null;
}

export function clipMotion(clip: StudioClip, scene: VideoScene, track: CursorTrack | null): {
  frames: ReturnType<typeof keyframesFor>;
  automatic: ReturnType<typeof automaticZoomBlocks>;
} {
  const size = { width: clip.source.width, height: clip.source.height };
  const auto = keyframesFor({ ...scene, zoom: { ...scene.zoom, enabled: true, manual: [] } }, track, size);
  const frames = [...auto, ...clip.legacyZoom ?? []].sort((a, b) => a.time - b.time);
  return { frames, automatic: automaticZoomBlocks(auto) };
}

function createVideo(path: string): HTMLVideoElement {
  const video = document.createElement("video");
  video.playsInline = true;
  video.muted = true;
  video.preload = "auto";
  // Without this the effects may not read the picture. It has to come before src.
  video.crossOrigin = "anonymous";
  video.src = recordingSrc(path);
  return video;
}

/**
 * Moves a media element to the playhead.
 *
 * A seek already in flight is never restarted: re-seeking every frame while the
 * clock keeps running is what trapped the preview on a black frame, because the
 * element never caught up. The "seeked" event redraws, which re-applies the
 * latest time once the element is free.
 */
export function setMediaTime(media: HTMLMediaElement, time: number, playing: boolean): void {
  if (media.readyState >= 1 && !media.seeking && Math.abs(media.currentTime - time) > (playing ? 0.25 : 0.003)) {
    media.currentTime = time;
  }
  if (playing && media.paused) void media.play().catch(() => undefined);
  if (!playing && !media.paused) media.pause();
}

function release(media: HTMLMediaElement | null): void {
  if (media === null) return;
  if (!media.paused) media.pause();
  media.removeAttribute("src");
  if (media.readyState > 0) media.load();
}

function awaitMedia(media: HTMLMediaElement, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException("Export cancelled", "AbortError"));
  if (media.error !== null) return Promise.reject(new Error("A source video is unavailable"));
  if (media.readyState >= 2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      window.clearTimeout(timer);
      media.removeEventListener("loadeddata", loaded);
      media.removeEventListener("error", failed);
      signal.removeEventListener("abort", aborted);
    };
    const loaded = (): void => { cleanup(); resolve(); };
    const failed = (): void => { cleanup(); reject(new Error("A source video could not be decoded")); };
    const aborted = (): void => { cleanup(); reject(new DOMException("Export cancelled", "AbortError")); };
    const timer = window.setTimeout(failed, 15_000);
    media.addEventListener("loadeddata", loaded);
    media.addEventListener("error", failed);
    signal.addEventListener("abort", aborted, { once: true });
  });
}

export class StudioMedia {
  readonly video: HTMLVideoElement;
  readonly camera: HTMLVideoElement | null;
  track: CursorTrack | null = null;
  readonly loadedTrack: Promise<void>;
  private readonly audio = new Map<string, { element: HTMLAudioElement; gain: GainNode | null }>();
  private cursorStyle: VideoScene["cursor"] | null = null;
  private zoomStyle: VideoScene["zoom"] | null = null;
  private keyStyle: VideoScene["keystrokes"] | null = null;
  private magnifierStyle: VideoScene["magnifier"] | null = null;
  private cursorPath: ReturnType<typeof smoothedCursor> = [];
  private idle: readonly IdleSpan[] = [];
  private motion: ReturnType<typeof clipMotion> = { frames: [], automatic: [] };
  private keystrokes: ReturnType<typeof keystrokeEntriesFor> = [];

  constructor(
    readonly source: RecordingArtifacts,
    private readonly onReady: () => void,
    private readonly onMissing: () => void,
  ) {
    this.video = createVideo(source.videoPath);
    this.camera = source.cameraPath === null ? null : createVideo(source.cameraPath);
    for (const media of [this.video, this.camera]) {
      media?.addEventListener("loadeddata", onReady);
      media?.addEventListener("seeked", onReady);
    }
    this.video.addEventListener("error", onMissing);
    this.loadedTrack = (source.cursorPath === null ? Promise.resolve(null) : loadCursorTrack(source.cursorPath))
      .then((track) => {
        this.track = track;
        this.cursorStyle = null;
        this.zoomStyle = null;
        this.keyStyle = null;
        onReady();
      }).catch(() => undefined);
  }

  async prime(time: number, signal: AbortSignal): Promise<void> {
    await Promise.all([this.loadedTrack, awaitMedia(this.video, signal)]);
    await seekAll({ video: this.video, camera: null }, time, signal);
    const offset = this.source.cameraOffsetSeconds ?? 0;
    if (this.camera !== null && time >= offset) {
      await awaitMedia(this.camera, signal);
      await seekAll({ video: this.camera, camera: null }, time - offset, signal);
    }
  }

  play(frame: ClipFrame, scene: VideoScene, playing: boolean, factor: number, audioContext: AudioContext | null): void {
    setMediaTime(this.video, frame.time, playing);
    const cameraTime = frame.time - (this.source.cameraOffsetSeconds ?? 0);
    if (this.camera !== null) setMediaTime(this.camera, Math.max(0, cameraTime), playing && cameraTime >= 0);
    for (const track of studioAudioTracks(this.source, scene)) {
      let playback = this.audio.get(track.path);
      if (playback === undefined && playing) {
        const element = document.createElement("audio");
        let gain: GainNode | null = null;
        if (audioContext !== null) {
          element.crossOrigin = "anonymous";
          const node = audioContext.createMediaElementSource(element);
          gain = audioContext.createGain();
          node.connect(gain).connect(audioContext.destination);
        }
        element.src = recordingSrc(track.path);
        element.preload = "auto";
        playback = { element, gain };
        this.audio.set(track.path, playback);
      }
      if (playback === undefined) continue;
      if (playback.gain === null) playback.element.volume = Math.min(1, track.gain * factor);
      else playback.gain.gain.value = track.gain * factor;
      setMediaTime(playback.element, frame.time, playing);
    }
  }

  /** True while the picture cannot follow the playhead, so the preview clock should hold. */
  get waiting(): boolean {
    return this.video.seeking || this.video.readyState < 2;
  }

  /** `stageTime` is the project's own clock, which an animated background follows. */
  draw(
    context: PictureContext,
    scene: VideoScene,
    frame: ClipFrame,
    size: Size,
    background: CanvasImageSource | null,
    stageTime: number,
    fx: StudioGl,
  ): void {
    const events = this.track?.events ?? [];
    if (this.cursorStyle !== scene.cursor || this.magnifierStyle !== scene.magnifier) {
      this.cursorStyle = scene.cursor;
      this.magnifierStyle = scene.magnifier;
      // The magnifier follows the pointer even when Studio does not draw one.
      const needed = scene.magnifier.show || (scene.cursor.show && !this.source.cursorInVideo);
      this.cursorPath = needed ? smoothedCursor(this.track, { ...scene, cursor: { ...scene.cursor, show: true } }) : [];
      this.idle = scene.cursor.hideWhenIdle ? idleSpans(this.cursorPath, events) : [];
    }
    if (this.zoomStyle !== scene.zoom) {
      this.zoomStyle = scene.zoom;
      this.motion = clipMotion(frame.clip, scene, this.track);
    }
    if (this.keyStyle !== scene.keystrokes) {
      this.keyStyle = scene.keystrokes;
      this.keystrokes = keystrokeEntriesFor(scene, this.track);
    }
    const zoomAtTime = (time: number): ReturnType<typeof zoomForClip> =>
      zoomForClip(frame.clip, this.motion.frames, this.motion.automatic, time, scene.zoom.feel);
    const pointer = cursorAt(this.cursorPath, frame.time);
    const drawsPointer = scene.cursor.show && !this.source.cursorInVideo;
    const blurred = (percent: number): number => frame.time - shutterSeconds * (percent / 100);
    paintFrame(context, scene, {
      media: this.video.readyState >= 2 ? this.video : null,
      mediaSize: { width: this.source.width, height: this.source.height },
      background,
      camera: this.camera !== null && this.camera.readyState >= 2 && frame.time >= (this.source.cameraOffsetSeconds ?? 0) ? this.camera : null,
      cursor: drawsPointer ? pointer : null,
      cursorBefore: drawsPointer && scene.cursor.motionBlur > 0 ? cursorAt(this.cursorPath, blurred(scene.cursor.motionBlur)) : null,
      cursorOpacity: presenceAt(this.idle, frame.time),
      press: scene.cursor.press ? pressAt(events, frame.time) : 0,
      lens: scene.magnifier.show ? pointer : null,
      clicks: scene.cursor.clickHighlight ? activeClicks(events, frame.time, scene.click.duration) : [],
      keystrokes: keystrokeChipsAt(this.keystrokes, frame.time),
      zoom: zoomAtTime(frame.time),
      ...(scene.zoom.motionBlur > 0 ? { zoomBefore: zoomAtTime(blurred(scene.zoom.motionBlur)) } : {}),
      backgroundTime: stageTime,
    }, size, [], frame.time, fx);
  }

  close(): void {
    for (const media of [this.video, this.camera]) {
      media?.removeEventListener("loadeddata", this.onReady);
      media?.removeEventListener("seeked", this.onReady);
      release(media);
    }
    this.video.removeEventListener("error", this.onMissing);
    for (const playback of this.audio.values()) {
      playback.gain?.disconnect();
      release(playback.element);
    }
    this.audio.clear();
  }
}

type BackgroundEntry = { readonly url: string; readonly load: Promise<void>; image: ImageBitmap | null };

export class StudioMediaPool {
  private readonly entries = new Map<string, StudioMedia>();
  private incomingCanvas: OffscreenCanvas | null = null;
  private audioContext: AudioContext | null = null;
  private background: BackgroundEntry | null = null;
  private readonly fx = new StudioGl();
  /** Holds an animated background on one picture, which keeps a GIF small. */
  holdBackground = false;

  constructor(
    private readonly onReady: () => void,
    private readonly onMissing: (id: string) => void,
    private readonly onBackgroundError: (url: string) => void = () => undefined,
  ) {}

  /**
   * Starts decoding the scene's image backdrop once per URL and resolves when it
   * can be painted. Until then, and after a failure, the stage keeps the plain
   * dark fill; a failure is reported once through `onBackgroundError`.
   *
   * @throws (via the promise) when the image is missing or cannot be decoded.
   */
  loadBackground(scene: VideoScene): Promise<void> {
    const url = backgroundImageUrl(scene);
    if (url === null) {
      this.dropBackground();
      return Promise.resolve();
    }
    if (this.background?.url === url) return this.background.load;
    this.dropBackground();
    const entry: BackgroundEntry = {
      url,
      image: null,
      load: decodeBackgroundImage(url).then((bitmap) => {
        if (this.background !== entry) { bitmap.close(); return; }
        entry.image = bitmap;
        this.onReady();
      }),
    };
    entry.load.catch(() => { if (this.background === entry) this.onBackgroundError(url); });
    this.background = entry;
    return entry.load;
  }

  /**
   * Forgets the decoded backdrop so the next render decodes it again. A failed
   * URL is otherwise never retried; call this once access to the file may have
   * changed, such as after the asset scope is re-granted on startup.
   */
  resetBackground(): void {
    this.dropBackground();
  }

  private dropBackground(): void {
    this.background?.image?.close();
    this.background = null;
  }

  /** Starts the graphics card, and reports whether the effects can use it. */
  prepareEffects(): boolean {
    return this.fx.probe();
  }

  /** False once an effect had to be drawn in its plain form. */
  get effectsAvailable(): boolean {
    return this.fx.available;
  }

  get(id: string): StudioMedia | undefined {
    return this.entries.get(id);
  }

  sync(frames: readonly ClipFrame[]): void {
    for (const [id, media] of this.entries) {
      if (!frames.some((frame) => frame.clip.id === id && frame.clip.source.videoPath === media.source.videoPath)) {
        media.close();
        this.entries.delete(id);
      }
    }
    for (const { clip } of frames) {
      if (!this.entries.has(clip.id)) {
        this.entries.set(clip.id, new StudioMedia(clip.source, this.onReady, () => this.onMissing(clip.id)));
      }
    }
  }

  async prime(frames: readonly ClipFrame[], signal: AbortSignal): Promise<void> {
    this.sync(frames);
    await Promise.all(frames.map(async (frame) => {
      const entry = this.entries.get(frame.clip.id);
      if (entry !== undefined) await entry.prime(frame.time, signal);
    }));
  }

  unlockAudio(): void {
    if (typeof AudioContext === "undefined") return;
    this.audioContext ??= new AudioContext();
    void this.audioContext.resume().catch(() => undefined);
  }

  /**
   * Paints the timeline at `time`. With `preview` set it also drives the media
   * elements, and returns true while any visible clip (both sides of a
   * crossfade) is still seeking or buffering: the caller holds its clock, every
   * element including audio is paused, and the last painted frame stays on
   * screen instead of blending toward a blank stage.
   */
  render(context: PictureContext, project: StudioProject, clips: readonly PositionedClip[], time: number, size: Size, preview?: boolean): boolean {
    const frames = frameAt(clips, time);
    if (backgroundImageUrl(project.scene) !== (this.background?.url ?? null)) {
      // Rejections are reported through onBackgroundError; the frame paints without it.
      this.loadBackground(project.scene).catch(() => undefined);
    }
    const backdrop = this.background?.image ?? null;
    const stageTime = this.holdBackground ? 0 : time;
    const next = preview === true && frames.length === 1
      ? clips.find((entry) => entry.start > time && entry.start - time < 0.35)
      : undefined;
    const upcoming = next === undefined ? null : { clip: next.clip, time: next.clip.start, opacity: 0 };
    this.sync(upcoming === null ? frames : [...frames, upcoming]);
    const first = frames[0];
    const incoming = frames[1];
    const fade = timelineFade(project, clips, time);
    if (first === undefined) return false;
    const outgoingMedia = this.entries.get(first.clip.id);
    const incomingMedia = incoming === undefined ? undefined : this.entries.get(incoming.clip.id);
    const drive = (playing: boolean): void => {
      outgoingMedia?.play(first, project.scene, playing, fade * (1 - (incoming?.opacity ?? 0)), this.audioContext);
      if (incoming !== undefined) incomingMedia?.play(incoming, project.scene, playing, fade * incoming.opacity, this.audioContext);
    };
    if (preview !== undefined) {
      if (upcoming !== null) this.entries.get(upcoming.clip.id)?.play(upcoming, project.scene, false, 0, this.audioContext);
      drive(preview);
    }
    const waiting = preview === true && (outgoingMedia?.waiting === true || incomingMedia?.waiting === true);
    // Sound must not run ahead of a held picture; the next ready frame resumes both.
    if (waiting) drive(false);
    const incomingReady = incomingMedia !== undefined && incomingMedia.video.readyState >= 2;
    if (waiting && (outgoingMedia === undefined || outgoingMedia.video.readyState < 2 || (incoming !== undefined && !incomingReady))) return true;

    outgoingMedia?.draw(context, project.scene, first, size, backdrop, stageTime, this.fx);
    // An incoming clip with no decoded frame yet would blend toward an empty
    // stage, so the outgoing picture stays whole until it has one.
    if (incoming !== undefined && incomingMedia !== undefined && incomingReady) {
      this.incomingCanvas ??= new OffscreenCanvas(size.width, size.height);
      if (this.incomingCanvas.width !== size.width || this.incomingCanvas.height !== size.height) {
        this.incomingCanvas.width = size.width;
        this.incomingCanvas.height = size.height;
      }
      const layer = this.incomingCanvas.getContext("2d", { alpha: false });
      if (layer !== null) {
        incomingMedia.draw(layer, project.scene, incoming, size, backdrop, stageTime, this.fx);
        context.save();
        context.globalAlpha = incoming.opacity;
        context.drawImage(this.incomingCanvas, 0, 0);
        context.restore();
      }
    } else {
      this.incomingCanvas = null;
    }

    if (fade < 1) {
      context.save();
      context.globalAlpha = 1 - fade;
      context.fillStyle = "#000000";
      context.fillRect(0, 0, size.width, size.height);
      context.restore();
    }
    return waiting;
  }

  close(): void {
    this.sync([]);
    this.dropBackground();
    this.incomingCanvas = null;
    this.fx.close();
    if (this.audioContext !== null) void this.audioContext.close().catch(() => undefined);
    this.audioContext = null;
  }
}
