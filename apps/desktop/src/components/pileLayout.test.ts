import { describe, expect, it } from "vitest";
import { pileLayout, rowLayout, stackDepth, stageSize, type CardPlacement, type PileCard } from "./pileLayout";

const shapes = [[1920, 1080], [400, 900], [3000, 40], [30, 2000], [64, 64]] as const;
function images(count: number): PileCard[] {
  return Array.from({ length: count }, (_, index) => {
    const [width, height] = shapes[index % shapes.length] ?? shapes[0];
    return { id: `shot-${String(index)}`, width, height };
  });
}

/** Half the room a turned, scaled card takes up. */
function reach(card: CardPlacement): { x: number; y: number } {
  const angle = (Math.abs(card.rotate) * Math.PI) / 180;
  const width = card.width * card.scale;
  const height = card.height * card.scale;
  return {
    x: (width * Math.cos(angle) + height * Math.sin(angle)) / 2,
    y: (width * Math.sin(angle) + height * Math.cos(angle)) / 2,
  };
}

describe("pileLayout", () => {
  it.each([[1, false], [4, false], [30, false], [1, true], [2, true], [5, true], [30, true]])(
    "keeps %i images inside the tray (spread: %s)",
    (count, spread) => {
      const layout = pileLayout(images(count), spread);
      expect(layout.cards).toHaveLength(count);
      for (const card of layout.cards) {
        const { x, y } = reach(card);
        expect(card.x - x).toBeGreaterThanOrEqual(0);
        expect(card.x + x).toBeLessThanOrEqual(stageSize.width);
        expect(card.y - y).toBeGreaterThanOrEqual(0);
        expect(card.y + y).toBeLessThanOrEqual(layout.height);
      }
    },
  );

  it("puts the newest image on top, nearly straight, with older ones tilted behind it", () => {
    const { cards } = pileLayout(images(6), false);
    expect(cards[0]).toMatchObject({ id: "shot-5", layer: 6 });
    expect(Math.abs(cards[0]?.rotate ?? 0)).toBeLessThan(2);
    for (const card of cards.slice(1)) expect(Math.abs(card.rotate)).toBeGreaterThanOrEqual(4);
    expect(cards.map((card) => card.visible)).toEqual(cards.map((_, index) => index < stackDepth));
  });

  it("keeps a card's tilt when a newer one is added on top of it", () => {
    const tilt = (count: number, id: string): number | undefined =>
      pileLayout(images(count), false).cards.find((card) => card.id === id)?.rotate;
    expect(tilt(4, "shot-1")).toBe(tilt(3, "shot-1"));
  });

  it("spreads every image out straight, without overlaps", () => {
    const { cards, height } = pileLayout(images(9), true);
    expect(height).toBeGreaterThan(stageSize.height);
    expect(cards.every((card) => card.visible && card.rotate === 0 && card.scale === 1)).toBe(true);
    cards.forEach((card, index) => {
      for (const other of cards.slice(index + 1)) {
        const apart = Math.abs(card.x - other.x) >= (card.width + other.width) / 2
          || Math.abs(card.y - other.y) >= (card.height + other.height) / 2;
        expect(apart).toBe(true);
      }
    });
  });

  it("only straightens a single image", () => {
    const [stacked] = pileLayout(images(1), false).cards;
    const [spread] = pileLayout(images(1), true).cards;
    expect(spread).toMatchObject({ rotate: 0, scale: stacked?.scale });
  });

  it("has nothing to place in an empty pile", () => {
    expect(pileLayout([], true)).toEqual({ cards: [], height: stageSize.height });
  });
});

describe("rowLayout", () => {
  const row = { width: 1200, height: 560 };

  it("puts the current image in the middle, with smaller ones beside it and no overlaps", () => {
    const cards = rowLayout(images(5), 2, row, 1);
    expect(cards[2]).toMatchObject({ id: "shot-2", x: 0, scale: 1, visible: true });
    cards.slice(1).forEach((card, index) => {
      const before = cards[index];
      if (before === undefined) throw new Error("missing card");
      expect(card.x - (card.width * card.scale) / 2).toBeGreaterThan(before.x + (before.width * before.scale) / 2);
    });
    expect(cards[1]?.scale).toBeLessThan(1);
  });

  it("fits every image in the row and never enlarges a small one", () => {
    for (const [index] of shapes.entries()) {
      const card = rowLayout(images(shapes.length), index, row, 1)[index];
      expect(card?.width).toBeLessThanOrEqual(row.width);
      expect(card?.height).toBeLessThanOrEqual(row.height);
    }
    const [sharp] = rowLayout([{ id: "a", width: 600, height: 400 }], 0, row, 2);
    expect(sharp).toMatchObject({ width: 300, height: 200 });
  });

  it("hides images that are past the edge", () => {
    const cards = rowLayout(images(30), 0, row, 1);
    expect(cards[0]?.visible).toBe(true);
    expect(cards.at(-1)?.visible).toBe(false);
    expect(rowLayout([], -1, row, 1)).toEqual([]);
  });
});
