"use client";

import { useEffect } from "react";
import { markSvg } from "@/lib/site";

const ACCENT_TOKEN = "--token-e8nrHowCo";
const ON_ACCENT_TOKEN = "--token-ATIq2UhXP";

/**
 * Recolours the browser-tab favicon whenever the Personalise picker changes the accent
 * (it fires `capkit-accent` on window). The static `app/icon.svg` stays the first paint and
 * what crawlers see; this only swaps the `href` of the icon links Next.js rendered and puts
 * the original back on unmount. The accent is not persisted, so a reload shows the default.
 */
export function AccentFavicon(): null {
  useEffect(() => {
    const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]'));
    const originals = links.map((link) => ({ link, href: link.href, type: link.type }));
    let objectUrl: string | null = null;

    const apply = (): void => {
      const theme = document.querySelector(".v2-theme") ?? document.documentElement;
      const style = getComputedStyle(theme);
      const accent = style.getPropertyValue(ACCENT_TOKEN).trim();
      const onAccent = style.getPropertyValue(ON_ACCENT_TOKEN).trim();
      if (!accent || !onAccent) return;

      const next = URL.createObjectURL(new Blob([markSvg(accent, onAccent)], { type: "image/svg+xml" }));
      for (const { link } of originals) {
        link.type = "image/svg+xml";
        link.href = next;
      }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = next;
    };

    window.addEventListener("capkit-accent", apply);
    return () => {
      window.removeEventListener("capkit-accent", apply);
      for (const { link, href, type } of originals) {
        link.href = href;
        link.type = type;
      }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, []);

  return null;
}
