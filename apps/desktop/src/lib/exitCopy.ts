import { prefersReducedMotion } from "./motion";

/** Shorter than the way in: the choice is made, so the menu should get out of the way. */
const EXIT_MS = 120;

/**
 * Lets an element that React is about to remove fade away. A copy that can't be clicked or focused
 * plays the exit, so the real one is gone at once and nothing waits for the motion.
 *
 * `surfaceSelector` picks what fades: fading a parent of a blurred surface would switch off its blur.
 * Elements marked `data-instant` disappear without motion.
 */
export function leaveFadingCopy(node: HTMLElement, surfaceSelector: string): void {
  const parent = node.parentElement;
  if (parent === null || node.dataset.instant !== undefined || !("animate" in node) || prefersReducedMotion()) return;
  const copy = node.cloneNode(true);
  if (!(copy instanceof HTMLElement)) return;

  const originals = surfacesOf(node, surfaceSelector);
  const copies = surfacesOf(copy, surfaceSelector);
  if (originals.every((surface) => surface.style.visibility === "hidden")) return;

  copy.querySelectorAll("[data-instant], [inert]").forEach((element) => element.remove());
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.style.pointerEvents = "none";
  parent.append(copy);
  copies.forEach((surface, index) => {
    const original = originals[index];
    if (original === undefined || !surface.isConnected) return;
    surface.scrollTop = original.scrollTop;
    surface.style.animation = "none";
    // Starts from what is on screen, so closing halfway through the way in doesn't jump.
    const { opacity, transform } = getComputedStyle(original);
    surface.animate(
      [{ opacity, transform }, { opacity: 0, transform: "scale(0.97)" }],
      { duration: EXIT_MS, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "forwards" },
    );
  });
  window.setTimeout(() => copy.remove(), EXIT_MS);
}

function surfacesOf(node: HTMLElement, selector: string): HTMLElement[] {
  return [...(node.matches(selector) ? [node] : []), ...node.querySelectorAll<HTMLElement>(selector)];
}
