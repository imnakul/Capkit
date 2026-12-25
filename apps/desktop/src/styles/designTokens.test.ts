import { describe, expect, it } from "vitest";
import tokens from "./tokens.css?raw";

/** Every dashboard and shared-control source. Anything here has to take its look from `tokens.css`. */
const sources = import.meta.glob<string>(["../components/dashboard/**/*.tsx", "../components/ui/**/*.tsx", "!**/*.test.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Exported artwork keeps its own look, so the picture never changes with the app's theme. */
function appSource(path: string, source: string): string {
  if (/\/(stage|CapKitLogo)\.tsx$/.test(path)) return "";
  const start = source.indexOf("const artwork = ");
  if (start === -1) return source;
  const end = source.indexOf("\n  );", start);
  return source.slice(0, start) + source.slice(end);
}

function offenders(pattern: RegExp, skip?: RegExp): string[] {
  return Object.entries(sources).flatMap(([path, source]) =>
    skip?.test(path) === true ? [] : [...appSource(path, source).matchAll(pattern)].map((match) => `${path}: ${match[0]}`),
  );
}

describe("design tokens", () => {
  it("scans the dashboard", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(30);
  });

  it("sizes text only through the type scale", () => {
    expect(offenders(/\btext-(?:\[\d[^\]]*\]|xs|sm|base|lg|xl|\dxl)(?![\w-])/g)).toEqual([]);
  });

  it("times motion only through the duration tokens", () => {
    expect(offenders(/\bduration-(?:\d+|\[[^\]]+\])/g)).toEqual([]);
  });

  it("rounds corners only through the radius tokens", () => {
    expect(offenders(/\brounded(?:-(?:sm|md|lg|xl|\dxl|\[[^\]]+\]))(?![\w-])/g)).toEqual([]);
  });

  it("never animates every property", () => {
    expect(offenders(/\btransition-all\b/g)).toEqual([]);
  });

  it("moves with transition-control or transition-movement where scale, translate or rotate change", () => {
    // Tailwind 4 writes these utilities to their own CSS properties, which a hand-written `transform` list misses.
    const stuck = Object.entries(sources).flatMap(([path, source]) =>
      [...appSource(path, source).matchAll(/["`][^"`\n]*transition-\[[^\]]*transform[^\]]*\][^"`\n]*["`]/g)]
        .filter((match) => /\b(?:scale|translate|rotate)-/.test(match[0]))
        .map((match) => `${path}: ${match[0]}`),
    );
    expect(stuck).toEqual([]);
  });

  it("uses the shared select and range controls", () => {
    expect(offenders(/<select\b|type="range"/g, /\/ui\/(?:Select|Slider)\.tsx$/)).toEqual([]);
  });

  it("falls back when transparency, contrast or motion settings ask for it", () => {
    expect(tokens).toContain("prefers-reduced-transparency");
    expect(tokens).toMatch(/prefers-contrast|forced-colors/);
    expect(tokens).toContain("prefers-reduced-motion");
  });
});
