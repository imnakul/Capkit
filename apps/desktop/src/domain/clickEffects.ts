import { z } from "zod";
import type { CursorEvent } from "./cursorTrack";

export const clickEffectIds = ["ring", "double", "ripple", "shockwave", "spotlight"] as const;
export type ClickEffectId = (typeof clickEffectIds)[number];

export const clickSettingsSchema = z.object({
  effect: z.enum(clickEffectIds),
  /** Percent of the natural reach. */
  size: z.number(),
  /** Percent of the natural strength. */
  strength: z.number(),
  /** Seconds from the press until the effect has faded. */
  duration: z.number(),
  color: z.string(),
  /**
   * Shows rings even when Studio draws no pointer, such as when the pointer is
   * part of the recording. Off for scenes saved before effects could be chosen.
   */
  withoutCursor: z.boolean(),
});

export type ClickSettings = z.infer<typeof clickSettingsSchema>;

/** What every scene drew before effects could be chosen; old projects keep it. */
export const originalClickSettings: ClickSettings = {
  effect: "ring", size: 100, strength: 100, duration: 0.45, color: "#ffffff", withoutCursor: false,
};

export const clickEffects: readonly {
  readonly id: ClickEffectId;
  readonly label: string;
  readonly duration: number;
  /** Bends the picture, which needs the graphics card. */
  readonly bends: boolean;
}[] = [
  { id: "ripple", label: "Water", duration: 1.1, bends: true },
  { id: "shockwave", label: "Shockwave", duration: 0.7, bends: true },
  { id: "spotlight", label: "Spotlight", duration: 0.9, bends: false },
  { id: "double", label: "Double ring", duration: 0.65, bends: false },
  { id: "ring", label: "Ring", duration: 0.45, bends: false },
];

/** Settings after choosing another effect: its own pace, the user's colour and size. */
export function withClickEffect(settings: ClickSettings, id: ClickEffectId): ClickSettings {
  const effect = clickEffects.find((item) => item.id === id);
  return { ...settings, effect: id, duration: effect?.duration ?? settings.duration, withoutCursor: true };
}

export function bendsPicture(id: ClickEffectId): boolean {
  return clickEffects.some((item) => item.id === id && item.bends);
}

export type ActiveClick = {
  /** Source pixels. */
  readonly x: number;
  readonly y: number;
  /** 0 at the press, 1 when the effect ends. */
  readonly progress: number;
};

/** Clicks still showing at `time`, oldest first, at most `limit` of the newest. */
export function activeClicks(
  events: readonly CursorEvent[],
  time: number,
  duration: number,
  limit = 4,
): readonly ActiveClick[] {
  if (duration <= 0) return [];
  return events
    .filter((event) => event.kind === "down" && time >= event.time && time - event.time < duration)
    .slice(-limit)
    .map((event) => ({ x: event.x, y: event.y, progress: (time - event.time) / duration }));
}

const pressIn = 0.07;
const pressOut = 0.18;

/** 0 to 1: how far the button is pushed in at `time`, for the pointer's press. */
export function pressAt(events: readonly CursorEvent[], time: number): number {
  let press = 0;
  for (const [index, event] of events.entries()) {
    if (event.time > time) break;
    if (event.kind !== "down") continue;
    const up = events.slice(index + 1).find((next) => next.kind === "up" && next.button === event.button);
    // A tap can be shorter than the press itself; let it reach the bottom first.
    const released = Math.max(event.time + pressIn, up?.time ?? event.time + pressIn);
    if (time - released >= pressOut) continue;
    const down = Math.min(1, (time - event.time) / pressIn);
    const back = time <= released ? 1 : 1 - (time - released) / pressOut;
    press = Math.max(press, down * back * back);
  }
  return press;
}
