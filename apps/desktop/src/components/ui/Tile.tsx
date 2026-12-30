type TileProps = {
  label: string;
  /** Chosen or not, for tiles that stay chosen. Left out when a click only starts something. */
  active?: boolean;
  disabled?: boolean;
  title?: string;
  /** Aspect ratio and any extra layout for the tile. */
  className?: string;
  /** Fills the tile: an image or a CSS background. It grows a little on hover inside the fixed frame. */
  preview: React.ReactNode;
  /** Shown under the picture. */
  caption?: React.ReactNode;
  onClick: () => void;
};

/** A picture you choose: background looks, saved presets, images. */
export function Tile({ label, active, disabled = false, title, className = "aspect-[4/3]", preview, caption, onClick }: TileProps): React.JSX.Element {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      className="focus-ring group/tile block w-full min-w-0 rounded-control text-left disabled:pointer-events-none disabled:opacity-40"
      disabled={disabled}
      title={title}
      type="button"
      onClick={onClick}
    >
      <span
        className={`transition-control relative block w-full overflow-hidden rounded-control border border-content/10 group-hover/tile:border-content/45 group-active/tile:scale-[0.97] group-aria-pressed/tile:border-accent group-aria-pressed/tile:ring-1 group-aria-pressed/tile:ring-content/60 motion-reduce:group-active/tile:scale-100 ${className}`}
      >
        <span className="transition-movement absolute inset-0 group-hover/tile:scale-[1.04] motion-reduce:group-hover/tile:scale-100">{preview}</span>
      </span>
      {caption === undefined ? null : (
        <span className="transition-control mt-1 block truncate text-caption text-content/60 group-hover/tile:text-content group-aria-pressed/tile:text-content">{caption}</span>
      )}
    </button>
  );
}
