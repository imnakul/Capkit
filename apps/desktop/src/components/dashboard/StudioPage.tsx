import { useCallback, useState } from "react";
import type { SavedCapture } from "../../domain/capture";
import type { RecordingArtifacts } from "../../domain/recording";
import { ChevronDown, Film, Image } from "../icons";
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
  onDefaultStyleApplied: () => void;
  onModeChange: (mode: StudioMode) => void;
  onOpenRecordings: () => void;
};

/**
 * One Studio for screenshots and recordings.
 *
 * The image side stays mounted while hidden, because imported files and undo
 * steps live only in it. The video side saves every change to its draft, so it
 * is closed instead, which also lets go of its decoders and graphics memory.
 */
export function StudioPage({
  mode, recording, capture, applyDefaultStyle, onDefaultStyleApplied, onModeChange, onOpenRecordings,
}: StudioPageProps): React.JSX.Element {
  const [exportingSide, setExportingSide] = useState<StudioMode | null>(null);
  // A capture can arrive in the middle of an export. That export needs its side
  // on screen, so the switch waits until it has finished.
  const visible = exportingSide ?? mode;
  const [imageOpened, setImageOpened] = useState(visible === "image");
  if (visible === "image" && !imageOpened) setImageOpened(true);

  const trackImageExport = useCallback((exporting: boolean): void => setExportingSide(exporting ? "image" : null), []);
  const trackVideoExport = useCallback((exporting: boolean): void => setExportingSide(exporting ? "video" : null), []);

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-end gap-3 px-2.5 xl:px-3">
        <Segmented disabled={exportingSide !== null} label="What to edit" options={modes} value={visible} onChange={onModeChange} />
        {visible === "video" ? (
          <Button aria-label="Back to recordings" className="ml-auto" disabled={exportingSide !== null} variant="ghost" onClick={onOpenRecordings}>
            <ChevronDown aria-hidden="true" className="rotate-90" size={14} />
            Recordings
          </Button>
        ) : null}
      </div>

      {imageOpened ? (
        <div className="transition-movement min-h-0 flex-1 duration-settle starting:opacity-0" hidden={visible !== "image"}>
          <ShowcaseView
            active={visible === "image"}
            applyDefaultStyle={applyDefaultStyle}
            initialCapture={capture}
            onDefaultStyleApplied={onDefaultStyleApplied}
            onExportingChange={trackImageExport}
          />
        </div>
      ) : null}
      {visible === "video" ? (
        <div className="transition-movement min-h-0 flex-1 duration-settle starting:opacity-0">
          <StudioView initialRecording={recording} key={recording?.id ?? "latest"} onExportingChange={trackVideoExport} />
        </div>
      ) : null}
    </div>
  );
}
