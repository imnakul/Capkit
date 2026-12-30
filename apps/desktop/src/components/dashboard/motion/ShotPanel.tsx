import {
  defaultTitle, layoutRoom, mediaForLayout, motionAngles, motionEntrances, motionFeels, motionJoins, motionLayouts, motionMoves, shortestMove, shotLength, titleMotions, titlePlaces,
  mediaSize, type MotionMedia, type MotionProject, type Shot, type ShotTitle,
} from "../../../domain/motionProject";
import { angleSettings, hasTimedMove, joinSeconds, longestJoin, moveTiming, retimeMove } from "../../../domain/motionCamera";
import { recordingSrc } from "../../../lib/recordingTauri";
import { Focus, Keyframe, Layers, Motion, Text, Video } from "../../icons";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { CollapsibleSection } from "../../ui/CollapsibleSection";
import { ColorField, ControlLabel, Hint, TextField, Toggle } from "../../ui/fields";
import { Notice } from "../../ui/Notice";
import { Segmented } from "../../ui/Segmented";
import { Slider } from "../../ui/Slider";
import { Tile } from "../../ui/Tile";
import { FocusPicker } from "./FocusPicker";
import { entranceLabels, feelLabels, joinLabels, layoutLabels, moveLabels, options, placeLabels, titleMotionLabels } from "./labels";
import { PoseCard, poseStage } from "./PoseCard";

const startingFocus = { x: 0.1, y: 0.08, width: 0.5, height: 0.4 };

type ShotPanelProps = {
  project: MotionProject;
  shot: Shot;
  index: number;
  /** The export would show the picture larger than it is. */
  soft: boolean;
  revision: number;
  /** The keyframe editor, while the camera is edited by hand. */
  byHand: React.ReactNode;
  paintMedia: (id: string, canvas: HTMLCanvasElement) => boolean;
  /** `preview` plays the shot once, to show what changed. */
  onChange: (patch: Partial<Shot>, options?: { readonly control?: string; readonly preview?: boolean }) => void;
  onEditByHand: () => void;
  /** Gives the whole film the smooth pace. Null when it has it. */
  onSmoother: (() => void) | null;
};

/** Everything about one shot. */
export function ShotPanel({ project, shot, index, soft, revision, byHand, paintMedia, onChange, onEditByHand, onSmoother }: ShotPanelProps): React.JSX.Element {
  const lead = project.media.find((media) => media.id === shot.media[0]);
  const video = project.media.find((media) => media.kind === "video" && shot.media.includes(media.id));
  const { most } = layoutRoom[shot.layout];
  const simple = shot.keys === null;
  const previous = project.shots[index - 1];

  function choose(id: string): void {
    if (most === 1) { onChange({ media: [id] }); return; }
    if (!shot.media.includes(id)) { onChange({ media: [...shot.media, id].slice(-most) }); return; }
    if (shot.media.length > 1) onChange({ media: shot.media.filter((entry) => entry !== id) });
  }

  return (
    <div className="space-y-2.5">
      <CollapsibleSection defaultOpen icon={simple ? Motion : Keyframe} title="Camera">
        {!simple ? byHand : (
          <>
            <div aria-label="Camera angle" className="grid grid-cols-4 gap-2" role="group">
              {motionAngles.map((angle) => (
                <Tile
                  active={shot.angle === angle}
                  caption={angleSettings[angle].label}
                  className="aspect-square"
                  key={angle}
                  label={`Camera angle: ${angleSettings[angle].label}`}
                  preview={<span className={poseStage}><PoseCard angle={angle} className="aspect-square w-3/5" /></span>}
                  onClick={() => onChange({ angle }, { preview: true })}
                />
              ))}
            </div>
            <ControlLabel hint={moveLabels[shot.move].hint} label="Move" />
            <div className="flex flex-wrap gap-1.5">
              {motionMoves.map((move) => (
                <Chip active={shot.move === move} key={move} label={`Move: ${moveLabels[move].label}`} onClick={() => onChange({ move }, { preview: true })}>
                  {moveLabels[move].label}
                </Chip>
              ))}
            </div>
            <Segmented label="Feel" options={options(feelLabels, motionFeels)} value={shot.feel} onChange={(feel) => onChange({ feel }, { preview: true })} />
            {hasTimedMove(shot) ? <MoveTiming shot={shot} onChange={onChange} /> : null}
            {onSmoother === null ? null : (
              <>
                <Hint>This film has the earlier, faster camera timing.</Hint>
                <Button className="w-full" onClick={onSmoother}>Use smoother timing</Button>
              </>
            )}
            <Button className="w-full" onClick={onEditByHand}>
              <Keyframe aria-hidden="true" size={13} />
              Edit the camera by hand
            </Button>
          </>
        )}
      </CollapsibleSection>

      {!simple || lead === undefined ? null : (
        <CollapsibleSection defaultOpen icon={Focus} title="Focus">
          <Toggle
            checked={shot.focus !== null}
            label="Move in on one part"
            onChange={(value) => onChange({ focus: value ? startingFocus : null }, { preview: true })}
          />
          {shot.focus === null ? null : (
            <FocusPicker
              area={shot.focus}
              mediaId={lead.id}
              paint={paintMedia}
              picture={mediaSize(lead)}
              revision={revision}
              onChange={(focus) => onChange({ focus }, { control: "focus" })}
            />
          )}
        </CollapsibleSection>
      )}
      {soft ? <Notice tone="warning">This close, the picture looks soft. Choose a larger area or a sharper picture.</Notice> : null}

      <CollapsibleSection defaultOpen icon={Video} title="Timing">
        <Slider
          display={`${shot.seconds.toFixed(1)} s`}
          label="Length"
          max={shotLength.max}
          min={shotLength.min}
          step={0.1}
          suffix=" s"
          value={shot.seconds}
          onChange={(seconds) => onChange({ seconds }, { control: "seconds" })}
        />
        {index === 0 ? null : (
          <>
            <ControlLabel label="From the shot before" />
            <Segmented label="From the shot before" options={options(joinLabels, motionJoins)} value={shot.join} onChange={(join) => onChange({ join }, { preview: true })} />
            {previous === undefined || shot.join === "cut" ? null : (
              <SecondsSlider
                label={shot.join === "glide" ? "Glide length" : "Dissolve length"}
                max={longestJoin(shot, previous)}
                min={shortestMove}
                value={joinSeconds(shot, previous)}
                onChange={(joinLength) => onChange({ joinLength }, { control: "joinLength" })}
              />
            )}
          </>
        )}
        <ControlLabel label="Entrance" />
        <Segmented label="Entrance" options={options(entranceLabels, motionEntrances)} value={shot.entrance} onChange={(entrance) => onChange({ entrance }, { preview: true })} />
        {video?.kind !== "video" ? null : (
          <>
            <Toggle
              checked={shot.videoStart !== null}
              label="Choose where the video starts"
              onChange={(value) => onChange({ videoStart: value ? 0 : null })}
            />
            {shot.videoStart === null ? null : (
              <Slider
                display={`${shot.videoStart.toFixed(1)} s`}
                label="Video start"
                max={Math.max(0.1, video.recording.durationSeconds)}
                min={0}
                step={0.1}
                suffix=" s"
                value={shot.videoStart}
                onChange={(videoStart) => onChange({ videoStart }, { control: "videoStart" })}
              />
            )}
          </>
        )}
      </CollapsibleSection>

      <CollapsibleSection defaultOpen={project.media.length > 1} icon={Layers} title="Arrangement">
        <Segmented
          label="Arrangement"
          options={options(layoutLabels, motionLayouts)}
          value={shot.layout}
          onChange={(layout) => onChange({ layout, media: mediaForLayout(project, shot.media, layout) }, { preview: true })}
        />
        <div aria-label="In this shot" className="grid grid-cols-4 gap-2" role="group">
          {project.media.map((media) => {
            const order = shot.media.slice(0, most).indexOf(media.id);
            return (
              <Tile
                active={order >= 0}
                caption={order >= 0 && most > 1 ? String(order + 1) : undefined}
                className="aspect-square"
                key={media.id}
                label={order >= 0 ? `Take ${media.name} out of this shot` : `Show ${media.name} in this shot`}
                preview={<MediaThumbnail media={media} />}
                title={media.name}
                onClick={() => choose(media.id)}
              />
            );
          })}
        </div>
        {project.media.length > 1 ? null : <Hint>Add more pictures under Media to show them together.</Hint>}
      </CollapsibleSection>

      <CollapsibleSection defaultOpen={shot.title !== null} icon={Text} title="Title">
        <TitleControls title={shot.title} onChange={(title, control, preview) => onChange({ title }, { control, preview })} />
      </CollapsibleSection>
    </div>
  );
}

/** A length of time in tenths of a second. */
function SecondsSlider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }): React.JSX.Element {
  // Whole steps keep the handle and the value beside it together.
  const last = Math.max(min + 0.1, Math.floor(max * 10 + 0.001) / 10);
  const shown = Math.min(last, Math.max(min, Math.round(value * 10) / 10));
  return <Slider display={`${shown.toFixed(1)} s`} label={label} max={last} min={min} step={0.1} suffix=" s" value={shown} onChange={onChange} />;
}

/** When the camera sets off, and how long it takes to arrive. */
function MoveTiming({ shot, onChange }: Pick<ShotPanelProps, "shot" | "onChange">): React.JSX.Element {
  const { moveStart, moveSeconds } = moveTiming(shot);
  return (
    <>
      <SecondsSlider
        label="Starts after"
        max={shot.seconds - shortestMove}
        min={0}
        value={moveStart}
        onChange={(value) => onChange(retimeMove(shot, { moveStart: value }), { control: "moveStart" })}
      />
      <SecondsSlider
        label="Move lasts"
        max={shot.seconds - moveStart}
        min={shortestMove}
        value={moveSeconds}
        onChange={(value) => onChange(retimeMove(shot, { moveSeconds: value }), { control: "moveSeconds" })}
      />
      {shot.moveStart === null && shot.moveSeconds === null ? null : (
        <Button className="w-full" variant="ghost" onClick={() => onChange({ moveStart: null, moveSeconds: null }, { preview: true })}>Match the length of the shot</Button>
      )}
    </>
  );
}

function TitleControls({ title, onChange }: {
  title: ShotTitle | null;
  onChange: (title: ShotTitle | null, control: string, preview: boolean) => void;
}): React.JSX.Element {
  if (title === null) return <Toggle checked={false} label="Show a title" onChange={() => onChange(defaultTitle, "", false)} />;
  const patch = (next: Partial<ShotTitle>, preview = false): void => onChange({ ...title, ...next }, preview ? "" : `title-${Object.keys(next).join()}`, preview);
  return (
    <>
      <Toggle checked label="Show a title" onChange={() => onChange(null, "", false)} />
      <TextField label="Title" placeholder="Say what’s new" value={title.text} onChange={(text) => patch({ text: text.slice(0, 120) })} />
      <TextField label="Second line" placeholder="Optional" value={title.note} onChange={(note) => patch({ note: note.slice(0, 200) })} />
      <Segmented label="Title position" options={options(placeLabels, titlePlaces)} value={title.place} onChange={(place) => patch({ place }, true)} />
      <div className="flex flex-wrap gap-1.5">
        {titleMotions.map((motion) => (
          <Chip active={title.motion === motion} key={motion} label={`Title appears: ${titleMotionLabels[motion]}`} onClick={() => patch({ motion }, true)}>
            {titleMotionLabels[motion]}
          </Chip>
        ))}
      </div>
      <Slider label="Text size" max={200} min={40} suffix="%" value={title.size} onChange={(size) => patch({ size })} />
      <ColorField label="Text colour" value={title.color} onChange={(color) => patch({ color })} />
    </>
  );
}

/** The first picture of a media item, small. */
export function MediaThumbnail({ media }: { media: MotionMedia }): React.JSX.Element {
  if (media.kind === "image") return <img alt="" className="size-full object-cover object-top" draggable={false} loading="lazy" src={recordingSrc(media.path)} />;
  return <video aria-hidden="true" className="size-full object-cover" muted preload="metadata" src={`${recordingSrc(media.recording.videoPath)}#t=0.1`} tabIndex={-1} />;
}
