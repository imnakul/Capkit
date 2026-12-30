import { Cancel, Tick } from "./icons";

type PileCardControlsProps = {
  id: string;
  /** "image 2 of 5" */
  name: string;
  isTicked: boolean;
  /** Once one image is ticked, every tick circle stays visible. */
  showTick: boolean;
  disabled: boolean;
  /** The card's own scale; the buttons keep their size. */
  scale: number;
  onTick: (isTicked: boolean) => void;
  onRemove: () => void;
};

/** The tick circle and the remove button on one image. The parent is a `group`. */
export function PileCardControls({ id, name, isTicked, showTick, disabled, scale, onTick, onRemove }: PileCardControlsProps): React.JSX.Element {
  const shared = "focus-ring transition-control absolute top-1 grid size-6 place-items-center rounded-full text-white focus-visible:opacity-100 group-hover:opacity-100";
  const style = { scale: 1 / scale };
  return (
    <>
      <button
        aria-checked={isTicked}
        aria-label={`Select ${name}`}
        className={`${shared} left-1 origin-top-left border ${isTicked ? "border-transparent bg-accent text-accent-ink" : "border-white/80 bg-scrim"} ${showTick ? "" : "opacity-0"}`}
        disabled={disabled}
        role="checkbox"
        style={style}
        title={isTicked ? "Unselect" : "Select"}
        type="button"
        onClick={() => onTick(!isTicked)}
      >
        {isTicked ? <Tick aria-hidden="true" size={14} /> : null}
      </button>
      <button
        aria-label={`Remove ${name}`}
        className={`${shared} right-1 origin-top-right bg-scrim opacity-0`}
        data-remove={id}
        disabled={disabled}
        style={style}
        title="Remove"
        type="button"
        onClick={onRemove}
      >
        <Cancel aria-hidden="true" size={12} />
      </button>
    </>
  );
}
