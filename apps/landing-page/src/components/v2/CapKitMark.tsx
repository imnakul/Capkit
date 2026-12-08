import { MARK } from "@/lib/site";

/**
 * The CapKit app mark drawn with the page accent tokens, so it follows the
 * Personalise colour picker. The tile stays the app's fixed dark.
 */
export function CapKitMark({ size = 24 }: { size?: number }): React.JSX.Element {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox={MARK.viewBox} className="shrink-0">
      <rect width="512" height="512" rx="116" fill="#151714" />
      <path
        d={MARK.corners}
        fill="none"
        strokeWidth="34"
        strokeLinecap="round"
        className="stroke-v2-accent transition-[stroke] duration-300 ease-out"
      />
      <rect x="178" y="178" width="156" height="156" rx="24" className="fill-v2-accent transition-[fill] duration-300 ease-out" />
      <path
        d={MARK.arrow}
        fill="none"
        strokeWidth="20"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-v2-on-accent transition-[stroke] duration-300 ease-out"
      />
    </svg>
  );
}
