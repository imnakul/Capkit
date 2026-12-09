import { ImageResponse } from "next/og";
import { BRAND, MARK } from "@/lib/site";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** iOS home-screen icon: the app mark full-bleed (iOS applies its own rounding). */
export default function AppleIcon(): ImageResponse {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: BRAND.markBackground }}>
        <svg width={180} height={180} viewBox={MARK.viewBox}>
          <path d={MARK.corners} fill="none" stroke={BRAND.accent} strokeWidth="34" strokeLinecap="round" />
          <rect x="178" y="178" width="156" height="156" rx="24" fill={BRAND.accent} />
          <path
            d={MARK.arrow}
            fill="none"
            stroke={BRAND.onAccent}
            strokeWidth="20"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    ),
    size,
  );
}
