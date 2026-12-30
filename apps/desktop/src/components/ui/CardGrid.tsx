/** The column rule every library page shares. */
export const cardGridClass = "grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3";

/** The clickable part of a library card: lifts its edge on hover. */
export const cardClass = "surface-panel transition-control overflow-hidden rounded-panel hover:border-content/15";

/** Card-shaped placeholders in the same grid as the real cards, so nothing shifts when they load. */
export function CardGridSkeleton({ label }: { label: string }): React.JSX.Element {
  return (
    <div aria-label={label} className={`mt-5 ${cardGridClass}`} role="status">
      {Array.from({ length: 8 }, (_, index) => (
        <div className="aspect-[4/3] animate-pulse rounded-panel border border-content/8 bg-content/6 motion-reduce:animate-none" key={index} />
      ))}
    </div>
  );
}
