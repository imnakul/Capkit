import type { MockupSettings } from "./mockupSettings";
import type { Size } from "./showcase";

/*
 * Mockup photos that are downloaded on request. Only what Studio shows about
 * them lives here; where each file comes from, and how it is checked, is fixed
 * in `src-tauri/src/services/packs.rs`.
 */

type Corner = readonly [x: number, y: number];

export type MockupPhoto = {
  readonly id: string;
  readonly name: string;
  readonly author: string;
  /** Megabytes to download, for the user to know beforehand. */
  readonly megabytes: number;
  /** The photo at its source, in pixels. */
  readonly source: Size;
  /** The part CapKit keeps: x, y, width, height. */
  readonly crop: readonly [number, number, number, number];
  /** Top left, top right, bottom right, bottom left of the screen, as shares of the source photo. */
  readonly corners: readonly [Corner, Corner, Corner, Corner];
  /** Percent of the screen's short side. */
  readonly radius: number;
};

/** The long side of a saved photo. */
const savedEdge = 2400;

export const mockupPhotos: readonly MockupPhoto[] = [
  {
    id: "photo-pink", name: "Pink studio", author: "Avelino Calvar Martinez", megabytes: 0.1,
    source: { width: 4000, height: 2946 }, crop: [875, 750, 2250, 1500],
    corners: [[0.34201, 0.44742], [0.42897, 0.35207], [0.64738, 0.52284], [0.56799, 0.63822]], radius: 10,
  },
  {
    id: "photo-yellow", name: "Yellow studio", author: "Avelino Calvar Martinez", megabytes: 0.1,
    source: { width: 4000, height: 2956 }, crop: [900, 680, 2250, 1500],
    corners: [[0.57655, 0.33026], [0.66343, 0.42275], [0.44119, 0.60822], [0.36219, 0.49691]], radius: 10,
  },
  {
    id: "photo-marble", name: "Marble desk", author: "Avelino Calvar Martinez", megabytes: 0.5,
    source: { width: 3648, height: 5472 }, crop: [300, 1250, 3200, 2560],
    corners: [[0.57617, 0.31459], [0.80427, 0.36947], [0.49155, 0.59225], [0.24546, 0.525]], radius: 9,
  },
  {
    id: "photo-walnut", name: "Walnut table", author: "Tyler Lastovich", megabytes: 1.3,
    source: { width: 4000, height: 3000 }, crop: [1100, 850, 1800, 1400],
    corners: [[0.43424, 0.34071], [0.56417, 0.3432], [0.56565, 0.69391], [0.43148, 0.69263]], radius: 14,
  },
  {
    id: "photo-coffee", name: "Coffee break", author: "Sarah Pflug", megabytes: 1.5,
    source: { width: 4000, height: 6000 }, crop: [200, 500, 3200, 4000],
    corners: [[0.29417, 0.26271], [0.49427, 0.2249], [0.59412, 0.46042], [0.39522, 0.49807]], radius: 0,
  },
  {
    id: "photo-cafe", name: "Café laptop", author: "Patchanu Noree", megabytes: 0.5,
    source: { width: 4000, height: 2667 }, crop: [200, 500, 2700, 1800],
    corners: [[0.18, 0.31115], [0.57375, 0.31115], [0.57375, 0.66823], [0.18, 0.66823]], radius: 0,
  },
  {
    id: "photo-desk", name: "Minimal desk", author: "Matthew Henry", megabytes: 0.1,
    source: { width: 4000, height: 2667 }, crop: [800, 950, 2400, 1600],
    corners: [[0.41375, 0.5164], [0.5792, 0.5164], [0.5792, 0.67104], [0.41375, 0.67104]], radius: 0,
  },
];

export function findMockupPhoto(id: string | null): MockupPhoto | null {
  return mockupPhotos.find((photo) => photo.id === id) ?? null;
}

/** The mockup for a photo that was downloaded to `path`, with its screen already placed. */
export function photoMockup(photo: MockupPhoto, path: string): MockupSettings {
  const [left, top, width, height] = photo.crop;
  const place = ([x, y]: Corner): { x: number; y: number } => ({
    x: (x * photo.source.width - left) / width,
    y: (y * photo.source.height - top) / height,
  });
  const scale = Math.min(1, savedEdge / Math.max(width, height));
  const [a, b, c, d] = photo.corners;
  return {
    path,
    pack: photo.id,
    name: photo.name,
    width: Math.round(width * scale),
    height: Math.round(height * scale),
    corners: [place(a), place(b), place(c), place(d)],
    layer: "over",
    radius: photo.radius,
    fit: "fill",
    focusX: 50,
    focusY: 0,
  };
}
