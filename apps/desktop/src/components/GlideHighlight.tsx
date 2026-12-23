import { useState } from "react";

type Spot = { x: number; y: number; width: number; height: number };
type GlideState = { spot: Spot; isVisible: boolean; isGliding: boolean };

export type Glide = {
  state: GlideState;
  /** Moves the highlight to a button. It slides if it was already showing, and appears in place if not. */
  show: (button: HTMLElement, withMotion?: boolean) => void;
  hide: () => void;
};

export function useGlide(): Glide {
  const [state, setState] = useState<GlideState>({
    spot: { x: 0, y: 0, width: 0, height: 0 },
    isVisible: false,
    isGliding: false,
  });
  return {
    state,
    show: (button, withMotion = true): void => {
      const spot = { x: button.offsetLeft, y: button.offsetTop, width: button.offsetWidth, height: button.offsetHeight };
      setState((current) => ({ spot, isVisible: true, isGliding: withMotion && current.isVisible }));
    },
    hide: (): void => setState((current) => (current.isVisible ? { ...current, isVisible: false } : current)),
  };
}

/** One hover highlight for a whole menu. Goes first inside it; the buttons need `relative` to sit above. */
export function GlideHighlight({ glide, className }: { glide: Glide; className: string }): React.JSX.Element {
  const { spot, isVisible, isGliding } = glide.state;
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute left-0 top-0 bg-white/14 ease-track motion-reduce:transition-none ${isGliding ? "transition-[transform,opacity] duration-180" : "transition-opacity duration-100"} ${isVisible ? "opacity-100" : "opacity-0"} ${className}`}
      data-testid="glide-highlight"
      style={{ width: spot.width, height: spot.height, transform: `translate(${String(spot.x)}px, ${String(spot.y)}px)` }}
    />
  );
}
