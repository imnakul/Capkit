import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatDuration, recordingLibrarySchema, recordingLibraryStorageKey, type RecordingArtifacts,
} from "../../domain/recording";
import { fitRatioBox, frameForLook, mergeMediaItems, shownMockup, stageAspectRatio, type Look, type MediaItem, type Size } from "../../domain/showcase";
import {
  appendClip, clipDuration, defaultTransitionSeconds, moveClip, newStudioProject, patchClip,
  positionClips, readStudioProject, relinkClip, removeClip, saveStudioProject, splitClip, visibleZooms,
  type StudioClip, type StudioProject, type ZoomBlock,
} from "../../domain/studioProject";
import {
  cameraRect, defaultVideoScene, storedVideoScenesSchema, videoSceneStorageKey,
  type AudioMix, type CameraLayout, type CursorStyle, type VideoScene, type ZoomSettings,
} from "../../domain/videoScene";
import { loadBackgroundLibrary, pickBackgroundImage, rememberBackgroundImage } from "../../lib/backgroundLibrary";
import { SIZE_TARGETS, exportSummary, targetBytesFor, type SizeTarget } from "../../lib/exportSize";
import { useMockupFile } from "../../lib/mockupLibrary";
import { pickStudioVideo } from "../../lib/recordingTauri";
import { exportStudio } from "../../lib/studioExport";
import { clipMotion, StudioMediaPool } from "../../lib/studioMedia";
import { describeInvokeError } from "../../lib/tauri";
import { boxOnStage, pointInWindow, videoView, visibleArea } from "../../lib/videoCompositor";
import { canEncodeVideo } from "../../lib/videoExport";
import { type KeystrokeSettings } from "../../domain/keystrokes";
import { clampFocus } from "../../domain/zoomKeyframes";
import { SelectPointer, Download, Film, Palette, Pause, Play, Speaker } from "../icons";
import { Button } from "../ui/Button";
import { CollapsibleSection } from "../ui/CollapsibleSection";
import { EmptyState } from "../ui/EmptyState";
import { Toggle } from "../ui/fields";
import { Notice } from "../ui/Notice";
import { PanelTabs } from "../ui/PanelTabs";
import { Select } from "../ui/Select";
import { Slider } from "../ui/Slider";
import { AudioPanel, MotionPanel, StagePanel } from "./studio/StudioPanels";
import { Timeline } from "./studio/Timeline";

type PanelTab = "stage" | "motion" | "audio";

const panelTabs: readonly { id: PanelTab; label: string; ariaLabel: string; icon: React.ReactNode }[] = [
  { id: "stage", label: "Stage", ariaLabel: "Show Stage controls", icon: <Palette aria-hidden="true" size={14} /> },
  { id: "motion", label: "Motion", ariaLabel: "Show Motion controls", icon: <SelectPointer aria-hidden="true" size={14} /> },
  { id: "audio", label: "Audio", ariaLabel: "Show Audio controls", icon: <Speaker aria-hidden="true" size={14} /> },
];

/** Elements where Space must keep its native meaning (typing, opening a list, activating a focused control). */
const NATIVE_SPACE = "input:not([type=range]), textarea, select, [contenteditable=''], [contenteditable=true], [role=textbox], [role=combobox]";
const ACTIVATES_ON_SPACE = "button, [role=button], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], a[href], summary";

export function spaceTogglesPlayback(target: Element): boolean {
  if (target.closest(NATIVE_SPACE) !== null) return false;
  const control = target.closest(ACTIVATES_ON_SPACE);
  if (control === null) return true;
  try {
    return !control.matches(":focus-visible");
  } catch {
    // An engine without :focus-visible: never steal Space from a focused control.
    return false;
  }
}

function readLibrary(): readonly RecordingArtifacts[] {
  const raw = window.localStorage.getItem(recordingLibraryStorageKey);
  if (raw === null) return [];
  try {
    const parsed = recordingLibrarySchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}


function loadDraft(source: RecordingArtifacts): StudioProject {
  const stored = readStudioProject(window.localStorage, source.id);
  if (stored !== null) return stored;
  let scene = defaultVideoScene(source.durationSeconds);
  try {
    const raw = window.localStorage.getItem(videoSceneStorageKey);
    const legacy = raw === null ? null : storedVideoScenesSchema.safeParse(JSON.parse(raw) as unknown);
    if (legacy?.success === true) scene = legacy.data[source.id] ?? scene;
  } catch {
    // A corrupt legacy preference must not prevent opening the original clip.
  }
  return newStudioProject(source, scene);
}

type StudioViewProps = {
  initialRecording?: RecordingArtifacts | null;
  onExportingChange?: (exporting: boolean) => void;
};

/** The video side of Studio. */
export function StudioView({ initialRecording = null, onExportingChange }: StudioViewProps): React.JSX.Element {
  const [library, setLibrary] = useState<readonly RecordingArtifacts[]>(readLibrary);
  const [draft, setDraft] = useState<{ id: string; project: StudioProject } | null>(() => {
    const source = initialRecording ?? library.at(0);
    return source === undefined ? null : { id: source.id, project: loadDraft(source) };
  });
  const [clipId, setClipId] = useState<string | null>(null);
  const [zoomId, setZoomId] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tab, setTab] = useState<PanelTab>("stage");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [missingIds, setMissingIds] = useState<readonly string[]>([]);
  const [encodeReady, setEncodeReady] = useState<boolean | null>(null);
  const [sizeTarget, setSizeTarget] = useState<SizeTarget>("original");
  const [areaSize, setAreaSize] = useState<Size>({ width: 960, height: 540 });
  const [mediaRevision, refreshMedia] = useState(0);
  const [backgroundImages, setBackgroundImages] = useState<readonly MediaItem[]>([]);
  const [pickingImage, setPickingImage] = useState(false);
  const [effectsMissing, setEffectsMissing] = useState(false);
  const [failedBackground, setFailedBackground] = useState<string | null>(null);
  const [pool] = useState(() => new StudioMediaPool(
    () => refreshMedia((current) => current + 1),
    (id) => { setMissingIds((previous) => previous.includes(id) ? previous : [...previous, id]); setPlaying(false); },
    setFailedBackground,
  ));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const exportAbort = useRef<AbortController | null>(null);
  const previewDrag = useRef<{ dx: number; dy: number } | "zoom" | null>(null);
  const previewTime = useRef(0);
  const [revealId, setRevealId] = useState<string | null>(null);

  const project = draft?.project ?? null;
  const scene = project?.scene ?? null;
  const backdrop = scene?.scene.background;
  const backgroundBroken = backdrop?.kind === "image" && scene?.scene.backgroundEnabled === true && backdrop.url === failedBackground;
  const initialImagePath = useRef(backdrop?.kind === "image" ? backdrop.path : null);
  const clips = useMemo(() => positionClips(project?.clips ?? []), [project?.clips]);
  const duration = clipDuration(clips);
  const focusedIndex = Math.max(0, clips.findIndex((item) => item.clip.id === clipId));
  const focused = clips[focusedIndex];
  const track = focused === undefined ? null : pool.get(focused.clip.id)?.track ?? null;
  const motion = useMemo(() => focused === undefined || scene === null ? null : clipMotion(focused.clip, scene, track), [focused, scene, track]);
  const zooms = focused === undefined ? [] : visibleZooms(focused.clip, motion?.automatic ?? []);
  const activeZoom = zooms.find((item) => item.id === zoomId);
  const hasCameraTrack = focused?.clip.source.cameraPath != null;
  const clickTimes = track?.events.filter((event) => event.kind === "down").map((event) => event.time) ?? [];
  const mediaSize = { width: focused?.clip.source.width ?? 1920, height: focused?.clip.source.height ?? 1080 };
  const ratio = (scene === null ? null : stageAspectRatio(scene.scene)) ?? (project?.width ?? 1920) / (project?.height ?? 1080);
  const stageBox = useMemo(() => {
    const box = fitRatioBox(ratio, { width: Math.max(320, areaSize.width), height: Math.max(200, areaSize.height) });
    return { width: Math.max(2, Math.round(box.width)), height: Math.max(2, Math.round(box.height)) };
  }, [areaSize, ratio]);

  const mockup = scene === null ? null : shownMockup(scene.frame);
  const mockupFile = useMockupFile(mockup?.path ?? null);
  const mockupMissing = mockupFile?.status === "missing";
  // The focus box is drawn over a flat picture, so the tilt waits while a zoom is placed.
  const flat = !playing && activeZoom !== undefined;
  const previewProject = useMemo(() => {
    if (project === null) return null;
    let shown = project;
    if (flat && shown.scene.tilt.preset !== "none") {
      shown = { ...shown, scene: { ...shown.scene, tilt: { ...shown.scene.tilt, preset: "none" } } };
    }
    // A mockup file that is gone leaves the plain recording; the project still remembers it.
    if (mockupMissing) shown = { ...shown, scene: { ...shown.scene, frame: { ...shown.scene.frame, mockup: null } } };
    return shown;
  }, [flat, mockupMissing, project]);

  useEffect(() => {
    void canEncodeVideo().then(setEncodeReady);
    return (): void => { exportAbort.current?.abort(); pool.close(); };
  }, [pool]);

  useEffect(() => {
    onExportingChange?.(exporting);
    return (): void => onExportingChange?.(false);
  }, [exporting, onExportingChange]);

  const hasProject = project !== null;
  useEffect(() => {
    const element = areaRef.current;
    if (element === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setAreaSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return (): void => observer.disconnect();
  }, [hasProject]);

  // Asset access is granted per session, so the shared library (and the image
  // the saved draft points at) is re-registered before it can be painted. A
  // decode that failed before the grant is retried once the grant lands.
  useEffect(() => {
    const lifetime = { active: true };
    const extra = initialImagePath.current === null ? [] : [initialImagePath.current];
    void loadBackgroundLibrary(window.localStorage, extra).then((images) => {
      if (!lifetime.active) return;
      setBackgroundImages(images);
      setFailedBackground(null);
      pool.resetBackground();
      refreshMedia((current) => current + 1);
    });
    return (): void => { lifetime.active = false; };
  }, [pool]);

  // A clip appended by an import is selected and shown once it is in the
  // edit; its position is only known after the latest draft has it.
  useEffect(() => {
    if (revealId === null) return;
    const entry = clips.find((item) => item.clip.id === revealId);
    if (entry === undefined) return;
    setRevealId(null);
    selectClip(entry.clip.id);
    seek(entry.start + entry.overlap);
  });

  useEffect(() => {
    if (draft === null) return;
    try { saveStudioProject(window.localStorage, draft.id, draft.project); }
    catch { setStatus("Studio could not save your draft."); }
  }, [draft]);

  /** Paints the preview; returns true while playback should hold for the media to catch up. */
  const draw = useCallback((at: number, play: boolean): boolean => {
    const canvas = canvasRef.current;
    if (canvas === null || previewProject === null) return false;
    if (canvas.width !== stageBox.width || canvas.height !== stageBox.height) {
      canvas.width = stageBox.width;
      canvas.height = stageBox.height;
    }
    const context = canvas.getContext("2d", { alpha: false });
    if (context === null) return false;
    const hold = pool.render(context, previewProject, clips, at, stageBox, play);
    setEffectsMissing(!pool.effectsAvailable);
    return hold;
  }, [clips, pool, previewProject, stageBox]);

  useEffect(() => {
    if (!playing && !exporting) {
      draw(Math.min(time, duration), false);
    }
  }, [draw, duration, exporting, mediaRevision, playing, time]);

  useEffect(() => {
    if (!playing) return;
    let origin = performance.now() - previewTime.current * 1000;
    let last = performance.now();
    let waiting = false;
    let frame = 0;
    const tick = (): void => {
      const now = performance.now();
      // While the clip seeks or buffers, the clock stands still with it, so the
      // playhead never runs ahead of a picture that cannot keep up.
      if (waiting) origin += now - last;
      last = now;
      const current = Math.min(duration, (now - origin) / 1000);
      previewTime.current = current;
      waiting = draw(current, current < duration);
      setTime(current);
      if (current >= duration) setPlaying(false);
      else frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return (): void => window.cancelAnimationFrame(frame);
  }, [draw, duration, playing]);

  function seek(next: number): void {
    const clamped = Math.max(0, Math.min(duration, next));
    previewTime.current = clamped;
    setTime(clamped);
    if (playing) setPlaying(false);
  }

  const togglePlayRef = useRef(togglePlay);
  togglePlayRef.current = togglePlay;

  // Space plays and pauses, as in every video editor. Text fields, selects and
  // keyboard-focused controls keep their own Space; a control focused by a mouse
  // click does not, so clicking a property and pressing Space still plays.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.code !== "Space" || event.repeat || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
      if (!(event.target instanceof Element) || !spaceTogglesPlayback(event.target)) return;
      event.preventDefault();
      togglePlayRef.current();
    }
    window.addEventListener("keydown", onKeyDown);
    return (): void => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function togglePlay(): void {
    if (exporting || project === null) return;
    if (playing) { setPlaying(false); return; }
    if (time >= duration - 0.01) seek(0);
    pool.unlockAudio();
    setPlaying(true);
  }

  function updateProject(next: StudioProject): void {
    setDraft((current) => current === null ? null : { ...current, project: next });
  }

  function patch(next: Partial<VideoScene>): void {
    if (project !== null) updateProject({ ...project, scene: { ...project.scene, ...next } });
  }

  async function chooseBackgroundImage(): Promise<void> {
    if (pickingImage) return;
    setPickingImage(true);
    setStatus(null);
    try {
      const item = await pickBackgroundImage();
      if (item === null) return;
      rememberBackgroundImage(window.localStorage, item.path);
      setBackgroundImages((current) => mergeMediaItems(current, [item]));
      setFailedBackground(null);
      pool.resetBackground();
      setDraft((current) => current === null ? null : {
        ...current,
        project: {
          ...current.project,
          scene: {
            ...current.project.scene,
            scene: { ...current.project.scene.scene, backgroundEnabled: true, background: { kind: "image", path: item.path, url: item.url } },
          },
        },
      });
    } catch (error: unknown) {
      setStatus(describeInvokeError(error, "That image could not be used as a background"));
    } finally {
      setPickingImage(false);
    }
  }

  function applyLook(look: Look): void {
    if (scene !== null) patch({ scene: { ...scene.scene, backgroundEnabled: true, ...look.scene }, frame: frameForLook(scene.frame, look) });
  }

  function updateFocused(next: Partial<StudioClip>): void {
    if (project !== null && focused !== undefined) updateProject(patchClip(project, focused.clip.id, next));
  }

  function patchZoomSettings(next: Partial<ZoomSettings>): void {
    if (scene === null || project === null || focused === undefined) return;
    const updated = { ...project, scene: { ...scene, zoom: { ...scene.zoom, ...next } } };
    updateProject(next.enabled === undefined ? updated : patchClip(updated, focused.clip.id, { autoZoom: next.enabled }));
  }

  function selectClip(id: string): void {
    setClipId(id);
    setZoomId(null);
  }

  function selectZoom(id: string): void {
    setZoomId(id);
    setTab("motion");
    setPlaying(false);
    const block = zooms.find((item) => item.id === id);
    if (focused !== undefined && block !== undefined) {
      const from = focused.start + Math.max(block.start, focused.clip.start) - focused.clip.start;
      const to = focused.start + Math.min(block.end, focused.clip.end) - focused.clip.start;
      if (time < from || time >= to) seek((from + to) / 2);
    }
  }

  function split(): void {
    if (project === null || focused === undefined) return;
    const id = crypto.randomUUID();
    const absolute = focused.clip.start + time - focused.start;
    const next = splitClip(project, focused.clip.id, absolute, id);
    if (next === project) return;
    updateProject(next);
    selectClip(id);
  }

  function trim(side: "start" | "end", value: number): void {
    if (focused === undefined) return;
    const clip = focused.clip;
    const min = Math.min(0.2, clip.source.durationSeconds);
    const next = side === "start"
      ? { start: Math.max(0, Math.min(clip.end - min, value)) }
      : { end: Math.min(clip.source.durationSeconds, Math.max(clip.start + min, value)) };
    updateFocused(next);
  }

  function removeFocused(): void {
    if (focused === undefined || project === null || clips.length < 2) return;
    const next = removeClip(project, focused.clip.id);
    updateProject(next);
    setMissingIds((prior) => prior.filter((id) => id !== focused.clip.id));
    const nextEntry = positionClips(next.clips)[Math.min(focusedIndex, next.clips.length - 1)];
    if (nextEntry !== undefined) {
      selectClip(nextEntry.clip.id);
      seek(nextEntry.start + nextEntry.overlap);
    }
  }

  function reorder(offset: -1 | 1): void {
    if (focused === undefined || project === null) return;
    const next = moveClip(project, focused.clip.id, offset);
    updateProject(next);
    const moved = positionClips(next.clips).find((entry) => entry.clip.id === focused.clip.id);
    if (moved !== undefined) seek(moved.start + moved.overlap);
  }

  function append(source: RecordingArtifacts): void {
    const id = crypto.randomUUID();
    setDraft((current) => current === null ? null : { ...current, project: appendClip(current.project, source, id) });
    setRevealId(id);
  }

  /**
   * Copying a picked MP4 can take a while, and the user keeps editing during
   * it. The result is therefore applied to the latest version of the draft that
   * was open when the import started, never to the snapshot from that render;
   * if a different draft is open by then, the file only joins the library.
   */
  async function importClip(replace?: StudioClip): Promise<void> {
    const draftId = draft?.id ?? null;
    try {
      const source = await pickStudioVideo();
      if (source === null) return;
      const entries = [source, ...readLibrary()];
      setLibrary(entries);
      window.localStorage.setItem(recordingLibraryStorageKey, JSON.stringify(entries));
      if (draftId === null) {
        setDraft((current) => current ?? { id: source.id, project: loadDraft(source) });
        seek(0);
        return;
      }
      const applyToDraft = (change: (current: StudioProject) => StudioProject): void => {
        setDraft((current) => current?.id === draftId ? { ...current, project: change(current.project) } : current);
      };
      if (replace === undefined) {
        const id = crypto.randomUUID();
        applyToDraft((current) => appendClip(current, source, id));
        setRevealId(id);
        return;
      }
      // Relinking acts only on the clip as it is now; a deleted clip stays deleted.
      applyToDraft((current) => relinkClip(current, replace.id, source));
      setMissingIds((ids) => ids.filter((id) => id !== replace.id));
      refreshMedia((value) => value + 1);
    } catch (error: unknown) {
      setStatus(describeInvokeError(error, "That MP4 could not be imported"));
    }
  }

  function addZoom(): void {
    if (focused === undefined || scene === null) return;
    const clip = focused.clip;
    const span = Math.min(1.5, clip.end - clip.start);
    const start = Math.max(clip.start, Math.min(clip.end - span, clip.start + time - focused.start));
    const block = { id: crypto.randomUUID(), start, end: start + span, scale: scene.zoom.scale, cx: 0.5, cy: 0.5 };
    updateFocused({ zooms: [...clip.zooms, block] });
    selectZoom(block.id);
  }

  function updateZoom(block: ZoomBlock, change: Partial<ZoomBlock>): void {
    if (focused === undefined) return;
    const clip = focused.clip;
    const minSpan = Math.min(0.05, clip.end - clip.start);
    const start = Math.min(clip.end - minSpan, Math.max(clip.start, change.start ?? block.start));
    const end = Math.min(clip.end, Math.max(start + minSpan, change.end ?? block.end));
    const changed = { ...block, ...change, start, end };
    const current = clip.zooms.find((item) => item.id === block.id);
    updateFocused({
      zooms: current === undefined ? [...clip.zooms, changed] : clip.zooms.map((item) => item.id === block.id ? changed : item),
      dismissed: clip.dismissed.includes(block.id) || current !== undefined ? clip.dismissed : [...clip.dismissed, block.id],
    });
  }

  function removeZoom(block: ZoomBlock): void {
    if (focused === undefined) return;
    updateFocused({
      zooms: focused.clip.zooms.filter((item) => item.id !== block.id),
      dismissed: [...new Set([...focused.clip.dismissed, block.id])],
    });
    setZoomId(null);
  }

  const view = previewProject === null ? null : videoView(previewProject.scene, mediaSize, stageBox);
  const focus = activeZoom === undefined ? null : clampFocus(activeZoom.cx, activeZoom.cy, activeZoom.scale);
  const focusArea = view === null || focus === null || activeZoom === undefined ? null : visibleArea(view, { ...focus, scale: activeZoom.scale });
  const focusShape = view === null || focusArea === null ? null : boxOnStage(view, focusArea);

  function handlePreviewDown(event: React.PointerEvent<HTMLCanvasElement>): void {
    if (event.button !== 0 || scene === null || exporting) return;
    if (activeZoom !== undefined) {
      previewDrag.current = "zoom";
    } else if (hasCameraTrack && scene.camera.show) {
      const rect = event.currentTarget.getBoundingClientRect();
      const x = (event.clientX - rect.left) / Math.max(1, rect.width) * stageBox.width;
      const y = (event.clientY - rect.top) / Math.max(1, rect.height) * stageBox.height;
      const bubble = cameraRect(scene.camera, stageBox);
      if (x < bubble.x || y < bubble.y || x > bubble.x + bubble.width || y > bubble.y + bubble.height) { togglePlay(); return; }
      previewDrag.current = { dx: x - bubble.x, dy: y - bubble.y };
    } else { togglePlay(); return; }
    if ("setPointerCapture" in event.currentTarget) event.currentTarget.setPointerCapture(event.pointerId);
    handlePreviewMove(event);
  }

  function handlePreviewMove(event: React.PointerEvent<HTMLCanvasElement>): void {
    const drag = previewDrag.current;
    if (drag === null || scene === null) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / Math.max(1, rect.width) * stageBox.width;
    const y = (event.clientY - rect.top) / Math.max(1, rect.height) * stageBox.height;
    if (drag === "zoom" && view !== null && activeZoom !== undefined) {
      const at = pointInWindow(view, { x, y });
      if (at === null) return;
      updateZoom(activeZoom, clampFocus((at.x - view.media.x) / view.media.width, (at.y - view.media.y) / view.media.height, activeZoom.scale));
    } else if (drag !== "zoom") {
      patch({ camera: { ...scene.camera, position: { x: (x - drag.dx) / stageBox.width, y: (y - drag.dy) / stageBox.height } } });
    }
  }

  async function runExport(format: "mp4" | "gif"): Promise<void> {
    if (project === null || exportAbort.current !== null) return;
    const controller = new AbortController();
    exportAbort.current = controller;
    setPlaying(false);
    setExporting(true);
    setProgress(0);
    setStatus(null);
    pool.close();
    try {
      const targetBytes = format === "mp4" ? targetBytesFor(sizeTarget) : null;
      const result = await exportStudio({ project, format, targetBytes, signal: controller.signal, onProgress: setProgress });
      if (result !== null) setStatus(exportSummary(result.dimensions, result.size, targetBytes));
    } catch (error: unknown) {
      setStatus(controller.signal.aborted ? "Export cancelled" : describeInvokeError(error, "That export could not be produced"));
    } finally {
      setExporting(false);
      exportAbort.current = null;
      refreshMedia((value) => value + 1);
    }
  }

  if (draft === null || focused === undefined || project === null || scene === null) {
    return (
      <section aria-labelledby="studio-title" className="flex h-full flex-col p-2.5 xl:p-3">
        <h1 className="sr-only" id="studio-title">
          Studio
        </h1>
        <EmptyState action={<Button onClick={() => void importClip()}>Import MP4</Button>} className="flex-1" icon={Film} title="Nothing to edit yet">
          Make a recording under Screen record and it will appear here, ready to trim, style and export.
        </EmptyState>
        {status === null ? null : (
          <p className="mt-2 text-center text-label text-warning" role="status">
            {status}
          </p>
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="studio-title" className="flex h-full flex-col overflow-hidden p-2.5 xl:p-3">
      <h1 className="sr-only" id="studio-title">
        Studio
      </h1>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] gap-3">
        <main aria-label="Studio preview" className="surface-panel flex min-h-0 min-w-0 flex-col overflow-hidden rounded-panel">
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-content/10 px-2.5 py-2">
            <Button
              aria-label={playing ? "Pause the preview" : "Play the preview"}
              onClick={togglePlay}
            >
              {playing ? <Pause aria-hidden="true" size={13} /> : <Play aria-hidden="true" size={13} />}
              {playing ? "Pause" : "Play"}
            </Button>

            <p aria-live="polite" className="min-w-0 flex-1 truncate text-label text-content/60">
              {exporting ? `Rendering ${String(Math.round(progress * 100))}%` : (status ?? `${formatDuration(duration)} after trim`)}
            </p>

            {missingIds.length > 0 ? <span className="text-label text-warning" role="status">Relink or remove the missing clip.</span> : null}
            {backgroundBroken ? <span className="text-label text-warning" role="status">Background image unavailable. Choose it again.</span> : null}
            {mockupMissing ? <span className="text-label text-warning" role="status">{(mockup?.pack ?? null) === null ? "Mockup image unavailable. Choose it again." : "Mockup photo unavailable. Download it again."}</span> : null}
            {encodeReady === false ? (
              <span className="text-label text-warning">Video export unavailable in this build</span>
            ) : null}
            <Button
              aria-label="Export as GIF"
              disabled={exporting || missingIds.length > 0}
              onClick={() => void runExport("gif")}
            >
              GIF
            </Button>
            <Select
              disabled={exporting || encodeReady === false}
              label="MP4 export size"
              options={SIZE_TARGETS.map((option) => ({ value: option.id, label: option.label }))}
              value={sizeTarget}
              onChange={setSizeTarget}
            />
            <Button
              aria-label="Export as MP4"
              variant="primary"
              disabled={exporting || encodeReady === false || missingIds.length > 0}
              onClick={() => void runExport("mp4")}
            >
              <Download aria-hidden="true" size={13} />
              {exporting ? "Rendering…" : "Export"}
            </Button>
            {exporting ? <Button variant="ghost" onClick={() => exportAbort.current?.abort()}>Cancel export</Button> : null}
          </div>

          <div className="grid min-h-0 flex-1 place-items-center overflow-hidden p-3" ref={areaRef}>
            <div className="relative max-h-full max-w-full" style={{ width: stageBox.width }}>
              <canvas
                aria-label="Composed preview"
                className="block w-full rounded-control"
                ref={canvasRef}
                role="img"
                style={{ cursor: activeZoom === undefined ? (hasCameraTrack && scene.camera.show ? "grab" : undefined) : "crosshair" }}
                onPointerDown={handlePreviewDown}
                onPointerMove={handlePreviewMove}
                onPointerUp={() => { previewDrag.current = null; }}
                onPointerCancel={() => { previewDrag.current = null; }}
              />
              {focusShape === null ? null : (
                <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible" preserveAspectRatio="none" viewBox={`0 0 ${String(stageBox.width)} ${String(stageBox.height)}`}>
                  <polygon className="fill-accent/10 stroke-accent" points={focusShape.map((point) => `${String(point.x)},${String(point.y)}`).join(" ")} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                </svg>
              )}
            </div>
          </div>

          <div className="shrink-0 space-y-2 border-t border-content/10 px-2.5 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                className="max-w-44"
                disabled={exporting}
                label="Add a recording"
                options={[
                  { value: "", label: "Add recording" },
                  ...library.map((item) => ({ value: item.id, label: `${formatDuration(item.durationSeconds)} · ${String(item.width)}×${String(item.height)}` })),
                ]}
                value=""
                onChange={(id) => {
                  const source = library.find((item) => item.id === id);
                  if (source !== undefined) append(source);
                }}
              />
              <Button disabled={exporting} onClick={() => void importClip()}>Import MP4</Button>
              <Button disabled={exporting} onClick={split}>Split</Button>
              <Button disabled={exporting || clips.length < 2} onClick={removeFocused}>Remove clip</Button>
              <Button aria-label="Move clip earlier" disabled={exporting || focusedIndex === 0} onClick={() => reorder(-1)}>Earlier</Button>
              <Button aria-label="Move clip later" disabled={exporting || focusedIndex === clips.length - 1} onClick={() => reorder(1)}>Later</Button>
              <Button disabled={exporting} onClick={addZoom}>Add zoom</Button>
              {missingIds.includes(focused.clip.id) ? <Button disabled={exporting} onClick={() => void importClip(focused.clip)}>Relink clip</Button> : null}
            </div>
            <Timeline
              clips={clips}
              duration={duration}
              time={Math.min(time, duration)}
              selected={focused}
              zooms={zooms}
              selectedZoom={zoomId}
              disabled={exporting}
              onSeek={seek}
              onSelect={selectClip}
              onTrim={trim}
              onSelectZoom={selectZoom}
              onZoomChange={updateZoom}
            />
          </div>
        </main>

        <aside aria-label="Studio panel" className="surface-panel flex min-h-0 flex-col rounded-panel">
          <div className="shrink-0 px-1 pt-1">
            <PanelTabs active={tab} label="Studio panel sections" tabs={panelTabs} onSelect={setTab} />
          </div>

          <fieldset className="min-h-0 min-w-0 flex-1 overflow-y-auto border-0 p-2.5" disabled={exporting} role="tabpanel">
            {effectsMissing ? (
              <Notice className="mb-2.5" tone="warning">
                Studio can’t use this computer’s graphics card, so water, tilt and moving backdrops appear in their plain form, here and in exports.
              </Notice>
            ) : null}
            {tab === "stage" ? <StagePanel mediaSize={mediaSize} images={backgroundImages} pickingImage={pickingImage} scene={scene} onApplyLook={applyLook} onChooseImage={() => void chooseBackgroundImage()} onPatch={patch} /> : null}
            {tab === "motion" ? (
              <div className="space-y-2.5">
                {activeZoom === undefined ? null : (
                  <CollapsibleSection defaultOpen icon={SelectPointer} title="Selected zoom">
                    <Slider label="Magnification" min={110} max={300} suffix="%" value={Math.round(activeZoom.scale * 100)} onChange={(value) => updateZoom(activeZoom, { scale: value / 100 })} />
                    <Slider label="Focus horizontally" min={0} max={100} suffix="%" value={Math.round(activeZoom.cx * 100)} onChange={(value) => updateZoom(activeZoom, { cx: value / 100 })} />
                    <Slider label="Focus vertically" min={0} max={100} suffix="%" value={Math.round(activeZoom.cy * 100)} onChange={(value) => updateZoom(activeZoom, { cy: value / 100 })} />
                    <Slider label="Zoom start" min={Math.round(focused.clip.start * 1000)} max={Math.max(Math.round(focused.clip.start * 1000), Math.round(activeZoom.end * 1000) - 50)} suffix=" ms" value={Math.round(activeZoom.start * 1000)} onChange={(value) => updateZoom(activeZoom, { start: value / 1000 })} />
                    <Slider label="Zoom end" min={Math.round(activeZoom.start * 1000) + 50} max={Math.round(focused.clip.end * 1000)} suffix=" ms" value={Math.round(activeZoom.end * 1000)} onChange={(value) => updateZoom(activeZoom, { end: value / 1000 })} />
                    <Button onClick={() => removeZoom(activeZoom)}>Remove zoom</Button>
                  </CollapsibleSection>
                )}
                <MotionPanel
                  clickCount={clickTimes.length}
                  hasCameraTrack={hasCameraTrack}
                  cursorInVideo={focused.clip.source.cursorInVideo}
                  hasCursorTrack={track !== null}
                  keysRecorded={track?.keysRecorded ?? false}
                  scene={{ ...scene, zoom: { ...scene.zoom, enabled: focused.clip.autoZoom } }}
                  onPatch={patch}
                  onPatchCamera={(next: Partial<CameraLayout>) => patch({ camera: { ...scene.camera, ...next } })}
                  onPatchCursor={(next: Partial<CursorStyle>) => patch({ cursor: { ...scene.cursor, ...next } })}
                  onPatchKeystrokes={(next: Partial<KeystrokeSettings>) => patch({ keystrokes: { ...scene.keystrokes, ...next } })}
                  onPatchZoom={patchZoomSettings}
                />
                <CollapsibleSection defaultOpen icon={Film} title="Transitions">
                  {focusedIndex === 0 ? null : (
                    <>
                      <Toggle checked={focused.clip.dissolve > 0} label="Crossfade from previous clip" onChange={(on) => updateFocused({ dissolve: on ? defaultTransitionSeconds : 0 })} />
                      {focused.clip.dissolve > 0 ? <Slider label="Crossfade duration" min={50} max={1000} suffix=" ms" value={Math.round(focused.clip.dissolve * 1000)} onChange={(value) => updateFocused({ dissolve: value / 1000 })} /> : null}
                    </>
                  )}
                  <Toggle checked={project.fadeIn > 0} label="Fade from black" onChange={(on) => updateProject({ ...project, fadeIn: on ? defaultTransitionSeconds : 0 })} />
                  {project.fadeIn > 0 ? <Slider label="Fade in duration" min={50} max={1000} suffix=" ms" value={Math.round(project.fadeIn * 1000)} onChange={(value) => updateProject({ ...project, fadeIn: value / 1000 })} /> : null}
                  <Toggle checked={project.fadeOut > 0} label="Fade to black" onChange={(on) => updateProject({ ...project, fadeOut: on ? defaultTransitionSeconds : 0 })} />
                  {project.fadeOut > 0 ? <Slider label="Fade out duration" min={50} max={1000} suffix=" ms" value={Math.round(project.fadeOut * 1000)} onChange={(value) => updateProject({ ...project, fadeOut: value / 1000 })} /> : null}
                </CollapsibleSection>
              </div>
            ) : null}
            {tab === "audio" ? (
              <AudioPanel
                hasMicrophone={focused.clip.source.microphonePath !== null}
                hasSystem={focused.clip.source.systemAudioPath !== null || (focused.clip.source.embeddedAudio === true && focused.clip.source.microphonePath === null)}
                mix={scene.audio}
                onPatch={(next: Partial<AudioMix>) => patch({ audio: { ...scene.audio, ...next } })}
              />
            ) : null}
          </fieldset>
        </aside>
      </div>
    </section>
  );
}
