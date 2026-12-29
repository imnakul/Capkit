import { useCallback, useRef, useState } from "react";
import type { SavedCapture } from "../../domain/capture";
import type { RecordingArtifacts } from "../../domain/recording";
import type { ReadDesign } from "../../lib/motionMedia";
import { ChevronDown, Film, Image, Motion } from "../icons";
import { Button } from "../ui/Button";
import { Segmented } from "../ui/Segmented";
import { ShowcaseView } from "./ShowcaseView";
import { StudioView } from "./StudioView";

export type StudioMode = "image" | "video";

const modes = [
  { value: "image", label: "Image", icon: <Image aria-hidden="true" size={13} /> },
  { value: "video", label: "Video", icon: <Film aria-hidden="true" size={13} /> },
] as const;

type StudioPageProps = {
  mode: StudioMode;
  /** The recording to edit, or null for the latest one. */
  recording: RecordingArtifacts | null;
  capture: SavedCapture | null;
  applyDefaultStyle: boolean;
  onAnimate: (read: ReadDesign) => Promise<void>;
  onDefaultStyleApplied: () => void;
  onModeChange: (mode: StudioMode) => void;
  onOpenRecordings: () => void;
  /** False while another tab is open and this page only works out of sight. */
  shown?: boolean;
  /** Keeps the image side loaded for AI control, on screen or not. */
  imageNeeded?: boolean;
};

/**
 * One Studio for screenshots and recordings.
 *
 * The image side stays mounted while hidden, because imported files and undo
 * steps live only in it. The video side saves every change to its draft, so it
 * is closed instead, which also lets go of its decoders and graphics memory.
 */
export function StudioPage({
  mode, recording, capture, applyDefaultStyle, onAnimate, onDefaultStyleApplied, onModeChange, onOpenRecordings, shown = true, imageNeeded = false,
}: StudioPageProps): React.JSX.Element {
  const [exportingSide, setExportingSide] = useState<StudioMode | null>(null);
  // A capture can arrive in the middle of an export. That export needs its side
  // on screen, so the switch waits until it has finished.
  const visible = exportingSide ?? mode;
  const [imageOpened, setImageOpened] = useState(visible === "image");
  if ((visible === "image" || imageNeeded) && !imageOpened) setImageOpened(true);
  const imageShown = visible === "image";

  const [animating, setAnimating] = useState(false);
  const imageDesign = useRef<ReadDesign | null>(null);
  const videoDesign = useRef<ReadDesign | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const shareImage = useCallback((read: ReadDesign | null): void => { imageDesign.current = read; setImageReady(read !== null); }, []);
  const shareVideo = useCallback((read: ReadDesign | null): void => { videoDesign.current = read; setVideoReady(read !== null); }, []);

  async function animate(): Promise<void> {
    const read = visible === "image" ? imageDesign.current : videoDesign.current;
    if (read === null) return;
    setAnimating(true);
    await onAnimate(read);
    setAnimating(false);
  }

  const trackImageExport = useCallback((exporting: boolean): void => setExportingSide(exporting ? "image" : null), []);
  const trackVideoExport = useCallback((exporting: boolean): void => setExportingSide(exporting ? "video" : null), []);

  return (
    <div className="relative flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-end gap-3 px-2.5 xl:px-3">
        <Segmented disabled={exportingSide !== null} label="What to edit" options={modes} value={visible} onChange={onModeChange} />
        <Button
          className="ml-auto"
          disabled={exportingSide !== null || animating || !(visible === "image" ? imageReady : videoReady)}
          variant="ghost"
          onClick={() => void animate()}
        >
          <Motion aria-hidden="true" size={14} />
          Animate in Motion
        </Button>
        {visible === "video" ? (
          <Button aria-label="Back to recordings" disabled={exportingSide !== null} variant="ghost" onClick={onOpenRecordings}>
            <ChevronDown aria-hidden="true" className="rotate-90" size={14} />
            Recordings
          </Button>
        ) : null}
      </div>

      {imageOpened ? (
        <div
          aria-hidden={imageShown ? undefined : true}
          // Out of sight it keeps its size, because AI control draws what is laid out here.
          className={!imageShown && imageNeeded ? "pointer-events-none absolute inset-x-0 bottom-0 top-11 opacity-0" : "transition-movement min-h-0 flex-1 duration-settle starting:opacity-0"}
          hidden={!imageShown && !imageNeeded}
          inert={!imageShown}
        >
          <ShowcaseView
            active={shown && imageShown}
            applyDefaultStyle={applyDefaultStyle}
            initialCapture={capture}
            onDefaultStyleApplied={onDefaultStyleApplied}
            onDesignChange={shareImage}
            onExportingChange={trackImageExport}
          />
        </div>
      ) : null}
      {shown && visible === "video" ? (
        <div className="transition-movement min-h-0 flex-1 duration-settle starting:opacity-0">
          <StudioView initialRecording={recording} key={recording?.id ?? "latest"} onDesignChange={shareVideo} onExportingChange={trackVideoExport} />
        </div>
      ) : null}
    </div>
  );
}
