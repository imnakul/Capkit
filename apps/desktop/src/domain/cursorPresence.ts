import type { CursorEvent, CursorPoint } from "./cursorTrack";

export type IdleSpan = { readonly start: number; readonly end: number };

const wait = 1.6;
const fadeOut = 0.35;
const fadeIn = 0.22;
const stillPx = 4;

/** Stretches where the pointer rests long enough to be hidden. Clicks count as movement. */
export function idleSpans(points: readonly CursorPoint[], events: readonly CursorEvent[]): readonly IdleSpan[] {
  const moments = [
    ...points.map((point) => ({ time: point.t, x: point.x, y: point.y, click: false })),
    ...events.map((event) => ({ time: event.time, x: event.x, y: event.y, click: true })),
  ].sort((a, b) => a.time - b.time);
  const spans: IdleSpan[] = [];
  let anchor = moments[0];
  if (anchor === undefined) return spans;
  let end = anchor.time;
  const close = (until: number): void => {
    if (anchor !== undefined && until - anchor.time >= wait + fadeOut + fadeIn) spans.push({ start: anchor.time, end: until });
  };
  for (const moment of moments.slice(1)) {
    if (moment.click || Math.hypot(moment.x - anchor.x, moment.y - anchor.y) > stillPx) {
      close(moment.time);
      anchor = moment;
    }
    end = moment.time;
  }
  close(end);
  return spans;
}

/** Pointer opacity at `time`: gone while it rests, back just before it moves. */
export function presenceAt(spans: readonly IdleSpan[], time: number): number {
  const span = spans.find((item) => time >= item.start && time <= item.end);
  if (span === undefined) return 1;
  const leaving = Math.min(1, Math.max(0, (time - span.start - wait) / fadeOut));
  const returning = Math.min(1, Math.max(0, (time - (span.end - fadeIn)) / fadeIn));
  return Math.max(1 - leaving, returning);
}
