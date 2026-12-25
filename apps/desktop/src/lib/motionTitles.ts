import { titleHeight, titleMargin } from "../domain/motionCamera";
import type { Shot, ShotTitle } from "../domain/motionProject";
import type { Size } from "../domain/showcase";

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const titleFont = '"Geist Variable", "Segoe UI Variable", system-ui, sans-serif';
const fonts = (letters: number): { readonly text: string; readonly note: string } => ({
  text: `600 ${String(letters)}px ${titleFont}`,
  note: `400 ${String(letters * 0.44)}px ${titleFont}`,
});

/** Without this the first frames would use another font. */
export async function loadTitleFont(): Promise<void> {
  const { text, note } = fonts(40);
  await Promise.all([document.fonts.load(text), document.fonts.load(note)]).catch(() => undefined);
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function letters(text: string): readonly string[] {
  return Array.from(segmenter.segment(text), (entry) => entry.segment);
}

const mostLines = 4;

/** Breaks a title into lines of words that fit. A word wider than a line is broken itself. */
export function wrapTitle(text: string, width: number, measure: (text: string) => number): readonly (readonly string[])[] {
  const lines: string[][] = [];
  for (const part of text.split("\n")) {
    let line: string[] = [];
    const pieces = part.split(/\s+/).filter((word) => word !== "").flatMap((word) => {
      if (measure(word) <= width) return [word];
      const broken: string[] = [""];
      for (const letter of letters(word)) {
        const last = broken.length - 1;
        const longer = (broken[last] ?? "") + letter;
        if (broken[last] !== "" && measure(longer) > width) broken.push(letter);
        else broken[last] = longer;
      }
      return broken;
    });
    for (const word of pieces) {
      if (line.length > 0 && measure([...line, word].join(" ")) > width) {
        lines.push(line);
        line = [];
      }
      line.push(word);
    }
    if (line.length > 0) lines.push(line);
  }
  return lines.slice(0, mostLines);
}

/** Seconds a title takes to leave before its shot ends. */
const leaving = 0.3;

function settle(amount: number): number {
  const p = Math.min(1, Math.max(0, amount));
  return 1 - Math.pow(1 - p, 4);
}

/** How far each part of a title has arrived, from 0 to 1. `order` counts lines, words or letters. */
export function titleArrival(motion: ShotTitle["motion"], order: number, count: number, local: number): number {
  switch (motion) {
    case "rise": return settle((local - 0.1 - order * 0.09) / 0.75);
    case "words": return settle((local - 0.1 - order * 0.08) / 0.6);
    case "fade": return settle((local - 0.1) / 0.8);
    case "type": return local >= 0.15 + (order / Math.max(1, count)) * Math.min(1.4, count * 0.05) ? 1 : 0;
  }
}

/** 1 while the title stays, falling to 0 as its shot ends. */
export function titlePresence(shot: Pick<Shot, "seconds">, local: number): number {
  return Math.min(1, Math.max(0, (shot.seconds - local) / leaving));
}

function isLight(color: string): boolean {
  const value = Number.parseInt(color.slice(1), 16);
  return (((value >> 16) & 255) * 0.299 + ((value >> 8) & 255) * 0.587 + (value & 255) * 0.114) > 140;
}

/** Paints the title of a shot over the finished stage. `over` says that it lies on top of a picture. */
export function paintTitle(context: Canvas2D, shot: Shot, local: number, stage: Size, over: boolean): void {
  const { title } = shot;
  const presence = titlePresence(shot, local);
  if (title === null || presence <= 0 || (title.text.trim() === "" && title.note.trim() === "")) return;
  const aspect = stage.width / stage.height;
  const height = titleHeight(title, aspect) * stage.height;
  const margin = titleMargin(aspect) * stage.height;
  const font = fonts(height);
  const width = stage.width - margin * 2;
  context.save();
  context.textBaseline = "alphabetic";
  context.textAlign = "left";

  const measureIn = (name: "text" | "note"): ((text: string) => number) => {
    context.font = font[name];
    context.letterSpacing = name === "text" ? `${String(-height * 0.022)}px` : "0px";
    return (text): number => context.measureText(text).width;
  };
  const lines = wrapTitle(title.text, width, measureIn("text"));
  const notes = wrapTitle(title.note, width, measureIn("note"));
  const lineHeight = height * 1.12;
  const noteHeight = height * 0.62;
  const block = lines.length * lineHeight + (lines.length > 0 && notes.length > 0 ? height * 0.12 : 0) + notes.length * noteHeight;
  const top = title.place === "top" ? margin : title.place === "bottom" ? stage.height - margin - block : (stage.height - block) / 2;

  const light = isLight(title.color);
  if (over) {
    // Keeps the words readable on any picture.
    const shade = (alpha: number): string => `rgb(${light ? "8 10 14" : "255 255 255"} / ${String(alpha * presence * settle(local / 0.6))})`;
    const reach = block + margin * 3;
    const from = title.place === "top" ? 0 : title.place === "bottom" ? stage.height - reach : (stage.height - reach) / 2;
    const gradient = context.createLinearGradient(0, from, 0, from + reach);
    const [start, middle, end] = title.place === "top" ? [0.62, 0.5, 0] : title.place === "bottom" ? [0, 0.5, 0.62] : [0, 0.62, 0];
    gradient.addColorStop(0, shade(start));
    gradient.addColorStop(0.5, shade(middle));
    gradient.addColorStop(1, shade(end));
    context.fillStyle = gradient;
    context.fillRect(0, from, stage.width, reach);
  }

  context.fillStyle = title.color;
  if (light) {
    context.shadowColor = "rgb(0 0 0 / 24%)";
    context.shadowBlur = height * 0.35;
    context.shadowOffsetY = height * 0.04;
  }
  const put = (text: string, x: number, y: number, arrived: number, travel: number): void => {
    if (arrived <= 0) return;
    context.globalAlpha = arrived * presence;
    context.fillText(text, x, y + (1 - arrived) * travel);
  };

  const measure = measureIn("text");
  const travel = title.motion === "rise" || title.motion === "words" ? height * 0.42 : 0;
  const count = lines.reduce((sum, line) => sum + letters(line.join(" ")).length, 0);
  let words = 0;
  let typed = 0;
  lines.forEach((line, index) => {
    const text = line.join(" ");
    const left = (stage.width - measure(text)) / 2;
    const y = top + lineHeight * index + height * 0.86;
    if (title.motion === "words") {
      line.forEach((word, position) => {
        const x = left + (position === 0 ? 0 : measure(`${line.slice(0, position).join(" ")} `));
        put(word, x, y, titleArrival("words", words, 0, local), travel);
        words += 1;
      });
    } else if (title.motion === "type") {
      const shown = letters(text).filter((_, position) => titleArrival("type", typed + position, count, local) === 1);
      put(shown.join(""), left, y, 1, 0);
      typed += letters(text).length;
    } else {
      put(text, left, y, titleArrival(title.motion, index, 0, local), travel);
    }
  });

  const measureNote = measureIn("note");
  const wait = title.motion === "type" ? Math.min(1.4, count * 0.05) : 0.22 + Math.max(lines.length, words) * 0.06;
  notes.forEach((line, index) => {
    const text = line.join(" ");
    const y = top + block - noteHeight * (notes.length - index) + noteHeight * 0.76;
    put(text, (stage.width - measureNote(text)) / 2, y, titleArrival("rise", index, 0, local - wait) * 0.86, travel * 0.6);
  });
  context.restore();
}
