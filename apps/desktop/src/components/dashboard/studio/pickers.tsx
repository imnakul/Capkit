import { backgroundPresets, looks, type BackgroundPresetId, type Look, type MediaItem } from "../../../domain/showcase";
import { Tile } from "../../ui/Tile";

const tileShape = "aspect-[1.3]";

/** A look is a whole composition, so its tile shows a framed shot on the backdrop, not just the fill. */
export function LookGrid({ onApply }: { onApply: (look: Look) => void }): React.JSX.Element {
  return (
    <div className="grid grid-cols-3 gap-2">
      {looks.map((look) => (
        <Tile
          active={false}
          caption={look.label}
          className={tileShape}
          key={look.id}
          label={`Apply the ${look.label} look — ${look.hint}`}
          preview={
            <span className="grid size-full place-items-center" style={{ background: look.swatch }}>
              <span className="block h-1/2 w-3/5 rounded-inner bg-content/10 shadow-[0_2px_6px_rgb(0_0_0/45%)]" />
            </span>
          }
          title={look.hint}
          onClick={() => onApply(look)}
        />
      ))}
    </div>
  );
}

export function PresetGrid({ active, onSelect }: { active: BackgroundPresetId | null; onSelect: (id: BackgroundPresetId) => void }): React.JSX.Element {
  return (
    <div className="grid grid-cols-3 gap-2">
      {backgroundPresets.map((preset) => (
        <Tile
          active={active === preset.id}
          caption={preset.label}
          className={tileShape}
          key={preset.id}
          label={`Use ${preset.label} background`}
          preview={<span className="block size-full" style={{ background: preset.swatch }} />}
          onClick={() => onSelect(preset.id)}
        />
      ))}
    </div>
  );
}

type ImageGridProps = { label: string; images: readonly MediaItem[]; activePath: string | null; onSelect: (item: MediaItem) => void };

/** The user's own background images. Files load as they scroll into view. */
export function ImageGrid({ label, images, activePath, onSelect }: ImageGridProps): React.JSX.Element {
  return (
    <div aria-label={label} className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto p-0.5" role="group">
      {images.map((item) => (
        <Tile
          active={activePath === item.path}
          className={tileShape}
          key={item.path}
          label={`Use ${item.fileName} as the background`}
          preview={<img alt="" className="size-full object-cover" decoding="async" loading="lazy" src={item.url} />}
          title={item.fileName}
          onClick={() => onSelect(item)}
        />
      ))}
    </div>
  );
}
