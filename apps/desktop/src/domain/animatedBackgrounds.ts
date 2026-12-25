import { z } from "zod";

export const animatedBackgroundIds = ["mesh", "silk", "liquid", "aurora", "rays", "horizon"] as const;
export type AnimatedBackgroundId = (typeof animatedBackgroundIds)[number];

/** Base, two mid tones and a highlight, darkest role first. */
export const paletteSchema = z.tuple([z.string(), z.string(), z.string(), z.string()]);
export type Palette = z.infer<typeof paletteSchema>;

export const animatedBackgroundSchema = z.object({
  kind: z.literal("animated"),
  id: z.enum(animatedBackgroundIds),
  colors: paletteSchema,
  /** Percent of the natural pace; 0 holds a still picture. */
  speed: z.number().min(0).max(300),
  /** Percent of film grain. */
  grain: z.number().min(0).max(100),
  /** Off by default: movement behind the video makes a GIF several times larger. */
  moveInGif: z.boolean().default(false),
});

export type AnimatedBackground = z.infer<typeof animatedBackgroundSchema>;

type AnimatedStyle = { readonly id: AnimatedBackgroundId; readonly label: string; readonly palette: string };

export const backgroundPalettes: readonly { readonly id: string; readonly label: string; readonly colors: Palette }[] = [
  { id: "dusk", label: "Dusk", colors: ["#1b1836", "#5b4bd6", "#f08a6c", "#ffd9b8"] },
  { id: "pearl", label: "Pearl", colors: ["#d9d6d0", "#f4f1ec", "#c3c9d6", "#ffffff"] },
  { id: "graphite", label: "Graphite", colors: ["#0e0f12", "#2b2e36", "#565d6b", "#dfe5f0"] },
  { id: "lagoon", label: "Lagoon", colors: ["#04202b", "#0b7285", "#3fc1b0", "#d6fff3"] },
  { id: "ember", label: "Ember", colors: ["#180a08", "#8f2413", "#f2682a", "#ffd9a0"] },
  { id: "orchid", label: "Orchid", colors: ["#1d0f2b", "#7a2e8e", "#ea6fa5", "#ffd7e6"] },
  { id: "moss", label: "Moss", colors: ["#0d1711", "#28573a", "#9ac26a", "#f1f7cf"] },
  { id: "arctic", label: "Arctic", colors: ["#0a1430", "#2c58c9", "#76b7ff", "#eef7ff"] },
];

export const animatedStyles: readonly AnimatedStyle[] = [
  { id: "mesh", label: "Mesh", palette: "dusk" },
  { id: "silk", label: "Silk", palette: "graphite" },
  { id: "liquid", label: "Liquid", palette: "orchid" },
  { id: "aurora", label: "Aurora", palette: "lagoon" },
  { id: "rays", label: "Light rays", palette: "ember" },
  { id: "horizon", label: "Horizon", palette: "arctic" },
];

const fallbackPalette: Palette = ["#1b1836", "#5b4bd6", "#f08a6c", "#ffd9b8"];

/** A style with the palette it looks best in, moving at its natural pace. */
export function animatedBackground(id: AnimatedBackgroundId): AnimatedBackground {
  const style = animatedStyles.find((item) => item.id === id);
  const palette = backgroundPalettes.find((item) => item.id === style?.palette);
  return { kind: "animated", id, colors: palette?.colors ?? fallbackPalette, speed: 100, grain: 12, moveInGif: false };
}

/** The palette a selection uses, or null after a colour was changed by hand. */
export function paletteIdOf(colors: Palette): string | null {
  return backgroundPalettes.find((item) => item.colors.every((color, index) => color === colors[index]))?.id ?? null;
}

/** Still stand-in with the same colours, for places that cannot run the shader. */
export function animatedFallbackStops(colors: Palette): readonly { readonly offset: number; readonly color: string }[] {
  return [
    { offset: 0, color: colors[0] },
    { offset: 0.55, color: colors[1] },
    { offset: 1, color: colors[2] },
  ];
}

export function animatedFallbackCss(colors: Palette): string {
  return `linear-gradient(135deg,${animatedFallbackStops(colors).map((stop) => `${stop.color} ${String(Math.round(stop.offset * 100))}%`).join(",")})`;
}
