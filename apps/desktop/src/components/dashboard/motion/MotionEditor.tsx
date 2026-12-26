import { save as chooseDestination } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { hasFixedPace, joinSeconds, layoutSlots, poseAt, sharpnessOf, softBelow } from "../../../domain/motionCamera";
import {
  insertShot, mediaSize, motionModels, moveShot, newId, newShot, outputSize, patchShot, placeShots, projectSeconds, removeMedia, removeShot,
  replaceMedia, saveMotionProject, shotIndexAt, shotLimit, zoomRange,
  type Keyframe, type MotionModelId, type MotionProject, type Pose, type Shot,
} from "../../../domain/motionProject";
import { formatDuration } from "../../../domain/recording";
import { frameForLook, mergeMediaItems, shownMockup, type Look, type MediaItem } from "../../../domain/showcase";
import { loadBackgroundLibrary, pickBackgroundImage, rememberBackgroundImage } from "../../../lib/backgroundLibrary";
import { SIZE_TARGETS, exportSummary, formatMegabytes, targetBytesFor, type SizeTarget } from "../../../lib/exportSize";
import { registerLive } from "../../../lib/liveEditors";
import { useMockupFile } from "../../../lib/mockupLibrary";
import { packState, usePacks } from "../../../lib/mockupPacks";
import { prefersReducedMotion } from "../../../lib/motion";
import { estimatedGifBytes, exportMotion, largeGif } from "../../../lib/motionExport";
import { changedStudioStyle, pickMotionMedia } from "../../../lib/motionMedia";
import { aspectOf, mediaById, shotBox, shotKeys, subjectOf } from "../../../lib/motionScene";
import { spaceTogglesPlayback } from "../../../lib/playbackKeys";
import { describeInvokeError } from "../../../lib/tauri";
import { useUndoable } from "../../../lib/useUndoable";
import { canEncodeVideo, type ExportFormat } from "../../../lib/videoExport";
import { Add, ChevronDown, Copy, Delete, Download, Film, Image, Palette, Pause, Play } from "../../icons";
import { Button } from "../../ui/Button";
import { IconButton } from "../../ui/IconButton";
import { Notice } from "../../ui/Notice";
import { PanelTabs } from "../../ui/PanelTabs";
import { Select } from "../../ui/Select";
import { KeyPanel } from "./KeyPanel";
import { MediaPanel } from "./MediaPanel";
import { ShotPanel } from "./ShotPanel";
import { limitLength, ShotTimeline } from "./ShotTimeline";
import { StylePanel } from "./StylePanel";
import { lastMoment, useMotionPlayer } from "./useMotionPlayer";

type PanelTab = "shot" | "media" | "style";

const panelTabs: readonly { id: PanelTab; label: string; ariaLabel: string; icon: React.ReactNode }[] = [
  { id: "shot", label: "Shot", ariaLabel: "Show Shot controls", icon: <Film aria-hidden="true" size={14} /> },
  { id: "media", label: "Media", ariaLabel: "Show Media controls", icon: <Image aria-hidden="true" size={14} /> },
  { id: "style", label: "Style", ariaLabel: "Show Style controls", icon: <Palette aria-hidden="true" size={14} /> },
];

const saveDelay = 400;
/** Degrees the camera turns for each pixel of a drag. */
const turnPerPixel = 0.4;

const within = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

export function limitPose(pose: Pose): Pose {
  return {
    yaw: within(pose.yaw, -180, 180),
    pitch: within(pose.pitch, -85, 85),
    roll: within(pose.roll, -180, 180),
    zoom: within(pose.zoom, zoomRange.min, zoomRange.max),
    x: within(pose.x, -4, 5),
    y: within(pose.y, -4, 5),
  };
}

type MotionEditorProps = {
  initial: MotionProject;
  onHome: () => void;
};

/** Edits, plays and exports one Motion film. Give it a new `key` for another project. */
export function MotionEditor({ initial, onHome }: MotionEditorProps): React.JSX.Element {
  const { value: project, update, undo, redo } = useUndoable(initial);
  const [selectedId, setSelectedId] = useState(initial.shots[0]?.id ?? "");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [tab, setTab] = useState<PanelTab>("shot");
  const [status, setStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [askGif, setAskGif] = useState(false);
  const [sizeTarget, setSizeTarget] = useState<SizeTarget>("original");
  const [encodeReady, setEncodeReady] = useState<boolean | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickingImage, setPickingImage] = useState(false);
  const [backgroundImages, setBackgroundImages] = useState<readonly MediaItem[]>([]);
  const exportAbort = useRef<AbortController | null>(null);
  const drag = useRef<{ x: number; y: number; pose: Pose } | null>(null);

  const packs = usePacks();
  const packsRef = useRef(packs);
  packsRef.current = packs;
  const modelPath = useCallback((id: MotionModelId): string | null => {
    const pack = motionModels.find((model) => model.id === id)?.pack;
    return pack === undefined ? null : packState(packsRef.current, pack).path;
  }, []);

  const placed = useMemo(() => placeShots(project.shots), [project.shots]);
  const duration = projectSeconds(project);
  const selected = placed.find(({ shot }) => shot.id === selectedId) ?? placed[0];
  const shot = selected?.shot;
  const keys = useMemo(() => shot === undefined ? [] : shotKeys(project, shot), [project, shot]);
  const activeKey = shot?.keys == null ? null : keys.find((key) => key.id === selectedKey) ?? null;

  const mockup = shownMockup(project.look.frame);
  const mockupMissing = useMockupFile(mockup?.path ?? null)?.status === "missing";
  // A mockup file that is gone leaves the plain picture; the project still remembers it.
  const whole = useMemo(() => mockupMissing
    ? { ...project, look: { ...project.look, frame: { ...project.look.frame, mockup: null } } }
    : project, [mockupMissing, project]);
  // While one keyframe is adjusted, the shot before it must not blend into the picture.
  const posed = useMemo(() => activeKey === null || shot === undefined ? whole : patchShot(whole, shot.id, { join: "cut" }), [activeKey, shot, whole]);

  const [adjusting, setAdjusting] = useState(false);
  const player = useMotionPlayer({
    project: adjusting ? posed : whole,
    held: exporting,
    modelPath,
    onModelError: () => setStatus("The 3D device could not be read. Delete its download under Style and get it again."),
    onRest: (time) => setSelectedId(placed[shotIndexAt(placed, time)]?.shot.id ?? selectedId),
  });
  const { time, playing, missing, place, retry } = player;
  useEffect(() => setAdjusting(!playing && activeKey !== null), [activeKey, playing]);

  /* Saving ------------------------------------------------------------------ */

  const latest = useRef(project);
  latest.current = project;
  const saved = useRef(initial.revision === 0 ? null : initial);
  const revision = useRef(initial.revision);
  const save = useCallback((): void => {
    if (saved.current === latest.current) return;
    try {
      const written = saveMotionProject(window.localStorage, { ...latest.current, revision: revision.current }, Date.now());
      revision.current = written.revision;
      saved.current = latest.current;
    } catch {
      setStatus("There is no room left to save this film. Delete one you no longer need.");
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(save, saveDelay);
    return (): void => window.clearTimeout(timer);
  }, [project, save]);
  useEffect(() => save, [save]);

  // AI control edits the open film through these, so the user can undo it.
  const isExporting = useRef(exporting);
  isExporting.current = exporting;
  useEffect(() => registerLive("motion", {
    id: initial.id,
    read: () => latest.current,
    apply: (next) => flushSync(() => update(next)),
    busy: () => isExporting.current ? "The user is exporting this film. Try again when that has finished." : null,
  }), [initial.id, update]);

  /* Files ------------------------------------------------------------------- */

  useEffect(() => {
    void canEncodeVideo().then(setEncodeReady);
    return (): void => exportAbort.current?.abort();
  }, []);

  const firstBackground = useRef(initial.look.scene.background);
  useEffect(() => {
    const lifetime = { active: true };
    const background = firstBackground.current;
    void loadBackgroundLibrary(window.localStorage, background.kind === "image" ? [background.path] : []).then((images) => {
      if (!lifetime.active) return;
      setBackgroundImages(images);
      retry();
    });
    return (): void => { lifetime.active = false; };
  }, [retry]);

  const modelPack = motionModels.find(({ id }) => id === project.model?.id)?.pack;
  const modelFile = modelPack === undefined ? null : packState(packs, modelPack).path;
  useEffect(() => { if (modelFile !== null) retry(); }, [modelFile, retry]);

  /* The playhead ------------------------------------------------------------ */

  // Every edit keeps the playhead inside the shot that is being edited, also
  // when the edit was an undo that moved or removed shots.
  useEffect(() => {
    if (playing || selected === undefined || (time >= selected.start && time < selected.end)) return;
    if (time >= duration && selected === placed.at(-1)) return;
    place(time < selected.start ? selected.start : Math.max(selected.start, selected.end - 0.001));
    // Seeking already picks the shot under the playhead, so only edits matter here.
  }, [placed]);

  function seek(next: number): void {
    const at = within(next, 0, duration);
    setSelectedKey(null);
    setSelectedId(placed[shotIndexAt(placed, at)]?.shot.id ?? selectedId);
    place(at);
  }

  /** Selects a shot where the previous one has left the picture. */
  function show(target: MotionProject, id: string): void {
    const entries = placeShots(target.shots);
    const index = entries.findIndex((entry) => entry.shot.id === id);
    const entry = entries[index];
    if (entry === undefined) return;
    setSelectedKey(null);
    setSelectedId(id);
    place(entry.start + joinSeconds(entry.shot, entries[index - 1]?.shot));
  }

  function togglePlay(): void {
    if (exporting) return;
    if (playing) player.pause();
    else { setSelectedKey(null); player.play(); }
  }

  /* Editing ----------------------------------------------------------------- */

  function changeShot(patch: Partial<Shot>, { control = Object.keys(patch).join(), preview = false }: { readonly control?: string; readonly preview?: boolean } = {}): void {
    if (selected === undefined) return;
    const next = patchShot(project, selected.shot.id, patch);
    update(next, `${selected.shot.id}:${control}`);
    if (!preview || prefersReducedMotion()) return;
    setSelectedKey(null);
    // A change to how the shot begins needs the end of the one before it.
    player.play({ from: patch.join === undefined ? selected.start : selected.start - 0.4, until: lastMoment(next, selected.shot.id) });
  }

  function changeKeys(next: readonly Keyframe[], control?: string): void {
    changeShot({ keys: [...next] }, control === undefined ? {} : { control });
  }

  function selectKey(id: string): void {
    const key = keys.find((entry) => entry.id === id);
    if (key === undefined || selected === undefined) return;
    setTab("shot");
    setSelectedKey(id);
    placeAt(key.at);
  }

  function placeAt(at: number): void {
    if (selected !== undefined) place(Math.min(selected.start + at * selected.shot.seconds, Math.max(selected.start, selected.end - 0.001)));
  }

  function changeKey(id: string, patch: Partial<Keyframe>, control: string): void {
    changeKeys(keys.map((key) => key.id === id ? { ...key, ...patch } : key), `${id}:${control}`);
    if (patch.at !== undefined) placeAt(patch.at);
  }

  function addKey(): void {
    if (selected === undefined) return;
    const at = within((time - selected.start) / selected.shot.seconds, 0, 1);
    const near = keys.find((key) => Math.abs(key.at - at) < 0.01);
    if (near !== undefined) { selectKey(near.id); return; }
    const key: Keyframe = { id: newId(), at, pose: limitPose(poseAt(keys, at)), ease: "glide", through: true };
    changeKeys([...keys, key]);
    setSelectedKey(key.id);
  }

  function editByHand(): void {
    const [first] = keys;
    changeKeys(keys);
    if (first !== undefined) { setSelectedKey(first.id); placeAt(first.at); }
  }

  function smoothen(): void {
    update({ ...project, shots: project.shots.map((entry) => ({ ...entry, pace: "smooth" as const })) });
  }

  function addShot(copy: boolean): void {
    if (shot === undefined) return;
    const added = copy ? { ...shot, id: newId() } : newShot(shot.media, { join: "glide", layout: shot.layout });
    const next = insertShot(project, shot.id, added);
    update(next);
    show(next, added.id);
  }

  function reorder(by: -1 | 1): void {
    if (shot === undefined) return;
    const next = moveShot(project, shot.id, by);
    update(next);
    show(next, shot.id);
  }

  function deleteShot(): void {
    if (shot === undefined) return;
    const index = project.shots.indexOf(shot);
    const next = removeShot(project, shot.id);
    const neighbour = next.shots[Math.min(index, next.shots.length - 1)];
    update(next);
    if (neighbour !== undefined) show(next, neighbour.id);
  }

  async function addMedia(): Promise<void> {
    if (picking) return;
    setPicking(true);
    setStatus(null);
    try {
      const items = await pickMotionMedia();
      if (items.length > 0) update((current) => ({ ...current, media: [...current.media, ...items].slice(0, 40) }));
    } catch (error: unknown) {
      setStatus(describeInvokeError(error, "Those files could not be opened"));
    } finally {
      setPicking(false);
    }
  }

  async function chooseAgain(id: string): Promise<void> {
    if (picking) return;
    setPicking(true);
    setStatus(null);
    try {
      const [item] = await pickMotionMedia(false);
      if (item === undefined) return;
      update((current) => replaceMedia(current, id, item));
      retry();
    } catch (error: unknown) {
      setStatus(describeInvokeError(error, "That file could not be opened"));
    } finally {
      setPicking(false);
    }
  }

  async function chooseBackground(): Promise<void> {
    if (pickingImage) return;
    setPickingImage(true);
    setStatus(null);
    try {
      const item = await pickBackgroundImage();
      if (item === null) return;
      rememberBackgroundImage(window.localStorage, item.path);
      setBackgroundImages((current) => mergeMediaItems(current, [item]));
      update((current) => ({
        ...current,
        look: { ...current.look, scene: { ...current.look.scene, backgroundEnabled: true, background: { kind: "image", path: item.path, url: item.url } } },
      }));
      retry();
    } catch (error: unknown) {
      setStatus(describeInvokeError(error, "That image could not be used as a background"));
    } finally {
      setPickingImage(false);
    }
  }

  function applyLook(look: Look): void {
    const { scene, frame } = project.look;
    update({ ...project, look: { ...project.look, scene: { ...scene, backgroundEnabled: true, ...look.scene }, frame: frameForLook(frame, look) } });
  }

  /* Studio ------------------------------------------------------------------ */

  const { origin } = project;
  const newStyle = useMemo(() => changedStudioStyle(window.localStorage, origin), [origin]);
  function answerStudio(take: boolean): void {
    if (newStyle === null || origin === null) return;
    const look = take ? { ...project.look, scene: { ...newStyle.scene, backgroundEnabled: true }, frame: newStyle.frame } : project.look;
    update({ ...project, look, origin: { ...origin, style: newStyle } });
  }

  /* Turning a keyframe on the preview --------------------------------------- */

  function beginDrag(event: React.PointerEvent<HTMLCanvasElement>): void {
    if (event.button !== 0 || exporting || drag.current !== null) return;
    if (activeKey === null || playing) { togglePlay(); return; }
    if ("setPointerCapture" in event.currentTarget) event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, pose: activeKey.pose };
  }

  function dragTo(event: React.PointerEvent<HTMLCanvasElement>): void {
    if (drag.current === null || activeKey === null || shot === undefined) return;
    const { x, y, pose } = drag.current;
    const [right, down] = [event.clientX - x, event.clientY - y];
    const box = shotBox(project, shot);
    const next = event.shiftKey
      ? { ...pose, x: pose.x - right / (player.stageBox.height * box.width * pose.zoom), y: pose.y - down / (player.stageBox.height * box.height * pose.zoom) }
      : { ...pose, yaw: pose.yaw + right * turnPerPixel, pitch: pose.pitch - down * turnPerPixel };
    changeKey(activeKey.id, { pose: limitPose(next) }, "drag");
  }

  const endDrag = (): void => { drag.current = null; };

  /* Keyboard ---------------------------------------------------------------- */

  const shortcuts = useRef({ togglePlay, undo, redo, exporting });
  shortcuts.current = { togglePlay, undo, redo, exporting };
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      const now = shortcuts.current;
      if (event.defaultPrevented || now.exporting) return;
      if (event.ctrlKey || event.metaKey) {
        const key = event.key.toLowerCase();
        if (event.altKey || (key !== "z" && key !== "y")) return;
        event.preventDefault();
        if (key === "y" || event.shiftKey) now.redo();
        else now.undo();
        return;
      }
      if (event.code !== "Space" || event.repeat || event.altKey) return;
      if (!(event.target instanceof Element) || !spaceTogglesPlayback(event.target)) return;
      event.preventDefault();
      now.togglePlay();
    }
    window.addEventListener("keydown", onKeyDown);
    return (): void => window.removeEventListener("keydown", onKeyDown);
  }, []);

  /* Export ------------------------------------------------------------------ */

  async function runExport(format: ExportFormat, checked = false): Promise<void> {
    if (exportAbort.current !== null) return;
    if (format === "gif" && !checked && estimatedGifBytes(project) > largeGif) { setAskGif(true); return; }
    setAskGif(false);
    const controller = new AbortController();
    exportAbort.current = controller;
    player.pause();
    save();
    setStatus(null);
    try {
      const destination = await chooseDestination({
        defaultPath: `capkit-motion.${format}`,
        filters: [{ name: format === "gif" ? "GIF" : "MP4", extensions: [format] }],
      });
      if (destination === null) return;
      controller.signal.throwIfAborted();
      setProgress(0);
      setExporting(true);
      const targetBytes = format === "mp4" ? targetBytesFor(sizeTarget) : null;
      const result = await exportMotion({ project: whole, destination, format, targetBytes, modelPath, signal: controller.signal, onProgress: setProgress });
      setStatus(exportSummary(result.dimensions, result.size, targetBytes));
    } catch (error: unknown) {
      setStatus(controller.signal.aborted ? "Export cancelled" : describeInvokeError(error, "That export could not be produced"));
    } finally {
      setExporting(false);
      exportAbort.current = null;
    }
  }

  const soft = useMemo(() => {
    if (shot === undefined) return false;
    const box = shotBox(project, shot);
    const slots = layoutSlots(shot.layout, shot.media.length, box, aspectOf(project));
    return shot.media.some((id, index) => {
      const media = mediaById(project, id);
      const slot = slots[index];
      return media !== undefined && slot !== undefined
        && sharpnessOf(keys, mediaSize(media), subjectOf(project, media), slot, box, outputSize(project).height) < softBelow;
    });
  }, [keys, project, shot]);

  const lost = project.shots.flatMap((entry) => entry.media).find((id) => missing.has(id));
  const background = project.look.scene.background;
  const backgroundBroken = project.look.scene.backgroundEnabled && background.kind === "image" && background.url === player.failedBackground;
  const cannotExport = exporting || lost !== undefined;
  const index = shot === undefined ? 0 : project.shots.indexOf(shot);

  return (
    <section aria-labelledby="motion-title" className="flex h-full flex-col overflow-hidden p-2.5 xl:p-3">
      <h1 className="sr-only" id="motion-title">Motion</h1>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] gap-3">
        <main aria-label="Motion preview" className="surface-panel flex min-h-0 min-w-0 flex-col overflow-hidden rounded-panel">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-content/10 px-2.5 py-2">
            <IconButton disabled={exporting} label="Back to all films" onClick={() => { save(); onHome(); }}>
              <ChevronDown aria-hidden="true" className="rotate-90" size={14} />
            </IconButton>
            <input
              aria-label="Name of this film"
              className="focus-ring transition-control h-7 w-36 min-w-0 rounded-control bg-transparent px-2 text-body font-medium text-content placeholder:text-content/45 hover:bg-content/6 focus:bg-content/6"
              disabled={exporting}
              maxLength={80}
              placeholder="Untitled film"
              value={project.name}
              onChange={(event) => update({ ...project, name: event.target.value }, "name")}
            />
            <Button aria-label={playing ? "Pause the preview" : "Play the preview"} disabled={exporting} onClick={togglePlay}>
              {playing ? <Pause aria-hidden="true" size={13} /> : <Play aria-hidden="true" size={13} />}
              {playing ? "Pause" : "Play"}
            </Button>
            <p aria-live="polite" className="min-w-0 flex-1 truncate text-label text-content/60" title={status ?? undefined}>
              {exporting ? `Rendering ${String(Math.round(progress * 100))}%` : (status ?? `${formatDuration(duration)}, no sound`)}
            </p>
            {encodeReady === false ? <span className="text-label text-warning">Video export unavailable in this build</span> : null}
            <Button aria-label="Export as GIF" disabled={cannotExport} onClick={() => void runExport("gif")}>GIF</Button>
            <Select
              disabled={exporting || encodeReady === false}
              label="MP4 export size"
              options={SIZE_TARGETS.map((option) => ({ value: option.id, label: option.label }))}
              value={sizeTarget}
              onChange={setSizeTarget}
            />
            <Button aria-label="Export as MP4" disabled={cannotExport || encodeReady === false} variant="primary" onClick={() => void runExport("mp4")}>
              <Download aria-hidden="true" size={13} />
              {exporting ? "Rendering…" : "Export"}
            </Button>
            {exporting ? <Button variant="ghost" onClick={() => exportAbort.current?.abort()}>Cancel export</Button> : null}
          </div>

          {askGif ? (
            <Notice
              action={(
                <span className="flex shrink-0 gap-1.5">
                  <Button variant="ghost" onClick={() => void runExport("gif", true)}>Make the GIF anyway</Button>
                  <Button disabled={encodeReady === false} onClick={() => void runExport("mp4")}>Export MP4 instead</Button>
                </span>
              )}
              className="mx-2.5 mt-2.5"
              tone="warning"
            >
              {`This GIF would be about ${formatMegabytes(estimatedGifBytes(project))}. An MP4 is far smaller and looks better.`}
            </Notice>
          ) : null}

          <div className="grid min-h-0 flex-1 place-items-center overflow-hidden p-3" ref={player.areaRef}>
            <canvas
              aria-label={activeKey === null ? "Film preview" : "Film preview. Drag to turn the selected keyframe."}
              className={`block max-h-full max-w-full touch-none rounded-control ${activeKey === null ? "" : "cursor-grab active:cursor-grabbing"}`}
              ref={player.canvasRef}
              role="img"
              style={{ width: player.stageBox.width, height: player.stageBox.height }}
              onLostPointerCapture={endDrag}
              onPointerCancel={endDrag}
              onPointerDown={beginDrag}
              onPointerMove={dragTo}
              onPointerUp={endDrag}
            />
          </div>

          {selected === undefined ? null : (
            <div className="shrink-0 space-y-2 border-t border-content/10 px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button disabled={exporting || project.shots.length >= shotLimit} onClick={() => addShot(false)}>
                  <Add aria-hidden="true" size={13} />
                  Add shot
                </Button>
                <Button disabled={exporting || project.shots.length >= shotLimit} onClick={() => addShot(true)}>
                  <Copy aria-hidden="true" size={12} />
                  Duplicate
                </Button>
                <Button aria-label="Move shot earlier" disabled={exporting || index === 0} onClick={() => reorder(-1)}>Earlier</Button>
                <Button aria-label="Move shot later" disabled={exporting || index === project.shots.length - 1} onClick={() => reorder(1)}>Later</Button>
                <Button aria-label="Delete shot" disabled={exporting || project.shots.length < 2} onClick={deleteShot}>
                  <Delete aria-hidden="true" size={12} />
                  Delete
                </Button>
              </div>
              <ShotTimeline
                disabled={exporting}
                duration={duration}
                editable={selected.shot.keys !== null}
                keys={keys}
                placed={placed}
                selected={selected}
                selectedKey={selectedKey}
                time={Math.min(time, duration)}
                onMoveKey={(id, at) => { setSelectedKey(id); changeKey(id, { at }, "at"); }}
                onResize={(id, seconds) => update(patchShot(project, id, { seconds: limitLength(seconds) }), `${id}:seconds`)}
                onSeek={seek}
                onSelect={(id) => show(project, id)}
                onSelectKey={selectKey}
              />
            </div>
          )}
        </main>

        <aside aria-label="Motion panel" className="surface-panel flex min-h-0 flex-col rounded-panel">
          <div className="shrink-0 px-1 pt-1">
            <PanelTabs active={tab} label="Motion panel sections" tabs={panelTabs} onSelect={setTab} />
          </div>
          <fieldset className="min-h-0 min-w-0 flex-1 overflow-y-auto border-0 p-2.5" disabled={exporting} role="tabpanel">
            <div className="space-y-2.5">
              {lost === undefined ? null : (
                <Notice action={<Button disabled={picking} onClick={() => void chooseAgain(lost)}>Choose again</Button>} tone="warning">
                  {`“${mediaById(project, lost)?.name ?? "A file"}” was moved or deleted.`}
                </Notice>
              )}
              {newStyle === null ? null : (
                <Notice
                  action={(
                    <span className="flex shrink-0 gap-1.5">
                      <Button variant="ghost" onClick={() => answerStudio(false)}>Keep mine</Button>
                      <Button onClick={() => answerStudio(true)}>Update</Button>
                    </span>
                  )}
                  tone="neutral"
                >
                  This design changed in Studio.
                </Notice>
              )}
              {player.effectsMissing ? <Notice tone="warning">Motion can’t use this computer’s graphics card, so angles, blur and 3D devices appear in their plain form, here and in exports.</Notice> : null}
              {project.model !== null && modelFile === null ? <Notice action={<Button onClick={() => setTab("style")}>Show</Button>} tone="warning">The 3D device is not on this PC. Download it again under Style.</Notice> : null}
              {mockupMissing ? <Notice tone="warning">{(mockup?.pack ?? null) === null ? "Mockup image unavailable. Choose it again under Style." : "Mockup photo unavailable. Download it again under Style."}</Notice> : null}
              {backgroundBroken ? <Notice action={<Button disabled={pickingImage} onClick={() => void chooseBackground()}>Choose again</Button>} tone="warning">Background image unavailable.</Notice> : null}

              {tab === "shot" && shot !== undefined ? (
                <ShotPanel
                  byHand={shot.keys === null ? null : (
                    <KeyPanel
                      keys={keys}
                      seconds={shot.seconds}
                      selected={activeKey}
                      onAdd={addKey}
                      onChange={changeKey}
                      onRemove={(id) => { changeKeys(keys.filter((key) => key.id !== id)); setSelectedKey(null); }}
                      onSimplify={() => { changeShot({ keys: null }); setSelectedKey(null); }}
                    />
                  )}
                  index={index}
                  paintMedia={player.paintMedia}
                  project={project}
                  revision={player.revision}
                  shot={shot}
                  soft={soft}
                  onChange={changeShot}
                  onEditByHand={editByHand}
                  onSmoother={hasFixedPace(project.shots) ? smoothen : null}
                />
              ) : null}
              {tab === "media" ? (
                <MediaPanel
                  media={project.media}
                  missing={missing}
                  picking={picking}
                  onAdd={() => void addMedia()}
                  onRemove={(id) => update(removeMedia(project, id))}
                  onReplace={(id) => void chooseAgain(id)}
                />
              ) : null}
              {tab === "style" ? (
                <StylePanel
                  images={backgroundImages}
                  lead={mediaById(project, shot?.media[0])}
                  pickingImage={pickingImage}
                  project={project}
                  onApplyLook={applyLook}
                  onChange={(patch, control) => update({ ...project, ...patch }, control)}
                  onChooseImage={() => void chooseBackground()}
                  onLook={(patch) => update({ ...project, look: { ...project.look, ...patch } }, `look:${Object.keys(patch).join()}`)}
                />
              ) : null}
            </div>
          </fieldset>
        </aside>
      </div>
    </section>
  );
}
