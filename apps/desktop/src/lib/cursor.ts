import type { SnaphubSettings } from "../domain/settings";

export function captureCursor(cursor: SnaphubSettings["cursor"], accentColor: string): string {
  if (!cursor.enabled) return "crosshair";
  const sizeByName: Record<SnaphubSettings["cursor"]["size"], number> = {
    small: 24,
    medium: 32,
    large: 40,
  };
  const size = sizeByName[cursor.size];
  const center = size / 2;
  const outerStroke = Math.max(4, Math.round(size / 7));
  const innerStroke = Math.max(2, Math.round(size / 16));
  const armStart = Math.round(size * 0.08);
  const armEnd = Math.round(size * 0.35);
  const farStart = size - armEnd;
  const farEnd = size - armStart;
  const cross = `<path d="M${String(center)} ${String(armStart)}v${String(armEnd - armStart)}M${String(center)} ${String(farStart)}v${String(farEnd - farStart)}M${String(armStart)} ${String(center)}h${String(armEnd - armStart)}M${String(farStart)} ${String(center)}h${String(farEnd - farStart)}"/>`;
  const shape = cursor.style === "target"
    ? `${cross}<circle cx="${String(center)}" cy="${String(center)}" r="${String(Math.round(size * 0.22))}"/>`
    : cursor.style === "precision"
      ? `<path d="M${String(center)} ${String(armStart)}L${String(farEnd)} ${String(center)} ${String(center)} ${String(farEnd)} ${String(armStart)} ${String(center)}Z"/><circle cx="${String(center)}" cy="${String(center)}" r="${String(Math.max(2, Math.round(size * 0.07)))}" fill="${accentColor}"/>`
      : cross;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}" viewBox="0 0 ${String(size)} ${String(size)}"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#090b09" stroke-width="${String(outerStroke)}">${shape}</g><g stroke="${accentColor}" stroke-width="${String(innerStroke)}">${shape}</g></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${String(center)} ${String(center)}, crosshair`;
}

/** A small crosshair that marks the exact spot, with the selected tool's icon below and to its right. */
export function toolCursor(cursor: SnaphubSettings["cursor"], accentColor: string, icon: string): string {
  if (!cursor.enabled) return "crosshair";
  const sizeByName: Record<SnaphubSettings["cursor"]["size"], number> = { small: 28, medium: 32, large: 44 };
  const size = sizeByName[cursor.size];
  const hotspot = Math.round((size * 9) / 32);
  const cross = '<path d="M9 2v4.5M9 11.5v4.5M2 9h4.5M11.5 9h4.5"/>';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}" viewBox="0 0 32 32"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#090b09" stroke-width="4">${cross}</g><g stroke="${accentColor}" stroke-width="1.8">${cross}</g><rect x="13.5" y="13.5" width="18" height="18" rx="5" fill="#090b09"/><g stroke="${accentColor}" stroke-width="2.2" transform="translate(15.5 15.5) scale(.5833)">${icon}</g></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${String(hotspot)} ${String(hotspot)}, crosshair`;
}

export function onScreenCursor(
  cursor: SnaphubSettings["onScreen"]["cursor"],
  accentColor: string,
): string {
  const sizeByName: Record<SnaphubSettings["onScreen"]["cursor"]["size"], number> = {
    small: 24,
    medium: 32,
    large: 42,
  };
  const size = sizeByName[cursor.size];
  const center = size / 2;
  const outerStroke = Math.max(3, Math.round(size / 9));
  const innerStroke = Math.max(1.5, size / 18);
  const styleShape =
    cursor.style === "laser"
      ? `<circle cx="${String(center)}" cy="${String(center)}" r="${String(size * 0.15)}" fill="${accentColor}"/><circle cx="${String(center)}" cy="${String(center)}" r="${String(size * 0.31)}" opacity=".28"/>`
      : cursor.style === "precision"
        ? `<path d="M${String(center)} 2v${String(size - 4)}M2 ${String(center)}h${String(size - 4)}"/><circle cx="${String(center)}" cy="${String(center)}" r="${String(size * 0.17)}"/>`
        : cursor.style === "crosshair"
          ? `<path d="M${String(center)} 3v${String(size * 0.29)}M${String(center)} ${String(size * 0.71)}v${String(size * 0.29 - 3)}M3 ${String(center)}h${String(size * 0.29 - 3)}M${String(size * 0.71)} ${String(center)}h${String(size * 0.29 - 3)}"/><circle cx="${String(center)}" cy="${String(center)}" r="${String(size * 0.08)}" fill="${accentColor}" stroke="none"/>`
          : `<circle cx="${String(center)}" cy="${String(center)}" r="${String(size * 0.26)}"/><circle cx="${String(center)}" cy="${String(center)}" r="${String(size * 0.07)}" fill="${accentColor}" stroke="none"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}" viewBox="0 0 ${String(size)} ${String(size)}"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#080908" stroke-width="${String(outerStroke)}">${styleShape}</g><g stroke="${accentColor}" stroke-width="${String(innerStroke)}">${styleShape}</g></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${String(center)} ${String(center)}, crosshair`;
}
