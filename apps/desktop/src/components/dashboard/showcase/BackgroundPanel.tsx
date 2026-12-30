import { Computer, Copy, Delete, Download, FolderAdd, Frame, Image, ImageAdd, Layers, MagicWand, Palette, Redo, RotateCounterClockwise, Save, Smartphone, Sparkles, Star, Tablet, Text, Undo } from "../../icons";
import {
  defaultEffectSettings,
  defaultSceneSettings,
  overlayTones,
  hasOwnFrame,
  type BackgroundPresetId,
  type FrameId,
  type FrameSettings,
  type ImageSettings,
  type Look,
  type MediaFolder,
  type MediaItem,
  type SavedStyle,
  type SceneSettings,
  type Size,
  type TextSettings,
} from "../../../domain/showcase";
import { Button } from "../../ui/Button";
import { Chip } from "../../ui/Chip";
import { CollapsibleSection } from "../../ui/CollapsibleSection";
import { ColorField, ControlLabel, Hint, PanelHeading, TextField, Toggle } from "../../ui/fields";
import { IconButton } from "../../ui/IconButton";
import { PanelTabs } from "../../ui/PanelTabs";
import { Slider } from "../../ui/Slider";
import { AnimatedBackdrop } from "../studio/EffectControls";
import { DeviceControls } from "../studio/DeviceControls";
import { ImageGrid, LookGrid, PresetGrid } from "../studio/pickers";
import { EffectSliders } from "./ImagePanel";

export type DecorTab = "background" | "frame" | "text";
export type PaddingSide = "top" | "right" | "bottom" | "left";

const decorTabs: readonly { id: DecorTab; label: string; ariaLabel: string; icon: React.ReactNode }[] = [
  { id: "background", label: "Background", ariaLabel: "Show Background controls", icon: <Palette aria-hidden="true" size={14} /> },
  { id: "frame", label: "Frame", ariaLabel: "Show Frame controls", icon: <Frame aria-hidden="true" size={14} /> },
  { id: "text", label: "Text", ariaLabel: "Show Text controls", icon: <Text aria-hidden="true" size={14} /> },
];

/** The last four came before drawn devices. Only designs that already use one still offer it. */
const frameOptions: readonly { id: FrameId; label: string; icon: typeof Computer; replaced?: true }[] = [
  { id: "clean", label: "Clean", icon: Layers },
  { id: "browser", label: "Browser", icon: Computer },
  { id: "glass", label: "Glass", icon: Sparkles },
  { id: "iphone", label: "Mobile", icon: Smartphone, replaced: true },
  { id: "tablet", label: "Tablet", icon: Tablet, replaced: true },
  { id: "laptop", label: "Laptop", icon: Computer, replaced: true },
  { id: "desktop", label: "Desktop", icon: Computer, replaced: true },
];

export type BackgroundPanelProps = {
  activeTab: DecorTab;
  busy: boolean;
  scene: SceneSettings;
  frame: FrameSettings;
  image: ImageSettings;
  /** The picture after cropping and turning. */
  mediaSize: Size;
  text: TextSettings;
  libraryImages: readonly MediaItem[];
  folders: readonly MediaFolder[];
  styles: readonly SavedStyle[];
  /** The style applied to captures sent to Studio, or null. */
  defaultStyleId: string | null;
  styleName: string;
  search: string;
  stylesOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onTabChange: (tab: DecorTab) => void;
  onPatchScene: (patch: Partial<SceneSettings>, mergeKey?: string) => void;
  onPatchFrame: (patch: Partial<FrameSettings>, mergeKey?: string) => void;
  onPatchImage: (patch: Partial<ImageSettings>, mergeKey?: string) => void;
  onPatchText: (patch: Partial<TextSettings>, mergeKey?: string) => void;
  onPaddingChange: (side: PaddingSide, value: number) => void;
  onApplyLook: (look: Look) => void;
  onAddImage: () => void;
  onAddFolder: () => void;
  onRemoveFolder: (path: string) => void;
  onRegenerate: () => void;
  onResetScene: () => void;
  onResetFrame: () => void;
  onResetText: () => void;
  onResetAll: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onStyleNameChange: (value: string) => void;
  onSearchChange: (value: string) => void;
  onStylesOpenChange: (value: boolean) => void;
  onSaveStyle: () => void;
  onApplyStyle: (style: SavedStyle) => void;
  onDeleteStyle: (id: string) => void;
  onDefaultStyleChange: (id: string | null) => void;
};

/** Everything that happens *around* the image, plus the studio's own actions. */
export function BackgroundPanel(props: BackgroundPanelProps): React.JSX.Element {
  const { activeTab, canRedo, canUndo, styles, styleName, stylesOpen } = props;
  return (
    <aside aria-label="Background panel" className="surface-panel flex min-h-0 flex-col rounded-panel">
      <div className="shrink-0 border-b border-content/10 px-2 py-2">
        <div className="flex items-center gap-1.5">
          <IconButton disabled={!canUndo} label="Undo the last change" size="medium" variant="outlined" onClick={props.onUndo}>
            <Undo aria-hidden="true" size={14} />
          </IconButton>
          <IconButton disabled={!canRedo} label="Redo the last change" size="medium" variant="outlined" onClick={props.onRedo}>
            <Redo aria-hidden="true" size={14} />
          </IconButton>
          <Button
            aria-expanded={stylesOpen}
            aria-label="Saved styles"
            className="h-8 flex-1"
            onClick={() => props.onStylesOpenChange(!stylesOpen)}
          >
            <Save aria-hidden="true" size={14} />
            Styles
            {styles.length === 0 ? null : <span className="font-mono text-caption text-content/45">{styles.length}</span>}
          </Button>
          <IconButton label="Reset the image" size="medium" variant="outlined" onClick={props.onResetAll}>
            <RotateCounterClockwise aria-hidden="true" size={14} />
          </IconButton>
        </div>

        {stylesOpen ? (
          <div className="surface-control mt-2 space-y-2 rounded-control p-2">
            <div className="flex items-end gap-1.5">
              <div className="min-w-0 flex-1">
                <TextField label="Style name" placeholder="Launch shots" value={styleName} onChange={props.onStyleNameChange} />
              </div>
              <Button aria-label="Save the current composition as a style" className="h-8" disabled={styleName.trim() === ""} onClick={props.onSaveStyle}>
                <Download aria-hidden="true" size={13} />
                Save
              </Button>
            </div>
            {styles.length === 0 ? (
              <p className="text-label leading-4 text-content/45">
                Save a composition once and reuse it on every future capture in one click.
              </p>
            ) : (
              <ul className="space-y-1">
                {styles.map((style) => (
                  <li className="flex items-center gap-1" key={style.id}>
                    <Button
                      aria-label={`Apply the ${style.name} style`}
                      className="min-w-0 flex-1 justify-start"
                      onClick={() => props.onApplyStyle(style)}
                    >
                      <Copy aria-hidden="true" size={12} />
                      <span className="truncate">{style.name}</span>
                    </Button>
                    <IconButton
                      aria-pressed={style.id === props.defaultStyleId}
                      className="aria-pressed:text-warning"
                      label={`Apply ${style.name} to captures sent to Studio`}
                      title={style.id === props.defaultStyleId ? "Default for new captures" : "Make default for new captures"}
                      onClick={() => props.onDefaultStyleChange(style.id === props.defaultStyleId ? null : style.id)}
                    >
                      <Star aria-hidden="true" size={12} strokeWidth={style.id === props.defaultStyleId ? 2.4 : 1.8} />
                    </IconButton>
                    <IconButton label={`Delete the ${style.name} style`} onClick={() => props.onDeleteStyle(style.id)}>
                      <Delete aria-hidden="true" size={12} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </div>

      <div className="shrink-0 px-1 pt-1">
        <PanelTabs active={activeTab} label="Background panel sections" tabs={decorTabs} onSelect={props.onTabChange} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5" role="tabpanel">
        {activeTab === "background" ? <BackgroundControls {...props} /> : null}
        {activeTab === "frame" ? <FrameControls {...props} /> : null}
        {activeTab === "text" ? <TextControls {...props} /> : null}
      </div>
    </aside>
  );
}

function BackgroundControls(props: BackgroundPanelProps): React.JSX.Element {
  const { scene, libraryImages, folders, busy, search } = props;
  const activeImagePath = scene.background.kind === "image" ? scene.background.path : null;
  const activePresetId: BackgroundPresetId | null = scene.background.kind === "preset" ? scene.background.id : null;
  const selectImage = (item: MediaItem): void => props.onPatchScene({ background: { kind: "image", path: item.path, url: item.url }, backgroundEnabled: true });
  const needle = search.trim().toLowerCase();
  const matches = (item: MediaItem): boolean => needle === "" || item.fileName.toLowerCase().includes(needle);
  const matchedLibrary = libraryImages.filter((item) => matches(item));
  const matchedFolders = folders
    .map((folder) => ({ ...folder, images: folder.images.filter((item) => matches(item)) }))
    .filter((folder) => needle === "" || folder.images.length > 0);

  return (
    <div className="space-y-3">
      <PanelHeading resetLabel="Reset the background panel" title="Set the stage" onReset={props.onResetScene} />

      <div className="space-y-2">
        <ControlLabel hint="Backdrop + frame + effects" label="Looks" />
        <LookGrid onApply={props.onApplyLook} />
      </div>

      <Toggle checked={scene.backgroundEnabled} label="Background" onChange={(value) => props.onPatchScene({ backgroundEnabled: value })} />
      {scene.backgroundEnabled ? null : (
        <Hint>
          The stage is removed entirely, so the export is just the image.
        </Hint>
      )}

      <div className={scene.backgroundEnabled ? "space-y-2.5" : "pointer-events-none space-y-2.5 opacity-40"}>
        <CollapsibleSection defaultOpen icon={Sparkles} title="Flowing backdrop">
          <AnimatedBackdrop
            still
            selected={scene.background.kind === "animated" ? scene.background : null}
            onSelect={(background) => props.onPatchScene({ background }, "flowingBackdrop")}
          />
        </CollapsibleSection>

        <CollapsibleSection
          defaultOpen={scene.background.kind !== "animated"}
          icon={Palette}
          resetLabel="Reset the backdrop"
          title="Backdrop"
          onReset={() => props.onPatchScene({ background: defaultSceneSettings.background, customColor: defaultSceneSettings.customColor, backgroundBlur: 0 })}
        >
          <ControlLabel hint="Only the fill behind your image" label="Backdrop fill" />
          <Button aria-label="Generate a background from the image colours" className="w-full" onClick={props.onRegenerate}>
            <MagicWand aria-hidden="true" size={13} />
            Match the image
          </Button>
          <PresetGrid active={activePresetId} onSelect={(id) => props.onPatchScene({ background: { kind: "preset", id } })} />
          <ColorField
            label="Custom colour"
            value={scene.customColor}
            onChange={(value) => props.onPatchScene({ customColor: value, background: { kind: "color", value } }, "customColor")}
          />
          <Slider label="Background blur" max={40} min={0} suffix="px" value={scene.backgroundBlur} onChange={(value) => props.onPatchScene({ backgroundBlur: value }, "backgroundBlur")} />
        </CollapsibleSection>

        <CollapsibleSection icon={Layers} resetLabel="Reset the overlay" title="Overlay" onReset={() => props.onPatchScene({ overlayTone: "none", overlayStrength: 25 })}>
          <div className="grid grid-cols-3 gap-1.5">
            {overlayTones.map((tone) => (
              <Chip active={scene.overlayTone === tone.id} key={tone.id} label={`Use the ${tone.label} overlay`} onClick={() => props.onPatchScene({ overlayTone: tone.id })}>
                {tone.label}
              </Chip>
            ))}
          </div>
          <Slider label="Overlay strength" max={90} min={0} suffix="%" value={scene.overlayStrength} onChange={(value) => props.onPatchScene({ overlayStrength: value }, "overlayStrength")} />
        </CollapsibleSection>

        <CollapsibleSection icon={MagicWand} resetLabel="Reset background effects" title="Effects" onReset={() => props.onPatchScene({ effects: defaultEffectSettings })}>
          <ControlLabel hint="Applied to the stage only" label="Texture & light" />
          <EffectSliders effects={scene.effects} scope="background" onChange={(patch, mergeKey) => props.onPatchScene({ effects: { ...scene.effects, ...patch } }, mergeKey)} />
        </CollapsibleSection>

        <CollapsibleSection
          icon={Image}
          resetLabel="Reset padding"
          title="Padding & radius"
          onReset={() => props.onPatchScene({ paddingTop: 56, paddingRight: 56, paddingBottom: 56, paddingLeft: 56, paddingLinked: true, cornerRadius: 20 })}
        >
          <div className="flex items-center justify-between gap-2">
            <ControlLabel label="Padding" />
            <Chip
              active={scene.paddingLinked}
              label={scene.paddingLinked ? "Unlink padding sides" : "Link padding sides"}
              onClick={() => props.onPatchScene({ paddingLinked: !scene.paddingLinked })}
            >
              {scene.paddingLinked ? "Linked" : "Independent"}
            </Chip>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4">
            <Slider label="Top" max={200} min={0} suffix="px" value={scene.paddingTop} onChange={(value) => props.onPaddingChange("top", value)} />
            <Slider label="Right" max={200} min={0} suffix="px" value={scene.paddingRight} onChange={(value) => props.onPaddingChange("right", value)} />
            <Slider label="Bottom" max={200} min={0} suffix="px" value={scene.paddingBottom} onChange={(value) => props.onPaddingChange("bottom", value)} />
            <Slider label="Left" max={200} min={0} suffix="px" value={scene.paddingLeft} onChange={(value) => props.onPaddingChange("left", value)} />
          </div>
          <Slider label="Corner radius" max={64} min={0} suffix="px" value={scene.cornerRadius} onChange={(value) => props.onPatchScene({ cornerRadius: value }, "cornerRadius")} />
        </CollapsibleSection>

        <div className="space-y-2 pt-1">
          <ControlLabel hint="From this PC" label="Your library" />
          <div className="grid grid-cols-2 gap-2">
            <Button aria-label="Add a background image from this computer" disabled={busy} onClick={props.onAddImage}>
              <ImageAdd aria-hidden="true" size={13} />
              Add image
            </Button>
            <Button aria-label="Add a background folder from this computer" disabled={busy} onClick={props.onAddFolder}>
              <FolderAdd aria-hidden="true" size={13} />
              Add folder
            </Button>
          </div>

          {libraryImages.length === 0 && folders.length === 0 ? (
            <Hint>
              Attach a wallpaper folder once and every image inside becomes a background.
            </Hint>
          ) : (
            /* A folder can hold hundreds of files; without a filter only the
               first screenful is ever reachable. */
            <TextField label="Filter by name" placeholder="dunes, gradient, dark…" value={search} onChange={props.onSearchChange} />
          )}

          {matchedLibrary.length > 0 ? (
            <CollapsibleSection count={matchedLibrary.length} defaultOpen icon={Image} title="Imported images">
              <ImageGrid activePath={activeImagePath} images={matchedLibrary} label="Imported images" onSelect={selectImage} />
            </CollapsibleSection>
          ) : null}

          {matchedFolders.map((folder) => (
            <CollapsibleSection
              action={
                <IconButton className="mr-1" label={`Remove the ${folder.name} folder`} onClick={() => props.onRemoveFolder(folder.path)}>
                  <Delete aria-hidden="true" size={12} />
                </IconButton>
              }
              count={folder.images.length}
              icon={FolderAdd}
              key={folder.path}
              title={folder.name}
            >
              {folder.images.length === 0 ? (
                <p className="text-label leading-5 text-content/45">No supported images in this folder.</p>
              ) : (
                <ImageGrid activePath={activeImagePath} images={folder.images} label={`Images in ${folder.name}`} onSelect={selectImage} />
              )}
            </CollapsibleSection>
          ))}
        </div>
      </div>
    </div>
  );
}

function FrameControls(props: BackgroundPanelProps): React.JSX.Element {
  const { frame, scene, image, mediaSize } = props;
  const onDevice = hasOwnFrame(frame);
  return (
    <div className="space-y-3">
      <PanelHeading resetLabel="Reset the frame panel" title="Choose a vessel" onReset={props.onResetFrame} />
      <Toggle checked={frame.frameEnabled} label="Show frame" onChange={(value) => props.onPatchFrame({ frameEnabled: value })} />
      <div className={frame.frameEnabled ? "grid grid-cols-2 gap-2" : "pointer-events-none grid grid-cols-2 gap-2 opacity-40"}>
        {frameOptions.filter((option) => option.replaced !== true || option.id === frame.frameId).map((option) => {
          const Icon = option.icon;
          return (
            <Chip active={!onDevice && frame.frameId === option.id} key={option.id} label={`Use ${option.label} frame`} onClick={() => props.onPatchFrame({ frameId: option.id, device: null, mockup: null })}>
              <Icon aria-hidden="true" size={15} />
              {option.label}
            </Chip>
          );
        })}
      </div>

      <CollapsibleSection defaultOpen icon={Smartphone} title="Device">
        <DeviceControls frame={frame} mediaSize={mediaSize} onPatchFrame={props.onPatchFrame} />
      </CollapsibleSection>

      {/* A device or mockup has its own border and corners. */}
      {onDevice ? null : <CollapsibleSection defaultOpen icon={Frame} resetLabel="Reset the border" title="Border" onReset={() => props.onPatchFrame({ borderWidth: 0, borderColor: "#ffffff" })}>
        <Slider label="Border width" max={24} min={0} suffix="px" value={frame.borderWidth} onChange={(value) => props.onPatchFrame({ borderWidth: value }, "borderWidth")} />
        <ColorField label="Border colour" value={frame.borderColor} onChange={(value) => props.onPatchFrame({ borderColor: value }, "borderColor")} />
        <Slider label="Corner radius" max={64} min={0} suffix="px" value={scene.cornerRadius} onChange={(value) => props.onPatchScene({ cornerRadius: value }, "cornerRadius")} />
      </CollapsibleSection>}

      <CollapsibleSection defaultOpen icon={Layers} resetLabel="Reset the shadow" title="Shadow" onReset={() => props.onPatchFrame({ shadow: 48, shadowColor: "#000000", shadowSpread: 40 })}>
        <Slider label="Shadow strength" max={100} min={0} suffix="%" value={frame.shadow} onChange={(value) => props.onPatchFrame({ shadow: value }, "shadow")} />
        <Slider label="Shadow spread" max={100} min={0} suffix="%" value={frame.shadowSpread} onChange={(value) => props.onPatchFrame({ shadowSpread: value }, "shadowSpread")} />
        <ColorField label="Shadow colour" value={frame.shadowColor} onChange={(value) => props.onPatchFrame({ shadowColor: value }, "shadowColor")} />
      </CollapsibleSection>

      <CollapsibleSection icon={Sparkles} resetLabel="Reset the tilt" title="Presentation" onReset={() => props.onPatchImage({ tiltX: 0, tiltY: 0 })}>
        <ControlLabel hint="How the mockup faces the viewer" label="3D tilt" />
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">
          <Slider label="Tilt X" max={30} min={-30} suffix="°" value={image.tiltX} onChange={(value) => props.onPatchImage({ tiltX: value }, "tiltX")} />
          <Slider label="Tilt Y" max={30} min={-30} suffix="°" value={image.tiltY} onChange={(value) => props.onPatchImage({ tiltY: value }, "tiltY")} />
        </div>
      </CollapsibleSection>
    </div>
  );
}

function TextControls(props: BackgroundPanelProps): React.JSX.Element {
  const { text } = props;
  return (
    <div className="space-y-3">
      <PanelHeading resetLabel="Reset the text panel" title="Add the last signal" onReset={props.onResetText} />
      <Toggle checked={text.showTitle} label="Add title" onChange={(value) => props.onPatchText({ showTitle: value })} />
      {text.showTitle ? <TextField label="Title" value={text.title} onChange={(value) => props.onPatchText({ title: value }, "title")} /> : null}
      <Toggle checked={text.showNote} label="Add note" onChange={(value) => props.onPatchText({ showNote: value })} />
      {text.showNote ? <TextField label="Note" value={text.note} onChange={(value) => props.onPatchText({ note: value }, "note")} /> : null}
    </div>
  );
}
