import { placeOnScreen } from "../domain/devices";
import { readGlb, type ModelPart } from "../domain/glb";
import { cameraFor, layersAt, layoutSlots, multiply, project as projectPoint, type Layer, type Matrix } from "../domain/motionCamera";
import { mediaSize, placeShots, videoTime, type MotionMedia, type MotionModelId, type MotionProject, type PlacedShot, type Shot } from "../domain/motionProject";
import { imageFilterValue, shownMockup, type Size } from "../domain/showcase";
import type { SheetCorner, SheetCorners } from "../domain/studioCamera";
import { newClip } from "../domain/studioProject";
import type { VideoScene } from "../domain/videoScene";
import { decodeBackgroundImage } from "./backgroundLibrary";
import { openMockup, reportMissingMockup } from "./mockupLibrary";
import { MotionGl, type Picture, type StageItem, type StagePass } from "./motionGl";
import { aspectOf, instancesOf, mediaById, modelMatrix, modelScreen, sheetScale, sheetScene, sheetSize, shotBox, shotKeys, subjectOf, type Instance } from "./motionScene";
import { loadTitleFont, paintTitle } from "./motionTitles";
import { recordingSrc } from "./recordingTauri";
import { StudioGl } from "./studioGl";
import { backgroundImageUrl, SceneImage, setMediaTime, StudioMedia } from "./studioMedia";
import { castShadow, paintBackdrop, paintFrame, paintMesh } from "./videoCompositor";

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** How long the shutter stays open at full motion blur, in seconds. */
const shutterSeconds = 1 / 40;
/** Farthest a picture may jump between two moments of a blur before they can be told apart, in pixels. */
const blurStep = 4;

/** How many pictures one frame adds up for `moved` pixels of travel. */
export function blurMoments(moved: number, limit: number): number {
  return moved < 1 ? 1 : Math.min(limit, Math.max(2, Math.ceil(moved / blurStep)));
}

type LoadState = "loading" | "ready" | "failed";

type ImageEntry = {
  readonly media: Extract<MotionMedia, { kind: "image" }>;
  readonly load: Promise<void>;
  image: ImageBitmap | OffscreenCanvas | null;
  state: LoadState;
};
type VideoEntry = { readonly media: Extract<MotionMedia, { kind: "video" }>; readonly source: StudioMedia; time: number; frame: number; failed: boolean };
type ModelEntry = { readonly path: string; readonly load: Promise<void>; parts: readonly ModelPart[] | null; state: LoadState };
type Sheet = { readonly canvas: OffscreenCanvas; readonly context: OffscreenCanvasRenderingContext2D; version: number; signature: readonly unknown[] };

/** Crop, quarter turns, flip and colour, in the order Studio applies them. */
function applyEdits(bitmap: ImageBitmap, media: ImageEntry["media"]): ImageBitmap | OffscreenCanvas {
  const { edits } = media;
  if (edits === null) return bitmap;
  const scale = bitmap.width / media.width;
  const shown = mediaSize(media);
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(shown.width * scale)), Math.max(1, Math.round(shown.height * scale)));
  const context = canvas.getContext("2d");
  if (context === null) return bitmap;
  const turned = edits.quarterTurns % 2 === 1;
  const width = turned ? canvas.height : canvas.width;
  const height = turned ? canvas.width : canvas.height;
  context.imageSmoothingQuality = "high";
  context.translate(canvas.width / 2, canvas.height / 2);
  context.scale(edits.flipHorizontal ? -1 : 1, edits.flipVertical ? -1 : 1);
  context.rotate((edits.quarterTurns * Math.PI) / 2);
  context.filter = imageFilterValue(edits);
  context.drawImage(bitmap, edits.crop.left * bitmap.width, edits.crop.top * bitmap.height, width, height, -width / 2, -height / 2, width, height);
  bitmap.close();
  return canvas;
}

/** The recording alone, with its pointer and clicks: the 3D model is the frame. */
function bareScene(look: VideoScene): VideoScene {
  const scene = sheetScene(look, 1);
  return {
    ...scene,
    scene: { ...scene.scene, cornerRadius: 0 },
    frame: { ...scene.frame, frameEnabled: false, device: null, mockup: null, borderWidth: 0 },
  };
}

function toStage(matrix: Matrix, x: number, y: number, distance: number, stage: Size): SheetCorner {
  const point = projectPoint(matrix, x, y, 0);
  const w = Math.max(0.05, point.w);
  return { x: (point.x / w / 2 + 0.5) * stage.width, y: (0.5 - point.y / w / 2) * stage.height, w: w / distance };
}

function cornersOf(instance: Pick<Instance, "world" | "box">, view: Matrix, distance: number, stage: Size): SheetCorners {
  const matrix = multiply(view, instance.world);
  const x = instance.box.width / 2;
  const y = instance.box.height / 2;
  return [toStage(matrix, -x, y, distance, stage), toStage(matrix, x, y, distance, stage), toStage(matrix, x, -y, distance, stage), toStage(matrix, -x, -y, distance, stage)];
}

/** Farthest travel of a corner between two moments, in pixels. */
export function travelBetween(project: MotionProject, before: Layer, after: Layer, stage: Size): number {
  const aspect = stage.width / stage.height;
  const corners = (layer: Layer): readonly SheetCorners[] => {
    const camera = cameraFor(layer.pose, shotBox(project, layer.shot), aspect);
    const view = multiply(camera.projection, camera.view);
    return instancesOf(project, layer).map((instance) => cornersOf(instance, view, camera.distance, stage));
  };
  const from = corners(before);
  // A corner far outside of the stage moves a lot without showing it.
  const inside = (value: number, limit: number): number => Math.min(limit * 1.5, Math.max(-limit * 0.5, value));
  return Math.max(0, ...corners(after).flatMap((quad, index) => quad.map((corner, side) => {
    const start = from[index]?.[side];
    return start === undefined ? 0 : Math.hypot(
      inside(corner.x, stage.width) - inside(start.x, stage.width),
      inside(corner.y, stage.height) - inside(start.y, stage.height),
    );
  })));
}

/** The shots whose pictures stay ready: the current one and its neighbours. A film that repeats starts over at the first. */
export function nearShots(placed: readonly PlacedShot[], index: number): readonly PlacedShot[] {
  const next = index + 1 < placed.length ? index + 1 : 0;
  return [...new Set([index, next, index - 1])].flatMap((at) => placed[at] ?? []);
}

/** A title needs a shade behind it where the camera leaves no room for it. */
function overPicture(shot: Shot): boolean {
  return shot.focus !== null || shot.keys !== null || shot.layout === "wall" || shot.title?.place === "center";
}

type RendererEvents = {
  /** Something finished loading: draw again. */
  readonly onReady: () => void;
  readonly onMissing: (mediaId: string) => void;
  readonly onBackgroundError?: (url: string) => void;
  readonly onModelError?: (id: MotionModelId) => void;
};

/** Draws a Motion project, in the same way for the preview and for exports. */
export class MotionRenderer {
  private readonly gl = new MotionGl();
  private readonly fx = new StudioGl();
  private readonly backdrop: SceneImage;
  private readonly mockup: SceneImage;
  private readonly images = new Map<string, ImageEntry>();
  private readonly videos = new Map<string, VideoEntry>();
  private readonly sheets = new Map<string, Sheet>();
  private readonly scenes = new Map<string, { readonly look: VideoScene; readonly scale: number; readonly scene: VideoScene }>();
  private model: ModelEntry | null = null;
  /** The file of a model that could not be read. */
  private brokenModel: string | null = null;
  private bare: { readonly look: VideoScene; readonly scene: VideoScene } | null = null;
  private flat: OffscreenCanvas | null = null;
  private plain: OffscreenCanvas | null = null;
  private known: { readonly source: MotionProject; readonly model: boolean; readonly project: MotionProject; readonly placed: readonly PlacedShot[]; readonly keys: Map<Shot, ReturnType<typeof shotKeys>>; readonly wanted: Map<string, number> } | null = null;
  private drawn: Size | null = null;
  private versions = 0;
  private fontReady = false;
  /** Holds an animated background on one picture, which keeps a GIF small. */
  holdBackground = false;

  constructor(
    private readonly events: RendererEvents,
    /** Where a downloaded 3D model lies, or null without it. */
    private readonly modelPath: (id: MotionModelId) => string | null,
  ) {
    this.backdrop = new SceneImage((url) => Promise.resolve(url), events.onReady, events.onBackgroundError ?? ((): void => undefined));
    this.mockup = new SceneImage(openMockup, events.onReady, reportMissingMockup);
  }

  /** Starts the graphics card, and reports whether the 3D stage can use it. */
  prepareEffects(): boolean {
    return this.gl.probe();
  }

  /** False once the stage had to be drawn in its plain form. */
  get effectsAvailable(): boolean {
    return this.gl.available;
  }

  /** Tries failed files again, for example after access to them was granted. */
  retry(): void {
    for (const [id, entry] of this.images) if (entry.state === "failed") this.images.delete(id);
    for (const [id, entry] of this.videos) if (entry.failed) this.dropVideo(id);
    this.brokenModel = null;
    this.backdrop.drop();
  }

  /** @throws with a message for the user when something the look needs cannot be read. */
  async load(source: MotionProject): Promise<void> {
    await this.showBackdrop(source.look).catch((cause: unknown) => {
      throw new Error("The background image could not be loaded. Choose it again or pick another backdrop.", { cause });
    });
    await this.showMockup(source.look).catch((cause: unknown) => {
      throw new Error("The mockup image could not be loaded. Choose it again or use the design without it.", { cause });
    });
    const { project } = this.resolve(source);
    if (project.model !== null) {
      this.showModel(project.model.id);
      const { model } = this;
      await model?.load;
      if (model?.state !== "ready") throw new Error("The 3D device could not be loaded. Download it again or use the design without it.");
    }
    await this.loadFont();
  }

  /** Makes everything `time` shows available, so that an export never writes a half loaded frame. */
  async prime(source: MotionProject, time: number, signal: AbortSignal): Promise<void> {
    const { project, placed } = this.resolve(source);
    const layers = this.layers(project, placed, time);
    this.keepNear(project, placed, layers);
    const visible = [...new Set(layers.flatMap(({ shot }) => shot.media))];
    await Promise.all(visible.map(async (id) => {
      const name = mediaById(project, id)?.name ?? "A picture";
      const image = this.images.get(id);
      if (image !== undefined) {
        await image.load;
        if (image.state === "failed") throw new Error(`“${name}” could not be opened. Choose the file again.`);
      }
      const video = this.videos.get(id);
      if (video !== undefined) {
        video.time = this.timeOf(project, layers, id);
        await video.source.prime(video.time, signal);
        video.frame += 1;
      }
    }));
    signal.throwIfAborted();
  }

  /**
   * Paints the project at `time`. With `playing` set it also drives the videos.
   * Returns true while something visible is still loading or seeking: the caller
   * holds its clock, and the last picture stays on the screen.
   */
  render(context: Context, source: MotionProject, time: number, size: Size, playing?: boolean): boolean {
    this.showBackdrop(source.look).catch(() => undefined);
    this.showMockup(source.look).catch(() => undefined);
    if (!this.fontReady) void this.loadFont().then(this.events.onReady);
    const { project, placed } = this.resolve(source);
    const layers = this.layers(project, placed, time);
    this.keepNear(project, placed, layers);
    if (project.model !== null) this.showModel(project.model.id);
    const waiting = playing !== undefined && this.drive(project, placed, layers, playing);

    const kept = this.drawn?.width === size.width && this.drawn.height === size.height;
    const loading = this.isLoading(project, layers);
    if (loading && kept && playing !== undefined) return true;
    this.drawn = size;

    const { look } = project;
    context.save();
    context.clearRect(0, 0, size.width, size.height);
    paintBackdrop(context, look, this.backdrop.image, size, this.holdBackground ? 0 : time, this.fx);
    context.restore();
    if (loading) return true;

    const pictures = this.paintPictures(project, layers, time, size);
    const stage = this.stage(project, placed, layers, time, size, pictures, playing === true ? 5 : 10);
    if (stage !== null) {
      context.save();
      if (look.frame.shadow > 0) castShadow(context, look, 0, size.height / 1080);
      context.drawImage(stage, 0, 0);
      context.restore();
    }
    for (const layer of layers) {
      // While shots blend, both titles are drawn: the leaving one has already faded.
      paintTitle(context, layer.shot, layer.local, size, overPicture(layer.shot));
    }
    return waiting;
  }

  /** The flat picture behind a media item, for choosing a part of it. False while it loads. */
  paintMedia(context: Context, id: string, size: Size): boolean {
    const video = this.videos.get(id)?.source.video;
    const picture = this.images.get(id)?.image ?? (video !== undefined && video.readyState >= 2 ? video : null);
    if (picture === null) return false;
    context.drawImage(picture, 0, 0, size.width, size.height);
    return true;
  }

  close(): void {
    for (const id of [...this.images.keys()]) this.dropImage(id);
    for (const id of [...this.videos.keys()]) this.dropVideo(id);
    this.sheets.clear();
    this.backdrop.drop();
    this.mockup.drop();
    this.model = null;
    this.flat = null;
    this.plain = null;
    this.gl.close();
    this.fx.close();
  }

  /* ---------------------------------------------------------------- loading */

  private showBackdrop(look: VideoScene): Promise<void> {
    // A failed image stays failed until `retry`.
    return this.backdrop.show(backgroundImageUrl(look));
  }

  private showMockup(look: VideoScene): Promise<void> {
    return this.mockup.show(shownMockup(look.frame)?.path ?? null);
  }

  private async loadFont(): Promise<void> {
    if (this.fontReady) return;
    this.fontReady = true;
    await loadTitleFont();
  }

  private showModel(id: MotionModelId): void {
    const path = this.modelPath(id);
    if (path === null || this.model?.path === path) return;
    const read = async (): Promise<readonly ModelPart[]> => {
      const response = await fetch(recordingSrc(path));
      if (!response.ok) throw new Error(`Model request failed (${String(response.status)})`);
      return readGlb(await response.arrayBuffer());
    };
    const entry: ModelEntry = {
      path,
      parts: null,
      state: "loading",
      load: read().then((parts) => {
        entry.parts = parts;
        entry.state = "ready";
      }).catch(() => {
        entry.state = "failed";
        if (this.model !== entry) return;
        this.brokenModel = path;
        this.model = null;
        this.events.onModelError?.(id);
        this.events.onReady();
      }).then(() => { if (this.model === entry) this.events.onReady(); }),
    };
    this.model = entry;
  }

  private showImage(media: ImageEntry["media"]): void {
    const known = this.images.get(media.id);
    if (known?.media.path === media.path && known.media.edits === media.edits) return;
    this.dropImage(media.id);
    const entry: ImageEntry = {
      media,
      image: null,
      state: "loading",
      load: decodeBackgroundImage(recordingSrc(media.path)).then((bitmap) => {
        if (this.images.get(media.id) !== entry) { bitmap.close(); return; }
        entry.image = applyEdits(bitmap, media);
        entry.state = "ready";
      }).catch(() => {
        entry.state = "failed";
        if (this.images.get(media.id) === entry) this.events.onMissing(media.id);
      }).then(() => { if (this.images.get(media.id) === entry) this.events.onReady(); }),
    };
    this.images.set(media.id, entry);
  }

  private showVideo(media: VideoEntry["media"]): void {
    const known = this.videos.get(media.id);
    if (known?.media.recording.videoPath === media.recording.videoPath) return;
    this.dropVideo(media.id);
    const entry: VideoEntry = {
      media,
      time: 0,
      frame: 0,
      failed: false,
      source: new StudioMedia(media.recording, () => {
        entry.frame += 1;
        this.events.onReady();
      }, () => {
        entry.failed = true;
        this.events.onMissing(media.id);
        this.events.onReady();
      }),
    };
    this.videos.set(media.id, entry);
  }

  private dropImage(id: string): void {
    const image = this.images.get(id)?.image;
    if (image instanceof ImageBitmap) image.close();
    this.images.delete(id);
  }

  private dropVideo(id: string): void {
    this.videos.get(id)?.source.close();
    this.videos.delete(id);
  }

  /** Large pictures only stay in memory while their shot is near. */
  private keepNear(project: MotionProject, placed: readonly PlacedShot[], layers: readonly Layer[]): void {
    const near = new Set(nearShots(placed, layers.at(-1)?.index ?? 0).flatMap(({ shot }) => shot.media));
    for (const id of [...this.images.keys()]) if (!near.has(id) || mediaById(project, id)?.kind !== "image") this.dropImage(id);
    for (const id of [...this.videos.keys()]) if (!near.has(id) || mediaById(project, id)?.kind !== "video") this.dropVideo(id);
    for (const id of [...this.sheets.keys()]) if (!near.has(id)) this.sheets.delete(id);
    for (const id of near) {
      const media = mediaById(project, id);
      if (media?.kind === "image") this.showImage(media);
      if (media?.kind === "video") this.showVideo(media);
    }
  }

  private isLoading(project: MotionProject, layers: readonly Layer[]): boolean {
    if (project.model !== null && this.model?.state !== "ready") return true;
    return layers.some(({ shot }) => shot.media.some((id) => {
      const video = this.videos.get(id);
      return this.images.get(id)?.state === "loading" || (video !== undefined && !video.failed && video.source.video.readyState < 2);
    }));
  }

  /* ---------------------------------------------------------------- planning */

  /** Without its download, a design with a 3D model shows its drawn frame. */
  private resolve(source: MotionProject): NonNullable<MotionRenderer["known"]> {
    const path = source.model === null ? null : this.modelPath(source.model.id);
    const model = path !== null && path !== this.brokenModel && this.gl.available;
    if (this.known?.source !== source || this.known.model !== model) {
      this.known = {
        source,
        model,
        project: model || source.model === null ? source : { ...source, model: null },
        placed: placeShots(source.shots),
        keys: new Map(),
        wanted: new Map(),
      };
    }
    return this.known;
  }

  private layers(project: MotionProject, placed: readonly PlacedShot[], time: number): readonly Layer[] {
    return layersAt(project, placed, time, (shot) => {
      const keys = this.known?.keys.get(shot) ?? shotKeys(project, shot);
      this.known?.keys.set(shot, keys);
      return keys;
    });
  }

  /** A video has one picture at a time, so where two shots share one the arriving shot decides. */
  private timeOf(project: MotionProject, layers: readonly Layer[], id: string): number {
    const layer = layers.findLast(({ shot }) => shot.media.includes(id));
    return layer === undefined ? 0 : videoTime(project, layer.index, id, layer.local);
  }

  private drive(project: MotionProject, placed: readonly PlacedShot[], layers: readonly Layer[], playing: boolean): boolean {
    let waiting = false;
    const follow = (entry: VideoEntry, time: number, moving: boolean): void => {
      const { video, camera, source } = entry.source;
      const last = source.durationSeconds - 1.5 / Math.max(1, source.fps);
      setMediaTime(video, time, moving && time < last);
      const cameraTime = time - (source.cameraOffsetSeconds ?? 0);
      if (camera !== null) setMediaTime(camera, Math.max(0, cameraTime), moving && cameraTime >= 0 && time < last);
    };
    const upcoming = (layers.at(-1)?.index ?? 0) + 1;
    for (const [id, entry] of this.videos) {
      if (layers.some(({ shot }) => shot.media.includes(id))) {
        entry.time = this.timeOf(project, layers, id);
        follow(entry, entry.time, playing);
        waiting ||= playing && !entry.failed && entry.source.waiting;
      } else if (placed[upcoming]?.shot.media.includes(id) === true) {
        follow(entry, videoTime(project, upcoming, id, 0), false);
      } else {
        follow(entry, entry.time, false);
      }
    }
    if (waiting) for (const entry of this.videos.values()) follow(entry, entry.time, false);
    return waiting;
  }

  /** How high the subject of a picture gets in any shot, in pixels. */
  private wantedHeight(project: MotionProject, media: MotionMedia, stage: Size): number {
    const key = `${media.id}:${String(stage.height)}`;
    const found = this.known?.wanted.get(key);
    if (found !== undefined) return found;
    const heights = project.shots.filter((shot) => shot.media.includes(media.id)).map((shot) => {
      const box = shotBox(project, shot);
      const slots = layoutSlots(shot.layout, shot.media.length, box, aspectOf(project));
      const scale = Math.max(...slots.filter((slot) => shot.media[slot.item % shot.media.length] === media.id).map((slot) => slot.scale), 0.1);
      const zoom = Math.max(...shotKeys(project, shot).map((entry) => entry.pose.zoom));
      return box.height * scale * zoom;
    });
    const wanted = Math.max(0.1, ...heights) * stage.height * 1.1;
    this.known?.wanted.set(key, wanted);
    return wanted;
  }

  /* ---------------------------------------------------------------- pictures */

  private paintPictures(project: MotionProject, layers: readonly Layer[], time: number, stage: Size): ReadonlyMap<string, Picture> {
    const pictures = new Map<string, Picture>();
    for (const id of new Set(layers.flatMap(({ shot }) => shot.media))) {
      const media = mediaById(project, id);
      if (media === undefined) continue;
      const picture = project.model === null ? this.paintSheet(project, media, time, stage) : this.paintScreen(project, media, time, stage);
      if (picture !== null) pictures.set(id, picture);
    }
    return pictures;
  }

  /** The canvas of a picture, and whether it has to be painted. A canvas keeps its content while nothing changed. */
  private sheet(id: string, size: Size, signature: readonly unknown[]): { readonly sheet: Sheet; readonly stale: boolean } | null {
    let sheet = this.sheets.get(id);
    if (sheet?.canvas.width !== size.width || sheet.canvas.height !== size.height) {
      const canvas = new OffscreenCanvas(size.width, size.height);
      const context = canvas.getContext("2d");
      if (context === null) return null;
      context.imageSmoothingQuality = "high";
      sheet = { canvas, context, version: 0, signature: [] };
      this.sheets.set(id, sheet);
    }
    const { signature: before } = sheet;
    const stale = before.length !== signature.length || signature.some((part, index) => part !== before[index]);
    if (stale) {
      this.versions += 1;
      sheet.version = this.versions;
      sheet.signature = signature;
    }
    return { sheet, stale };
  }

  /** What the picture itself shows now: a decoded image, or a moment of a video. */
  private content(id: string): readonly unknown[] | null {
    const image = this.images.get(id);
    if (image !== undefined) return image.image === null ? null : [image.image];
    const video = this.videos.get(id);
    if (video === undefined || video.source.video.readyState < 2) return null;
    return [video.source, video.frame, video.time, video.source.track];
  }

  private paintSheet(project: MotionProject, media: MotionMedia, time: number, stage: Size): Picture | null {
    const content = this.content(media.id);
    if (content === null) return null;
    const { look } = project;
    const subject = subjectOf(project, media);
    const natural = mediaSize(media);
    const size = sheetSize(look, natural, subject, this.wantedHeight(project, media, stage));
    const lead = project.shots.find((shot) => shot.media.includes(media.id));
    const height = lead === undefined ? 0.8 : shotBox(project, lead).height;
    const scale = sheetScale(size, { width: height * subject.ratio, height });
    let known = this.scenes.get(media.id);
    if (known?.look !== look || known.scale !== scale) {
      known = { look, scale, scene: sheetScene(look, scale) };
      this.scenes.set(media.id, known);
    }
    const found = this.sheet(media.id, size, [known.scene, this.mockup.image, ...content]);
    if (found === null) return null;
    const { sheet, stale } = found;
    const picture = { key: media.id, version: sheet.version, canvas: sheet.canvas };
    if (!stale) return picture;
    const image = this.images.get(media.id)?.image ?? null;
    if (image !== null) {
      paintFrame(sheet.context, known.scene, {
        media: image,
        mediaSize: natural,
        background: null,
        mockup: this.mockup.image,
        camera: null,
        cursor: null,
        clicks: [],
        keystrokes: [],
      }, size, [], 0, this.fx);
    } else {
      this.drawVideo(sheet.context, media.id, known.scene, size, time);
    }
    return picture;
  }

  /** The picture as the screen of a 3D model shows it. */
  private paintScreen(project: MotionProject, media: MotionMedia, time: number, stage: Size): Picture | null {
    const { model } = project;
    const content = this.content(media.id);
    if (content === null || model === null) return null;
    const screen = modelScreen(model);
    const natural = mediaSize(media);
    const placed = placeOnScreen(natural, { x: 0, y: 0, ...screen }, model);
    const share = screen.height * unitOf(modelMatrix(model, 1));
    const wanted = Math.pow(2, Math.ceil(Math.log2(Math.max(240, this.wantedHeight(project, media, stage) * share)) * 2) / 2);
    const sharpest = natural.height * (screen.height / placed.height);
    const height = Math.min(wanted, sharpest, 4096, (4096 * screen.height) / screen.width);
    const size = { width: Math.max(2, Math.round((height * screen.width) / screen.height)), height: Math.max(2, Math.round(height)) };
    const found = this.sheet(media.id, size, [project.look, model.fit, model.focusX, model.focusY, model.id, model.sideways, ...content]);
    if (found === null) return null;
    const { sheet: { canvas, context, version }, stale } = found;
    const picture = { key: media.id, version, canvas };
    if (!stale) return picture;
    const scale = size.height / screen.height;
    let source: CanvasImageSource | null = this.images.get(media.id)?.image ?? null;
    if (source === null) {
      const flat = {
        width: Math.max(2, Math.round(Math.min(natural.width, placed.width * scale))),
        height: Math.max(2, Math.round(Math.min(natural.height, placed.height * scale))),
      };
      this.flat = resized(this.flat, flat);
      const drawing = this.flat.getContext("2d");
      if (drawing === null) return null;
      if (this.bare?.look !== project.look) this.bare = { look: project.look, scene: bareScene(project.look) };
      this.drawVideo(drawing, media.id, this.bare.scene, flat, time);
      source = this.flat;
    }
    context.fillStyle = "#000000";
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(source, placed.x * scale, placed.y * scale, placed.width * scale, placed.height * scale);
    return picture;
  }

  private drawVideo(context: OffscreenCanvasRenderingContext2D, id: string, scene: VideoScene, size: Size, time: number): void {
    const entry = this.videos.get(id);
    if (entry === undefined) return;
    const clip = newClip(entry.media.recording, id);
    entry.source.draw(context, scene, { clip, time: entry.time, opacity: 1 }, size, { background: null, mockup: this.mockup.image }, time, this.fx);
  }

  /* ---------------------------------------------------------------- stage */

  private stage(
    project: MotionProject,
    placed: readonly PlacedShot[],
    layers: readonly Layer[],
    time: number,
    size: Size,
    pictures: ReadonlyMap<string, Picture>,
    blurLimit: number,
  ): OffscreenCanvas | null {
    const pass = (layer: Layer, weight: number): StagePass => {
      const items = instancesOf(project, layer).flatMap((instance): readonly StageItem[] => {
        const picture = pictures.get(instance.media.id);
        return picture === undefined ? [] : [{
          picture, world: instance.world, box: instance.box, opacity: instance.opacity, model: this.modelItem(project, instance),
        }];
      });
      return { weight: weight * layer.opacity, camera: cameraFor(layer.pose, shotBox(project, layer.shot), size.width / size.height), items };
    };
    const passes = this.moments(project, placed, layers, time, size, blurLimit)
      .flatMap((moment, _, all) => moment.map((layer) => pass(layer, 1 / all.length)));
    const drawn = this.gl.render(size, passes, { depth: project.depth, shine: project.shine }, new Set(this.sheets.keys()));
    return drawn ?? this.plainStage(layers.map((layer) => pass(layer, 1)), size);
  }

  private modelItem(project: MotionProject, instance: Instance): StageItem["model"] {
    const parts = this.model?.parts ?? null;
    if (project.model === null || parts === null) return null;
    const { finish, sideways } = project.model;
    const screen = modelScreen(project.model);
    return { parts, place: modelMatrix(project.model, instance.box.height), finish, sideways, ratio: screen.width / screen.height };
  }

  /** The moments one frame adds up, so that fast camera moves blur as they do on film. */
  private moments(
    project: MotionProject,
    placed: readonly PlacedShot[],
    layers: readonly Layer[],
    time: number,
    size: Size,
    limit: number,
  ): readonly (readonly Layer[])[] {
    const shutter = shutterSeconds * (project.motionBlur / 100);
    const after = layers.at(-1);
    if (shutter <= 0 || after === undefined) return [layers];
    // The shutter never reaches back over a cut.
    const open = Math.max(placed[after.index]?.start ?? 0, time - shutter);
    const before = this.layers(project, placed, open).at(-1);
    if (before === undefined || open >= time) return [layers];
    const count = this.gl.moments(blurMoments(travelBetween(project, before, after, size), limit));
    if (count < 2) return [layers];
    return Array.from({ length: count }, (_, index) => index === count - 1 ? layers : this.layers(project, placed, open + ((time - open) * index) / (count - 1)));
  }

  /** Without a graphics card: flat pictures in perspective, without blur, shine and 3D models. */
  private plainStage(passes: readonly StagePass[], size: Size): OffscreenCanvas | null {
    this.plain = resized(this.plain, size);
    const context = this.plain.getContext("2d");
    if (context === null) return null;
    context.clearRect(0, 0, size.width, size.height);
    for (const { camera, items, weight } of passes) {
      const view = multiply(camera.projection, camera.view);
      const depth = (item: StageItem): number => projectPoint(multiply(view, item.world), 0, 0, 0).w;
      for (const item of [...items].sort((a, b) => depth(b) - depth(a))) {
        const corners = cornersOf(item, view, camera.distance, size);
        if (corners.some((corner) => corner.w * camera.distance <= 0.05)) continue;
        context.save();
        context.globalAlpha = weight * item.opacity;
        paintMesh(context, item.picture.canvas, corners);
        context.restore();
      }
    }
    return this.plain;
  }
}

/** How much a matrix enlarges. */
function unitOf(matrix: Matrix): number {
  return Math.hypot(matrix[0] ?? 0, matrix[1] ?? 0, matrix[2] ?? 0);
}

function resized(canvas: OffscreenCanvas | null, size: Size): OffscreenCanvas {
  return canvas?.width === size.width && canvas.height === size.height ? canvas : new OffscreenCanvas(size.width, size.height);
}
