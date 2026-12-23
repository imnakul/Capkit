/**
 * Frosted glass: the blurred screenshot shows through a half-dark tint, with a light sheen so it still
 * reads as glass over dark captures. The dimmed backdrop keeps labels readable over white ones. It turns
 * solid when Windows transparency effects are off or contrast is raised.
 *
 * A parent with its own backdrop filter hides the screenshot from this blur, so never nest it in one.
 */
const material = "border border-white/20 bg-linear-to-b from-white/12 to-white/5 backdrop-blur-xl backdrop-brightness-75 backdrop-saturate-180 [@media(prefers-reduced-transparency:reduce)]:bg-[#161815] [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none contrast-more:bg-[#161815] contrast-more:backdrop-blur-none";

export const glass = `${material} bg-[#161815]/50 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_12px_40px_rgba(0,0,0,0.35)]`;
/** A little darker than the menu: a tooltip's small text often sits over bright icons. */
export const tooltipGlass = `${material} bg-[#161815]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_4px_16px_rgba(0,0,0,0.3)]`;
