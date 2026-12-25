import { playSoftClick } from "../../lib/clickSound";
import { IconSwap } from "./IconSwap";

type IconSwapButtonProps = {
  label: string;
  /** Screen-reader text for each state, announced politely when it changes. */
  statusText: { off: string; on: string };
  active: boolean;
  /** Pixels from the card's right edge; lets several actions sit side by side. */
  offsetRightClass: string;
  /** Keep the button visible when `active`, instead of only on card hover/focus. */
  persistWhenActive?: boolean;
  idleIcon: React.ReactNode;
  activeIcon: React.ReactNode;
  onPress: () => void;
};

/**
 * Frosted, hover-revealed card action whose icon glides into another icon when `active`
 * turns true. Pressing it dips and ticks at once, before any async work. It is
 * icon-only, so the button never resizes; the name lives in `aria-label` and a live region.
 */
export function IconSwapButton({
  label,
  statusText,
  active,
  offsetRightClass,
  persistWhenActive = false,
  idleIcon,
  activeIcon,
  onPress,
}: IconSwapButtonProps): React.JSX.Element {
  const visibility = persistWhenActive && active ? "opacity-100" : "opacity-0";
  return (
    <button
      aria-label={label}
      className={`absolute top-2 ${offsetRightClass} ${visibility} grid size-7 cursor-pointer place-items-center surface-floating focus-ring transition-control rounded-control text-content focus-visible:opacity-100 active:scale-[0.94] motion-reduce:active:scale-100 group-focus-within:opacity-100 group-hover:opacity-100`}
      type="button"
      onClick={() => {
        playSoftClick();
        onPress();
      }}
    >
      <IconSwap active={active} done={activeIcon} idle={idleIcon} />
      <span aria-live="polite" className="sr-only">
        {active ? statusText.on : statusText.off}
      </span>
    </button>
  );
}
