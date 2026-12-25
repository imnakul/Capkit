import { getVersion } from "@tauri-apps/api/app";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useSnaphubSettings } from "../../domain/settings";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CapKitLogo } from "./CapKitLogo";
import { DashboardTitleBar } from "./DashboardTitleBar";
import { dashboardSupportsGlass, getBrowserLinkStatus, listSavedCaptures, setBrowserLinkAccent, listenForBrowserLinkStatus, listenForShowcaseRequest, takePendingShowcase, updateGlobalShortcuts, describeInvokeError } from "../../lib/tauri";
import { NotesView } from "./NotesView";
import { SettingsView } from "./SettingsView";
import { UpdateNotice } from "./UpdateNotice";
import { useAiControl } from "./useAiControl";
import { useUpdateStatus } from "./useUpdateStatus";
import { IconButton } from "../ui/IconButton";
import { NewLabel } from "../ui/NewLabel";
import { Notice } from "../ui/Notice";
import { useIndicator, type IndicatorBox } from "../ui/useIndicator";
import { SavedCapturesView } from "./SavedCapturesView";
import { StudioPage, type StudioMode } from "./StudioPage";
import { RecordView } from "./RecordView";
import { findSavedCapture, type SavedCapture } from "../../domain/capture";
import type { RecordingArtifacts } from "../../domain/recording";
import { captureSeed, recordingSeed, type MotionSeed, type ReadDesign } from "../../lib/motionMedia";
import { registerLive } from "../../lib/liveEditors";
import { readRecordingLibrary } from "../../lib/recordingLibrary";
import { isNewFeature, markFeatureSeen, newestFeature } from "../../lib/newFeature";
import {
  Cancel,
  Image,
  Moon,
  Motion,
  Presentation,
  Record,
  Settings,
  StickyNote,
  Sun,
} from "../icons";

/** Loaded when its tab is first opened: it brings its own 3D drawing code. */
const MotionView = lazy(() => import("./MotionView").then((module) => ({ default: module.MotionView })));

type DashboardTab = "screenshots" | "notes" | "studio" | "motion" | "record" | "settings";

type NavigationItem = { id: DashboardTab; label: string; icon: typeof Settings };
type NavigationGroup = { hasDivider?: boolean; items: readonly NavigationItem[] };

/** Capture things first, then the studio that edits them, then settings apart at the end. */
const navigationGroups: readonly NavigationGroup[] = [
  {
    items: [
      { id: "screenshots", label: "Screenshots", icon: Image },
      { id: "record", label: "Screen record", icon: Record },
      { id: "notes", label: "Page notes", icon: StickyNote },
    ],
  },
  {
    items: [
      { id: "studio", label: "Studio", icon: Presentation },
      { id: "motion", label: "Motion", icon: Motion },
    ],
  },
  { hasDivider: true, items: [{ id: "settings", label: "Settings", icon: Settings }] },
];

function navPillStyle(box: IndicatorBox): React.CSSProperties {
  return { height: `${String(box.height)}px`, transform: `translateY(${String(box.top)}px)` };
}

export function DashboardPanel(): React.JSX.Element {
  const [activeTab, setActiveTab] = useState<DashboardTab>("screenshots");
  const [hoveredTab, setHoveredTab] = useState<DashboardTab | null>(null);
  const active = useIndicator<DashboardTab>(activeTab);
  const hover = useIndicator<DashboardTab>(hoveredTab ?? activeTab);
  const [showcaseCapture, setShowcaseCapture] = useState<SavedCapture | null>(null);
  const [isShowcaseStylePending, setIsShowcaseStylePending] = useState(false);
  const [studioMode, setStudioMode] = useState<StudioMode>("image");
  const [studioRecording, setStudioRecording] = useState<RecordingArtifacts | null>(null);
  const [motionId, setMotionId] = useState<string | null>(null);
  const [motionSeed, setMotionSeed] = useState<MotionSeed | null>(null);
  const aiControl = useAiControl();
  /** An AI app works on a picture, so the image editor stays loaded behind the other tabs. */
  const [aiStudio, setAiStudio] = useState(false);
  if (aiStudio && !aiControl) setAiStudio(false);
  const [motionError, setMotionError] = useState<string | null>(null);
  const [newFeature, setNewFeature] = useState(() => isNewFeature(window.localStorage, newestFeature) ? newestFeature : null);
  const [version, setVersion] = useState<string | null>(null);
  const [developerTools, setDeveloperTools] = useState(false);
  const { settings, updateSettings } = useSnaphubSettings();
  const updates = useUpdateStatus(settings.updates.autoCheck);
  const openCapture = useCallback((capture: SavedCapture | null): void => {
    setShowcaseCapture(capture);
    setIsShowcaseStylePending(true);
    setStudioMode("image");
    setActiveTab("studio");
  }, []);
  const openTab = useCallback((tab: DashboardTab): void => {
    markFeatureSeen(window.localStorage, tab);
    setNewFeature((current) => current === tab ? null : current);
    setMotionError(null);
    setActiveTab(tab);
  }, []);
  /** Opens Motion's start page with something from another tab. */
  const animate = useCallback(async (prepare: ReadDesign): Promise<void> => {
    setMotionError(null);
    try {
      const seed = await prepare();
      if (seed === null) return;
      setMotionSeed(seed);
      setMotionId(null);
      openTab("motion");
    } catch (error: unknown) {
      setMotionError(describeInvokeError(error, "That could not be opened in Motion"));
    }
  }, [openTab]);
  const clearShowcaseStylePending = useCallback((): void => {
    setIsShowcaseStylePending(false);
  }, []);

  useEffect(() => {
    if (!aiControl) return;
    return registerLive("dashboard", {
      needImageEditor: () => setAiStudio(true),
      show: (target) => {
        if (target.kind === "motion") {
          setMotionSeed(null);
          setMotionId(target.id);
          openTab("motion");
          return;
        }
        if (target.kind === "video") {
          const recording = readRecordingLibrary().find(({ id }) => id === target.id);
          if (recording === undefined) throw new Error(`There is no recording “${target.id}”. list_media shows them.`);
          setStudioRecording(recording);
        }
        setStudioMode(target.kind);
        openTab("studio");
      },
    });
  }, [aiControl, openTab]);

  useEffect(() => {
    let cancelled = false;
    void getVersion()
      .then((appVersion) => {
        if (!cancelled) setVersion(appVersion);
      })
      .catch(() => {
        if (!cancelled) setVersion(null);
      });
    return (): void => {
      cancelled = true;
    };
  }, []);

  // The dashboard window lives for the whole session, so it keeps the extension's colour in sync.
  useEffect(() => {
    void setBrowserLinkAccent(settings.accentColor).catch(() => undefined);
  }, [settings.accentColor]);

  // Notes belong to Developer tools, so the tab follows the browser-link switch.
  useEffect(() => {
    let cancelled = false;
    void getBrowserLinkStatus().then((status) => {
      if (!cancelled) setDeveloperTools(status.enabled);
    }).catch(() => undefined);
    const unlisten = listenForBrowserLinkStatus((status) => setDeveloperTools(status.enabled));
    return (): void => {
      cancelled = true;
      void unlisten.then((stop) => stop());
    };
  }, []);

  useEffect(() => {
    if (activeTab === "notes" && !developerTools) setActiveTab("screenshots");
  }, [activeTab, developerTools]);

  useEffect(() => {
    if (!isTauri()) return;
    const frame = window.requestAnimationFrame(() => {
      void invoke("dashboard_ready").catch((error: unknown) => {
        console.error("SH-DASHBOARD-READY-001", error);
      });
    });
    return (): void => window.cancelAnimationFrame(frame);
  }, []);

  // A capture sent from the completion rail. Pulled on mount, because a freshly
  // built dashboard missed the event, and again whenever an open one is asked.
  // The take is one-shot, so the result is applied even after a cleanup:
  // StrictMode's rehearsal unmount would otherwise discard the only copy.
  useEffect(() => {
    if (!isTauri()) return;
    const openPending = async (): Promise<void> => {
      const path = await takePendingShowcase();
      if (path === null) return;
      const captures = await listSavedCaptures();
      openCapture(findSavedCapture(captures, path));
    };
    const report = (error: unknown): void => {
      console.error("SH-SHOWCASE-PENDING-001", error);
    };
    void openPending().catch(report);
    const unlisten = listenForShowcaseRequest(() => {
      void openPending().catch(report);
    });
    return (): void => {
      void unlisten.then((stop) => {
        stop();
      });
    };
  }, [openCapture]);

  useEffect(() => {
    if (!isTauri()) return;
    void updateGlobalShortcuts(settings.shortcuts).catch((error: unknown) => {
      console.error("SH-SHORTCUT-SYNC-001", error);
    });
  }, [
    settings.shortcuts.capture,
    settings.shortcuts.captureAndCopy,
    settings.shortcuts.captureAndSave,
    settings.shortcuts.onScreenToggle,
  ]);

  // Glass needs the Windows compositor blur; elsewhere the page keeps its opaque base colour.
  useEffect(() => {
    document.body.classList.add("dashboard-surface");
    let cancelled = false;
    void dashboardSupportsGlass()
      .then((supported) => {
        if (!cancelled) document.documentElement.classList.toggle("glass", supported);
      })
      .catch(() => undefined);
    return (): void => {
      cancelled = true;
      document.body.classList.remove("dashboard-surface");
      document.documentElement.classList.remove("glass");
    };
  }, []);

  // Keeps the native theme in step (webview colour scheme, system menus).
  useEffect(() => {
    if (!isTauri()) return;
    void getCurrentWindow().setTheme(settings.appearance).catch((error: unknown) => {
      console.error("CK-WINDOW-THEME-001", error);
    });
  }, [settings.appearance]);

  /** Snaps the page for one frame so the theme swap never smears through transitions. */
  function changeAppearance(appearance: "light" | "dark"): void {
    const root = document.documentElement;
    root.classList.add("dark-dashboard-swap");
    updateSettings({ ...settings, appearance });
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => root.classList.remove("dark-dashboard-swap"));
    });
  }

  const visibleGroups = navigationGroups
    .map((group) => ({ ...group, items: group.items.filter((item) => item.id !== "notes" || developerTools) }))
    .filter((group) => group.items.length > 0);
  const nextAppearance = settings.appearance === "dark" ? "light" : "dark";
  const ThemeIcon = settings.appearance === "dark" ? Sun : Moon;

  return (
    <div className="flex h-screen min-h-[640px] min-w-[900px] flex-col text-content">
      <DashboardTitleBar />
      <div className="relative flex min-h-0 flex-1">
      <aside className="flex w-56 shrink-0 flex-col border-r border-content/10 px-2.5 py-3.5 text-content/60">
        <div className="px-1 pb-5 pt-1">
          <div className="flex items-center gap-2.5">
            <CapKitLogo size={28} />
            <p className="text-title font-semibold tracking-tight text-content">CapKit</p>
          </div>
          <p className="mt-2.5 text-balance text-label leading-snug text-content/60">
            The lightweight desktop toolkit to capture, record, and showcase.
          </p>
        </div>

        <nav aria-label="Capkit sections" className="relative flex flex-col" ref={active.containerRef} onMouseLeave={() => setHoveredTab(null)}>
          {/* Hover pill glides between items like the settings tabs; the active pill sits above it. */}
          {hover.box === null ? null : (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 top-0 rounded-control bg-content/6 transition-[transform,opacity] duration-settle ease-track ${hoveredTab === null ? "opacity-0" : "opacity-100"}`}
              style={navPillStyle(hover.box)}
            />
          )}
          {active.box === null ? null : (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 rounded-control bg-content/8 shadow-[inset_0_1px_0_var(--panel-light)] transition-transform duration-settle ease-track"
              style={navPillStyle(active.box)}
            >
              <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent" />
            </span>
          )}
          {visibleGroups.map((group, groupIndex) => (
            <div
              className={`flex flex-col gap-1 ${groupIndex === 0 ? "" : group.hasDivider ? "mt-3 border-t border-content/10 pt-3" : "mt-4"}`}
              key={group.items[0]?.id}
            >
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = item.id === activeTab;
                return (
                  <button
                    aria-label={`Open ${item.label}${newFeature === item.id ? ", new" : ""}`}
                    aria-current={isActive ? "page" : undefined}
                    className="focus-ring-inset transition-control relative flex h-8 w-full items-center gap-2.5 rounded-control px-2.5 text-left text-body hover:text-content aria-[current=page]:font-medium aria-[current=page]:text-content"
                    key={item.id}
                    ref={(node: HTMLButtonElement | null): void => {
                      active.register(item.id)(node);
                      hover.register(item.id)(node);
                    }}
                    type="button"
                    onBlur={() => setHoveredTab(null)}
                    onClick={() => openTab(item.id)}
                    onFocus={() => setHoveredTab(item.id)}
                    onMouseEnter={() => setHoveredTab(item.id)}
                  >
                    <Icon aria-hidden="true" className={`transition-control ${isActive ? "text-content" : "text-content/45"}`} size={14} strokeWidth={1.75} />
                    {item.label}
                    {newFeature === item.id ? <NewLabel /> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>


        <div className="mt-auto space-y-3 px-1">
          <UpdateNotice controller={updates} />
          <div className="flex items-center justify-between px-1">
            <span className="text-caption tabular-nums text-content/45" title={__CAPKIT_COMMIT__}>
              v{version ?? "—"}
            </span>
            <IconButton label={`Switch to ${nextAppearance} mode`} onClick={() => changeAppearance(nextAppearance)}>
              <ThemeIcon aria-hidden="true" size={14} strokeWidth={1.75} />
            </IconButton>
          </div>
        </div>
      </aside>

      <main className={`relative min-w-0 flex-1 ${activeTab === "settings" || activeTab === "studio" || activeTab === "motion" ? "overflow-hidden" : "overflow-y-scroll"}`}>
        {activeTab === "studio" ? null : <div
          className={`transition-movement duration-settle starting:translate-y-1.5 starting:opacity-0 ${activeTab === "settings" || activeTab === "record" || activeTab === "motion" ? "h-full" : ""}`}
          key={activeTab}
        >
          {activeTab === "screenshots" ? (
            <SavedCapturesView
              onAnimate={(capture) => void animate(() => captureSeed(capture))}
              onShowcase={(capture) => openCapture(capture ?? null)}
            />
          ) : activeTab === "notes" ? (
            <NotesView />
          ) : activeTab === "motion" ? (
            <Suspense fallback={<p className="grid h-full place-items-center text-label text-content/60" role="status">Opening Motion…</p>}>
              <MotionView openId={motionId} seed={motionSeed} onOpen={setMotionId} onSeedUsed={() => setMotionSeed(null)} />
            </Suspense>
          ) : activeTab === "settings" ? (
            <SettingsView />
          ) : (
            <RecordView
              onAnimate={(recording) => void animate(() => recordingSeed(recording))}
              onEdit={(recording) => {
                setStudioRecording(recording);
                setStudioMode("video");
                setActiveTab("studio");
              }}
            />
          )}
        </div>}
        {activeTab === "studio" || aiStudio ? (
          <div
            aria-hidden={activeTab === "studio" ? undefined : true}
            className={activeTab === "studio" ? "transition-movement h-full duration-settle starting:translate-y-1.5 starting:opacity-0" : "pointer-events-none absolute inset-0 overflow-hidden opacity-0"}
            inert={activeTab !== "studio"}
            key="studio"
          >
            <StudioPage
              applyDefaultStyle={isShowcaseStylePending}
              capture={showcaseCapture}
              imageNeeded={aiStudio}
              mode={studioMode}
              recording={studioRecording}
              shown={activeTab === "studio"}
              onAnimate={animate}
              onDefaultStyleApplied={clearShowcaseStylePending}
              onModeChange={setStudioMode}
              onOpenRecordings={() => setActiveTab("record")}
            />
          </div>
        ) : null}
      </main>
      {motionError === null ? null : (
        <div className="surface-floating absolute bottom-5 left-60 right-4 z-20 mx-auto w-fit max-w-md rounded-control">
          <Notice action={<IconButton label="Dismiss" onClick={() => setMotionError(null)}><Cancel aria-hidden="true" size={12} /></IconButton>} tone="danger">{motionError}</Notice>
        </div>
      )}
      </div>
    </div>
  );
}
