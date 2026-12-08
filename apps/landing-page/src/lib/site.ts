/** Site-wide identity used by metadata, structured data, the OG image and the favicon. */

/** Canonical origin, from the website link in the repository README. */
export const SITE_URL = "https://capkit.nakulsrivastava.com";
export const SITE_NAME = "CapKit";
export const SITE_TITLE = "CapKit: Capture. Record. Showcase.";
export const SITE_TAGLINE = "One tiny kit for Windows.";
export const SITE_DESCRIPTION =
  "CapKit is the Capture Kit for Windows 11. Snap anything with one shortcut, mark it up on screen, draw live during calls, record with auto zoom and polish it in Studio. No account, no uploads, no bloat.";
export const SITE_KEYWORDS = [
  "CapKit",
  "screenshot tool for Windows 11",
  "Snipping Tool alternative",
  "screen recorder",
  "screen annotation",
  "scrolling screenshot",
  "redact screenshots",
  "draw on screen",
  "auto zoom screen recording",
  "free screenshot app",
];
export const SOURCE_URL = "https://github.com/imnakul/snaphub";

/**
 * Brand colours outside the themed page. The accent pair matches the `.v2-theme`
 * defaults in globals.css; the Personalise picker overrides them at runtime.
 */
export const BRAND = {
  accent: "#e2774f",
  onAccent: "#1a0d07",
  markBackground: "#151714",
  pageBackground: "#18191d",
  text: "#f2f2f3",
  muted: "#8b909a",
} as const;

/** Geometry of the CapKit app mark (512 grid), shared by the logo, favicon and OG image. */
export const MARK = {
  viewBox: "0 0 512 512",
  corners:
    "M104 210V120c0-9 7-16 16-16h90M302 104h90c9 0 16 7 16 16v90M408 302v90c0 9-7 16-16 16h-90M210 408h-90c-9 0-16-7-16-16v-90",
  arrow: "M226 282l64-64M254 218h36v36",
} as const;

/**
 * The app mark as a standalone SVG document. Must stay in sync with
 * `src/app/icon.svg`, which is the same mark in the default accent.
 */
export function markSvg(accent: string, onAccent: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK.viewBox}"><rect width="512" height="512" rx="116" fill="${BRAND.markBackground}"/><path d="${MARK.corners}" fill="none" stroke="${accent}" stroke-width="34" stroke-linecap="round"/><rect x="178" y="178" width="156" height="156" rx="24" fill="${accent}"/><path d="${MARK.arrow}" fill="none" stroke="${onAccent}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
