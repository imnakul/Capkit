import { ImageResponse } from "next/og";
import { BRAND, MARK, SITE_NAME, SITE_TAGLINE, SITE_URL } from "@/lib/site";

export const alt = "CapKit: Capture. Record. Showcase. One tiny kit for Windows.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const POINTS = ["Windows 11", "Free download", "No account", "No uploads"];

/** Social share card, rendered once at build time. Uses the default OG font. */
export default function OpengraphImage(): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: BRAND.pageBackground,
          backgroundImage: `radial-gradient(circle at 85% 0%, ${BRAND.accent}40 0%, transparent 55%)`,
          color: BRAND.text,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            <svg width={64} height={64} viewBox={MARK.viewBox}>
              <rect width="512" height="512" rx="116" fill={BRAND.markBackground} />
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
            <div style={{ fontSize: 40, fontWeight: 600, letterSpacing: -1 }}>{SITE_NAME}</div>
          </div>
          <div style={{ fontSize: 26, color: BRAND.accent }}>{new URL(SITE_URL).host}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 84, fontWeight: 600, letterSpacing: -3, lineHeight: 1.05 }}>
            Capture. Record. Showcase.
          </div>
          <div style={{ fontSize: 84, fontWeight: 600, letterSpacing: -3, lineHeight: 1.05, color: "#71767f" }}>
            {SITE_TAGLINE}
          </div>
        </div>

        <div style={{ display: "flex", gap: 12 }}>
          {POINTS.map((point) => (
            <div
              key={point}
              style={{
                display: "flex",
                padding: "10px 20px",
                borderRadius: 999,
                border: "1px solid rgba(255,255,255,0.12)",
                background: "rgba(255,255,255,0.04)",
                fontSize: 24,
                color: BRAND.muted,
              }}
            >
              {point}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
