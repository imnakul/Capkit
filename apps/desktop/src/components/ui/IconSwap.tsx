const layerClass = "col-start-1 row-start-1 transition-movement duration-settle ease-settle";

type IconSwapProps = {
  active: boolean;
  idle: React.ReactNode;
  /** Shown while `active`, such as a tick after copying. */
  done: React.ReactNode;
};

/** Two icons in one spot. The incoming one grows in as the other shrinks away, with a touch of blur to join them. */
export function IconSwap({ active, idle, done }: IconSwapProps): React.JSX.Element {
  return (
    <span aria-hidden="true" className="grid shrink-0 place-items-center">
      <span className={`${layerClass} ${active ? "scale-50 opacity-0 blur-[2px]" : "scale-100 opacity-100 blur-0"}`}>{idle}</span>
      <span className={`${layerClass} ${active ? "scale-100 opacity-100 blur-0" : "scale-50 opacity-0 blur-[2px]"}`}>{done}</span>
    </span>
  );
}
