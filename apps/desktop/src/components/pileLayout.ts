/** Where each card of the pile sits, in the stack and spread out. Pure; sizes are CSS pixels. */

export const stageSize = { width: 264, height: 188 } as const;
/** Cards that show in the stack; older ones hide behind them. */
export const stackDepth = 4;

const stackBox = { width: 172, height: 126 } as const;
const gridCell = { width: 114, height: 80 } as const;
const gridGap = 12;
const smallestSide = 26;

type CardSize = { width: number; height: number };
export type PileCard = CardSize & { id: string };
export type CardPlacement = CardSize & {
  id: string;
  /** Centre of the card on the stage. */
  x: number;
  y: number;
  scale: number;
  rotate: number;
  /** Above older cards. */
  layer: number;
  visible: boolean;
};
export type PileLayout = {
  /** Newest first. */
  cards: readonly CardPlacement[];
  /** Taller than the stage when the spread pile scrolls. */
  height: number;
};

/** The card's own size: the image fitted into a grid cell, never too thin to grab. */
function cardSize(image: CardSize): CardSize {
  const scale = Math.min(gridCell.width / image.width, gridCell.height / image.height);
  return {
    width: Math.max(smallestSide, Math.round(image.width * scale)),
    height: Math.max(smallestSide, Math.round(image.height * scale)),
  };
}

function stackScale(card: CardSize): number {
  return Math.min(stackBox.width / card.width, stackBox.height / card.height);
}

/** The same id always gives the same numbers, so a card never changes its mind about its tilt. */
function seed(id: string): number {
  let hash = 2166136261;
  for (const character of id) {
    hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 16777619);
  }
  return hash >>> 0;
}

function stackTilt(id: string, depth: number): { rotate: number; dx: number; dy: number } {
  const value = seed(id);
  const direction = value % 2 === 0 ? 1 : -1;
  if (depth === 0) return { rotate: direction * 1.5, dx: 0, dy: 0 };
  return {
    rotate: direction * (4 + (value >>> 3) % 6),
    dx: direction * (3 + (value >>> 7) % 8),
    dy: ((value >>> 11) % 9) - 4,
  };
}

/** `images` are oldest first, as the pile stores them. */
export function pileLayout(images: readonly PileCard[], spread: boolean): PileLayout {
  const newestFirst = [...images].reverse();
  const middle = { x: stageSize.width / 2, y: stageSize.height / 2 };
  const isGrid = spread && images.length > 1;
  const rows = Math.ceil(images.length / 2);
  const gridHeight = rows * gridCell.height + (rows + 1) * gridGap;
  const height = isGrid ? Math.max(stageSize.height, gridHeight) : stageSize.height;
  const top = (height - gridHeight) / 2;
  const left = (stageSize.width - 2 * gridCell.width - gridGap) / 2;

  const cards = newestFirst.map((image, index): CardPlacement => {
    const size = cardSize(image);
    const shared = { id: image.id, ...size, layer: images.length - index };
    if (isGrid) {
      const isAloneInRow = index === images.length - 1 && index % 2 === 0;
      return {
        ...shared,
        x: isAloneInRow ? middle.x : left + (index % 2) * (gridCell.width + gridGap) + gridCell.width / 2,
        y: top + gridGap + Math.floor(index / 2) * (gridCell.height + gridGap) + gridCell.height / 2,
        scale: 1,
        rotate: 0,
        visible: true,
      };
    }
    const tilt = spread ? { rotate: 0, dx: 0, dy: 0 } : stackTilt(image.id, index);
    return {
      ...shared,
      x: middle.x + tilt.dx,
      y: middle.y + tilt.dy,
      scale: stackScale(size),
      rotate: tilt.rotate,
      visible: index < stackDepth,
    };
  });
  return { cards, height };
}

export type RowCard = CardSize & {
  id: string;
  /** Centre of the card, from the middle of the row. */
  x: number;
  scale: number;
  /** Near enough to the middle to be seen. */
  visible: boolean;
};

const rowGap = 28;
const neighbourScale = 0.45;
/** Room for the tick and the remove button on the smallest image. */
const smallestRowCard = { width: 88, height: 64 } as const;

/** The large view's row: the current image in the middle, smaller ones on both sides. */
export function rowLayout(images: readonly PileCard[], current: number, row: CardSize, pixelRatio: number): readonly RowCard[] {
  const box = { width: row.width * 0.62, height: row.height };
  const sizes = images.map((image): CardSize => {
    // Never larger than the image's own pixels, so a small shot stays sharp.
    const scale = Math.min(box.width / image.width, box.height / image.height, 1 / pixelRatio);
    return {
      width: Math.max(smallestRowCard.width, Math.round(image.width * scale)),
      height: Math.max(smallestRowCard.height, Math.round(image.height * scale)),
    };
  });
  const middles = new Map<number, number>([[current, 0]]);
  for (const direction of [-1, 1]) {
    let edge = (sizes[current]?.width ?? 0) / 2;
    for (let index = current + direction; index >= 0 && index < images.length; index += direction) {
      const width = (sizes[index]?.width ?? 0) * neighbourScale;
      middles.set(index, direction * (edge + rowGap + width / 2));
      edge += rowGap + width;
    }
  }
  return images.map((image, index) => {
    const size = sizes[index] ?? smallestRowCard;
    const scale = index === current ? 1 : neighbourScale;
    const x = middles.get(index) ?? 0;
    return { id: image.id, width: size.width, height: size.height, x, scale, visible: Math.abs(x) - (size.width * scale) / 2 < row.width / 2 };
  });
}
