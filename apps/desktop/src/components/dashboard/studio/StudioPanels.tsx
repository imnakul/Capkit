import {
  defaultEffectSettings,
  overlayTones,
  hasOwnFrame,
  type BackgroundPresetId,
  type Look,
  type MediaItem,
  type Size,
} from "../../../domain/showcase";
import {
  cameraCorners,
  cameraShapes,
  pointerShapes,
  type AudioMix,
  type CameraLayout,
  type CursorStyle,
  type PointerShape,
  type VideoScene,
  type ZoomSettings,
} from "../../../domain/videoScene";
import { keystrokeModes, keystrokePositions, type KeystrokeMode, type KeystrokeSettings } from "../../../domain/keystrokes";
import { zoomFeels, zoomFeelSettings } from "../../../domain/studioCamera";
import { SelectPointer, Frame, Image, ImageAdd, Keyboard, Layers, MagicWand, Magnifier, MouseClick, Mic, Palette, Speaker, Sparkles, Smartphone, Video } from "../../icons";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { CollapsibleSection } from "../../ui/CollapsibleSection";
import { ColorField, ControlLabel, Hint, Toggle } from "../../ui/fields";
import { Segmented } from "../../ui/Segmented";
import { Slider } from "../../ui/Slider";
import { DeviceControls } from "./DeviceControls";
import { AnimatedBackdrop, ClickControls, MagnifierControls, TiltControls } from "./EffectControls";
import { ImageGrid, LookGrid, PresetGrid } from "./pickers";

/** `bottom-right` → `Bottom right`. */
function sentenceCase(id: string): string {
  const words = id.replace("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const pointerLabels: Record<PointerShape, string> = { arrow: "Arrow", rounded: "Rounded", dot: "Dot" };

export type ScenePatch = (patch: Partial<VideoScene>) => void;

const keystrokeModeLabels: Record<KeystrokeMode, { label: string; description: string }> = {
  shortcuts: { label: "Shortcuts", description: "Show only Ctrl, Alt, and Win shortcuts" },
  all: { label: "All keys", description: "Show shortcuts and named keys such as Enter and Tab" },
};

export type StagePanelProps = {
  scene: VideoScene;
  onPatch: ScenePatch;
  onApplyLook: (look: Look) => void;
  /** The recording being framed. */
  mediaSize: Size;
  /** Background images from this PC, shared with Showcase. */
  images: readonly MediaItem[];
  /** True while the system picker is open or the chosen file is being registered. */
  pickingImage: boolean;
  onChooseImage: () => void;
  /** In Motion the camera decides the angle and the room around the picture. */
  cameraStage?: boolean;
};

/** Background, padding, and effects — the Showcase treatment applied to video. */
export function StagePanel({ scene, mediaSize, onPatch, onApplyLook, images, pickingImage, onChooseImage, cameraStage = false }: StagePanelProps): React.JSX.Element {
  const selection = scene.scene.background;
  const activePreset: BackgroundPresetId | null = selection.kind === "preset" ? selection.id : null;
  const activeImage = selection.kind === "image" ? selection.path : null;
  return (
    <div className="space-y-2.5">
      <div className="space-y-2">
        <ControlLabel hint="Backdrop + frame + effects" label="Looks" />
        <LookGrid onApply={onApplyLook} />
      </div>

      <CollapsibleSection defaultOpen={hasOwnFrame(scene.frame)} icon={Smartphone} title="Device">
        <DeviceControls frame={scene.frame} mediaSize={mediaSize} onPatchFrame={(patch) => onPatch({ frame: { ...scene.frame, ...patch } })} />
      </CollapsibleSection>

      {cameraStage ? null : (
        <Toggle
          checked={scene.scene.backgroundEnabled}
          label="Background"
          onChange={(value) => onPatch({ scene: { ...scene.scene, backgroundEnabled: value } })}
        />
      )}

      <div className={scene.scene.backgroundEnabled ? "space-y-2.5" : "pointer-events-none space-y-2.5 opacity-40"}>
        <CollapsibleSection defaultOpen icon={Sparkles} title="Moving backdrop">
          <AnimatedBackdrop
            selected={selection.kind === "animated" ? selection : null}
            onSelect={(background) => onPatch({ scene: { ...scene.scene, background } })}
          />
        </CollapsibleSection>

        <CollapsibleSection defaultOpen={selection.kind !== "animated"} icon={Palette} title="Backdrop">
          <div className="space-y-2">
            <Button
              aria-label="Choose a background image from this computer"
              className="w-full"
              disabled={pickingImage}
              onClick={onChooseImage}
            >
              <ImageAdd aria-hidden="true" size={14} />
              {pickingImage ? "Opening…" : "Choose image from this PC"}
            </Button>
            {images.length > 0 ? (
              <ImageGrid
                activePath={activeImage}
                images={images}
                label="Your background images"
                onSelect={(item) => onPatch({ scene: { ...scene.scene, backgroundEnabled: true, background: { kind: "image", path: item.path, url: item.url } } })}
              />
            ) : null}
          </div>
          <PresetGrid active={activePreset} onSelect={(id) => onPatch({ scene: { ...scene.scene, background: { kind: "preset", id } } })} />
          <ColorField
            label="Custom colour"
            value={scene.scene.customColor}
            onChange={(value) => onPatch({ scene: { ...scene.scene, customColor: value, background: { kind: "color", value } } })}
          />
        </CollapsibleSection>

        <CollapsibleSection defaultOpen icon={Image} title={cameraStage ? "Corners & shadow" : "Padding & radius"}>
          {cameraStage ? null : (
            <Slider
              label="Padding"
              max={200}
              min={0}
              suffix="px"
              value={scene.scene.paddingTop}
              onChange={(value) =>
                onPatch({
                  scene: { ...scene.scene, paddingTop: value, paddingRight: value, paddingBottom: value, paddingLeft: value },
                })
              }
            />
          )}
          {/* A device or mockup has its own corners. */}
          {hasOwnFrame(scene.frame) ? null : (
            <Slider
              label="Corner radius"
              max={64}
              min={0}
              suffix="px"
              value={scene.scene.cornerRadius}
              onChange={(value) => onPatch({ scene: { ...scene.scene, cornerRadius: value } })}
            />
          )}
          <Slider
            label="Shadow"
            max={100}
            min={0}
            suffix="%"
            value={scene.frame.shadow}
            onChange={(value) => onPatch({ frame: { ...scene.frame, shadow: value } })}
          />
        </CollapsibleSection>

        {cameraStage ? null : (
          <CollapsibleSection icon={Frame} title="3D tilt">
            <TiltControls tilt={scene.tilt} onChange={(tilt) => onPatch({ tilt })} />
          </CollapsibleSection>
        )}

        <CollapsibleSection icon={Layers} title="Overlay">
          <div className="grid grid-cols-3 gap-1.5">
            {overlayTones.map((tone) => (
              <Chip
                active={scene.scene.overlayTone === tone.id}
                key={tone.id}
                label={`Use the ${tone.label} overlay`}
                onClick={() => onPatch({ scene: { ...scene.scene, overlayTone: tone.id } })}
              >
                {tone.label}
              </Chip>
            ))}
          </div>
          <Slider
            label="Overlay strength"
            max={90}
            min={0}
            suffix="%"
            value={scene.scene.overlayStrength}
            onChange={(value) => onPatch({ scene: { ...scene.scene, overlayStrength: value } })}
          />
        </CollapsibleSection>

        <CollapsibleSection
          icon={MagicWand}
          resetLabel="Reset background effects"
          title="Effects"
          onReset={() => onPatch({ scene: { ...scene.scene, effects: defaultEffectSettings } })}
        >
          <Slider label="Noise" max={100} min={0} suffix="%" value={scene.scene.effects.noise} onChange={(value) => onPatch({ scene: { ...scene.scene, effects: { ...scene.scene.effects, noise: value } } })} />
          <Slider label="Vignette" max={100} min={0} suffix="%" value={scene.scene.effects.vignette} onChange={(value) => onPatch({ scene: { ...scene.scene, effects: { ...scene.scene.effects, vignette: value } } })} />
          <Slider label="Spotlight" max={100} min={0} suffix="%" value={scene.scene.effects.spotlight} onChange={(value) => onPatch({ scene: { ...scene.scene, effects: { ...scene.scene.effects, spotlight: value } } })} />
        </CollapsibleSection>
      </div>
    </div>
  );
}

/** Cursor smoothing, zoom on click, and the camera. */
export function MotionPanel({
  scene,
  cursorInVideo,
  hasCursorTrack,
  hasCameraTrack,
  clickCount,
  onPatch,
  onPatchCursor,
  onPatchZoom,
  onPatchCamera,
  keysRecorded,
  onPatchKeystrokes,
}: {
  scene: VideoScene;
  cursorInVideo: boolean;
  hasCursorTrack: boolean;
  keysRecorded: boolean;
  hasCameraTrack: boolean;
  clickCount: number;
  onPatch: ScenePatch;
  onPatchCursor: (patch: Partial<CursorStyle>) => void;
  onPatchZoom: (patch: Partial<ZoomSettings>) => void;
  onPatchCamera: (patch: Partial<CameraLayout>) => void;
  onPatchKeystrokes: (patch: Partial<KeystrokeSettings>) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-2.5">
      {hasCursorTrack ? null : (
        <Hint>
          This clip has no cursor track. You can still add zooms manually.
        </Hint>
      )}

      <div className={hasCursorTrack ? "space-y-2.5" : "pointer-events-none space-y-2.5 opacity-40"}>
        <CollapsibleSection defaultOpen icon={SelectPointer} title="Cursor">
          {cursorInVideo ? (
            <p className="text-label leading-5 text-content/60">The system cursor is part of this video.</p>
          ) : null}
          <fieldset className="min-w-0 space-y-2 border-0 p-0 disabled:opacity-50" disabled={cursorInVideo || !hasCursorTrack}>
          <Toggle checked={scene.cursor.show && !cursorInVideo} disabled={cursorInVideo || !hasCursorTrack} label="Show cursor" onChange={(value) => onPatchCursor({ show: value })} />
          <div className="flex gap-1.5">
            <Chip active={scene.cursor.smoothing === 25} label="Natural cursor motion" onClick={() => onPatchCursor({ smoothing: 25 })}>Natural</Chip>
            <Chip active={scene.cursor.smoothing === 65} label="Smooth cursor motion" onClick={() => onPatchCursor({ smoothing: 65 })}>Smooth</Chip>
          </div>
          <Slider
            hint="Higher removes more jitter"
            label="Smoothing"
            max={95}
            min={0}
            suffix="%"
            value={scene.cursor.smoothing}
            onChange={(value) => onPatchCursor({ smoothing: value })}
          />
          <Slider label="Size" max={220} min={60} suffix="%" value={scene.cursor.size} onChange={(value) => onPatchCursor({ size: value })} />
          <Segmented
            disabled={cursorInVideo || !hasCursorTrack}
            label="Pointer shape"
            options={pointerShapes.map((shape) => ({ value: shape, label: pointerLabels[shape] }))}
            value={scene.cursor.shape}
            onChange={(shape) => onPatchCursor({ shape })}
          />
          <ColorField label="Pointer colour" value={scene.cursor.tint} onChange={(tint) => onPatchCursor({ tint })} />
          <Slider hint="A soft trail behind fast moves" label="Motion blur" max={100} min={0} suffix="%" value={scene.cursor.motionBlur} onChange={(motionBlur) => onPatchCursor({ motionBlur })} />
          <Toggle checked={scene.cursor.press} label="Press in on click" onChange={(press) => onPatchCursor({ press })} />
          <Toggle checked={scene.cursor.hideWhenIdle} label="Hide when still" onChange={(hideWhenIdle) => onPatchCursor({ hideWhenIdle })} />
          </fieldset>
        </CollapsibleSection>

        <CollapsibleSection defaultOpen icon={MouseClick} title="Click effect">
          <ClickControls
            click={scene.click}
            shown={scene.cursor.clickHighlight}
            onChange={(clickHighlight, click) => onPatch({ cursor: { ...scene.cursor, clickHighlight }, click })}
          />
        </CollapsibleSection>

        <CollapsibleSection defaultOpen icon={Sparkles} title="Zoom on click">
          <Toggle checked={scene.zoom.enabled} label="Automatic zoom" onChange={(value) => onPatchZoom({ enabled: value })} />
          <Toggle
            checked={keysRecorded && scene.zoom.followTyping}
            disabled={!keysRecorded}
            label="Follow typing"
            onChange={(value) => onPatchZoom({ followTyping: value })}
          />
          <ControlLabel hint={`${String(clickCount)} clicks found`} label="Detected" />
          <Segmented
            label="Zoom feel"
            options={zoomFeels.map((feel) => ({ value: feel, label: zoomFeelSettings[feel].label }))}
            value={scene.zoom.feel}
            onChange={(feel) => onPatchZoom({ feel, transitionSeconds: zoomFeelSettings[feel].transition })}
          />
          <Slider label="Zoom level" max={300} min={110} suffix="%" value={Math.round(scene.zoom.scale * 100)} onChange={(value) => onPatchZoom({ scale: value / 100 })} />
          <Slider
            hint="How early the zoom starts moving"
            label="Lead-in"
            display={`${scene.zoom.leadSeconds.toFixed(2)} s`}
            max={100}
            min={0}
            suffix=" s"
            value={Math.round(scene.zoom.leadSeconds * 100)}
            onChange={(value) => onPatchZoom({ leadSeconds: value / 100 })}
          />
          <Slider
            hint="How long it stays in after the last click"
            label="Hold"
            display={`${scene.zoom.holdSeconds.toFixed(2)} s`}
            max={300}
            min={0}
            suffix=" s"
            value={Math.round(scene.zoom.holdSeconds * 100)}
            onChange={(value) => onPatchZoom({ holdSeconds: value / 100 })}
          />
          <Slider hint="Softens the picture while the camera moves" label="Camera blur" max={100} min={0} suffix="%" value={scene.zoom.motionBlur} onChange={(motionBlur) => onPatchZoom({ motionBlur })} />
        </CollapsibleSection>

        <CollapsibleSection icon={Magnifier} title="Magnifier">
          <MagnifierControls magnifier={scene.magnifier} onChange={(magnifier) => onPatch({ magnifier })} />
        </CollapsibleSection>

        <CollapsibleSection icon={Keyboard} title="Keystrokes">
          {keysRecorded ? null : (
            <Hint>
              Keys were not recorded for this clip. Turn on Keystrokes in the recorder to show shortcuts next time.
            </Hint>
          )}
          <Toggle checked={scene.keystrokes.show} label="Show labels" onChange={(value) => onPatchKeystrokes({ show: value })} />
          <div className={scene.keystrokes.show ? "space-y-2.5" : "pointer-events-none space-y-2.5 opacity-40"}>
            <ControlLabel hint="Typed text is never recorded" label="Keys" />
            <div className="grid grid-cols-2 gap-1.5">
              {keystrokeModes.map((mode) => (
                <Chip active={scene.keystrokes.mode === mode} key={mode} label={keystrokeModeLabels[mode].description} onClick={() => onPatchKeystrokes({ mode })}>
                  {keystrokeModeLabels[mode].label}
                </Chip>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {keystrokePositions.map((position) => (
                <Chip active={scene.keystrokes.position === position} key={position} label={`Place labels at the ${position}`} onClick={() => onPatchKeystrokes({ position })}>
                  {sentenceCase(position)}
                </Chip>
              ))}
            </div>
            <Slider label="Label size" max={200} min={60} suffix="%" value={scene.keystrokes.size} onChange={(value) => onPatchKeystrokes({ size: value })} />
            <Toggle checked={scene.keystrokes.clickLabels} label="Label clicks" onChange={(value) => onPatchKeystrokes({ clickLabels: value })} />
          </div>
        </CollapsibleSection>
      </div>

      <CollapsibleSection icon={Video} title="Camera">
        {hasCameraTrack ? null : (
          <Hint>
            This recording has no camera
          </Hint>
        )}
        <Toggle checked={scene.camera.show} label="Show camera" onChange={(value) => onPatchCamera({ show: value })} disabled={!hasCameraTrack} />
        <div className={scene.camera.show ? "space-y-3.5" : "pointer-events-none space-y-3.5 opacity-40"}>
          <div className="grid grid-cols-3 gap-1.5">
            {cameraShapes.map((shape) => (
              <Chip active={scene.camera.shape === shape} key={shape} label={`Use a ${shape} camera`} onClick={() => onPatchCamera({ shape })}>
                {sentenceCase(shape)}
              </Chip>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {cameraCorners.map((corner) => (
              <Chip active={scene.camera.corner === corner && scene.camera.position === null} key={corner} label={`Place the camera ${corner.replace("-", " ")}`} onClick={() => onPatchCamera({ corner, position: null })}>
                {sentenceCase(corner)}
              </Chip>
            ))}
          </div>
          <Slider label="Camera size" max={45} min={10} suffix="%" value={scene.camera.size} onChange={(value) => onPatchCamera({ size: value })} />
          <Toggle checked={scene.camera.mirrored} label="Mirror" onChange={(value) => onPatchCamera({ mirrored: value })} />
        </div>
      </CollapsibleSection>
    </div>
  );
}

/** Track balance for the two audio sidecars. */
export function AudioPanel({
  mix,
  hasSystem,
  hasMicrophone,
  onPatch,
}: {
  mix: AudioMix;
  hasSystem: boolean;
  hasMicrophone: boolean;
  onPatch: (patch: Partial<AudioMix>) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-2.5">
      {!hasSystem && !hasMicrophone ? (
        <Hint>
          This recording has no audio tracks. Turn on system audio or the microphone in the recorder before recording.
        </Hint>
      ) : null}

      {hasSystem ? (
        <CollapsibleSection defaultOpen icon={Speaker} title="System audio">
          <Toggle checked={!mix.systemMuted} label="Enabled" onChange={(value) => onPatch({ systemMuted: !value })} />
          <Slider label="Volume" max={150} min={0} suffix="%" value={mix.systemVolume} onChange={(value) => onPatch({ systemVolume: value })} />
        </CollapsibleSection>
      ) : null}

      {hasMicrophone ? (
        <CollapsibleSection defaultOpen icon={Mic} title="Microphone">
          <Toggle checked={!mix.microphoneMuted} label="Enabled" onChange={(value) => onPatch({ microphoneMuted: !value })} />
          <Slider label="Volume" max={150} min={0} suffix="%" value={mix.microphoneVolume} onChange={(value) => onPatch({ microphoneVolume: value })} />
        </CollapsibleSection>
      ) : null}

      <CollapsibleSection icon={Frame} title="About the tracks">
        <p className="text-label leading-5 text-content/60">
          System audio and the microphone are recorded separately so they can be balanced here. They are mixed together when you export.
        </p>
      </CollapsibleSection>
    </div>
  );
}
