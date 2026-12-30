import { mediaSize, motionAspects, outputSize, type MotionMedia, type MotionProject } from "../../../domain/motionProject";
import type { Look, MediaItem } from "../../../domain/showcase";
import type { VideoScene } from "../../../domain/videoScene";
import { AspectRatio, Cube, MouseClick, Sparkles } from "../../icons";
import { CollapsibleSection } from "../../ui/CollapsibleSection";
import { ControlLabel, Hint, Toggle } from "../../ui/fields";
import { Segmented } from "../../ui/Segmented";
import { Slider } from "../../ui/Slider";
import { ClickControls } from "../studio/EffectControls";
import { StagePanel } from "../studio/StudioPanels";
import { ModelPicker } from "./ModelPicker";

type StylePanelProps = {
  project: MotionProject;
  /** The first picture of the selected shot. */
  lead: MotionMedia | undefined;
  images: readonly MediaItem[];
  pickingImage: boolean;
  onChange: (patch: Partial<MotionProject>, control?: string) => void;
  onLook: (patch: Partial<VideoScene>) => void;
  onApplyLook: (look: Look) => void;
  onChooseImage: () => void;
};

type Percent = "size" | "float" | "motionBlur" | "depth" | "shine";

const movement: readonly { readonly id: Percent; readonly label: string; readonly hint?: string; readonly min?: number; readonly max?: number }[] = [
  { id: "size", label: "Size on the stage", min: 30, max: 120 },
  { id: "float", label: "Float", hint: "A slow sway on every shot" },
  { id: "motionBlur", label: "Motion blur", hint: "On fast camera moves" },
  { id: "depth", label: "Depth blur", hint: "Softens what is far from the focus" },
  { id: "shine", label: "Shine", hint: "Light that slides over the glass" },
];

/** What every shot of a film shares. */
export function StylePanel({ project, lead, images, pickingImage, onChange, onLook, onApplyLook, onChooseImage }: StylePanelProps): React.JSX.Element {
  const { width, height } = outputSize(project);
  const picture = lead === undefined ? { width: 1920, height: 1080 } : mediaSize(lead);
  return (
    <div className="space-y-2.5">
      <CollapsibleSection defaultOpen icon={AspectRatio} title="Film">
        <Segmented
          label="Shape"
          options={motionAspects.map(({ id, label, hint }) => ({ value: id, label, ariaLabel: `${label}, ${id}. ${hint}` }))}
          value={project.aspect}
          onChange={(aspect) => onChange({ aspect })}
        />
        <p className="text-label tabular-nums text-content/60">{`${String(width)} × ${String(height)} · ${motionAspects.find(({ id }) => id === project.aspect)?.hint ?? ""}`}</p>
        <Segmented
          label="Frames per second"
          options={[{ value: "60", label: "60 fps" }, { value: "30", label: "30 fps" }]}
          value={project.fps === 60 ? "60" : "30"}
          onChange={(fps) => onChange({ fps: fps === "60" ? 60 : 30 })}
        />
        <Toggle checked={project.uhd} label="Export in 4K" onChange={(uhd) => onChange({ uhd })} />
      </CollapsibleSection>

      <CollapsibleSection defaultOpen icon={Cube} title="3D device">
        <ModelPicker model={project.model} picture={picture} onChange={(model, control) => onChange({ model }, control)} />
      </CollapsibleSection>

      <CollapsibleSection defaultOpen icon={Sparkles} title="Movement & light">
        {movement.map(({ id, label, hint, min = 0, max = 100 }) => (
          <Slider
            {...(hint === undefined ? {} : { hint })}
            key={id}
            label={label}
            max={max}
            min={min}
            suffix="%"
            value={project[id]}
            onChange={(value) => onChange({ [id]: value }, id)}
          />
        ))}
        {project.depth > 0 && project.model !== null ? <Hint>Depth blur works on flat pictures, not on 3D devices.</Hint> : null}
      </CollapsibleSection>

      {project.model === null ? null : <Hint>The 3D device replaces the frame, mockup and corners below.</Hint>}
      <StagePanel
        cameraStage
        images={images}
        mediaSize={picture}
        pickingImage={pickingImage}
        scene={project.look}
        onApplyLook={onApplyLook}
        onChooseImage={onChooseImage}
        onPatch={onLook}
      />

      {!project.media.some((media) => media.kind === "video") ? null : (
        <CollapsibleSection icon={MouseClick} title="Pointer in videos">
          <Toggle checked={project.look.cursor.show} label="Show cursor" onChange={(show) => onLook({ cursor: { ...project.look.cursor, show } })} />
          <Slider label="Size" max={220} min={60} suffix="%" value={project.look.cursor.size} onChange={(size) => onLook({ cursor: { ...project.look.cursor, size } })} />
          <ControlLabel label="Click effect" />
          <ClickControls
            click={project.look.click}
            shown={project.look.cursor.clickHighlight}
            onChange={(clickHighlight, click) => onLook({ cursor: { ...project.look.cursor, clickHighlight }, click })}
          />
        </CollapsibleSection>
      )}
    </div>
  );
}
