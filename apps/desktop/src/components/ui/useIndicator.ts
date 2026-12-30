import { useCallback, useLayoutEffect, useRef, useState } from "react";

export type IndicatorBox = { left: number; top: number; width: number; height: number };

type Indicator<Id extends string> = {
  /** Put on the positioned element that holds both the items and the indicator. */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** Ref callback for one item. */
  register: (id: Id) => (node: HTMLElement | null) => void;
  items: React.RefObject<Map<Id, HTMLElement>>;
  /** Where the item sits, or null until it has been measured, so the first paint never glides in. */
  box: IndicatorBox | null;
};

/**
 * Measures the item a gliding highlight should sit on. The highlight is one element moved with a CSS
 * transition, so choosing another item halfway through a glide redirects it instead of restarting it.
 */
export function useIndicator<Id extends string>(id: Id | null): Indicator<Id> {
  const containerRef = useRef<HTMLDivElement>(null);
  const items = useRef(new Map<Id, HTMLElement>());
  const [box, setBox] = useState<IndicatorBox | null>(null);

  const measure = useCallback((): void => {
    const item = id === null ? undefined : items.current.get(id);
    // Without a target the last box stays, so a hover highlight fades where it was.
    if (item === undefined) return;
    const next = { left: item.offsetLeft, top: item.offsetTop, width: item.offsetWidth, height: item.offsetHeight };
    setBox((current) =>
      current !== null && current.left === next.left && current.top === next.top && current.width === next.width && current.height === next.height
        ? current
        : next,
    );
  }, [id]);

  // Every render, because a sibling appearing or a label changing moves the items; an unchanged box is a no-op.
  useLayoutEffect(measure);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return (): void => observer.disconnect();
  }, [measure]);

  const register = useCallback(
    (itemId: Id) =>
      (node: HTMLElement | null): void => {
        if (node === null) items.current.delete(itemId);
        else items.current.set(itemId, node);
      },
    [],
  );

  return { containerRef, register, items, box };
}
