import { namedDevices } from "./deviceData";
import { defaultDeviceSettings, type DeviceSettings } from "./deviceSettings";
import type { Size } from "./showcase";
import { formatNumber as f, insetCorners, roundedPath, squirclePath, type Corners } from "./squircle";

/*
 * Devices drawn around a picture or a recording.
 *
 * One device becomes one list of shapes (`DeviceArt`). The image side turns
 * that list into SVG and the video side paints it on a canvas, so both show the
 * same device. The drawing rules come from openbezels (MIT, Copyright (c) 2026
 * Aryan Patil). See THIRD-PARTY-NOTICES.md.
 */

/* -------------------------------------------------------------------------- */
/* Catalogue                                                                   */
/* -------------------------------------------------------------------------- */

export type DeviceKind = "phone" | "tablet" | "laptop" | "monitor" | "browser";

type Cutout =
  | { readonly type: "island"; readonly width: number; readonly height: number; readonly top: number }
  | { readonly type: "punch-hole"; readonly diameter: number; readonly top: number }
  | { readonly type: "notch"; readonly width: number; readonly height: number; readonly cornerRadius: number };

type DeviceButton = {
  readonly side: "left" | "right" | "top";
  readonly offset: number;
  readonly length: number;
  /** Zero is a control that sits flush in the rim. */
  readonly protrusion: number;
};

/** Metal colours from the outside of the rim to the inside. */
type Edge = readonly [string, string, string, string, string];

export type DeviceFinish = { readonly id: string; readonly label: string; readonly body: string; readonly edge: Edge };

/** A device in the pixels of its own screen, upright. */
export type DeviceSpec = {
  readonly id: string;
  readonly name: string;
  readonly kind: DeviceKind;
  readonly screen: Size;
  readonly inset: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };
  readonly bodyRadius: Corners;
  readonly screenRadius: Corners;
  readonly rim: number;
  readonly smoothing: number;
  readonly bezel: string;
  readonly cutout: Cutout | null;
  readonly buttons: readonly DeviceButton[];
  readonly stand: { readonly type: "laptop" | "desktop"; readonly width: number; readonly height: number } | null;
  readonly finishes: readonly DeviceFinish[];
};

export type DeviceEntry = {
  readonly id: string;
  readonly name: string;
  readonly kind: DeviceKind;
  readonly named: boolean;
  readonly finishes: readonly DeviceFinish[];
};

const plainFinishes: readonly DeviceFinish[] = [
  { id: "black", label: "Black", body: "#2b2c30", edge: ["#131417", "#2b2c30", "#54565c", "#36383d", "#0f1013"] },
  { id: "silver", label: "Silver", body: "#d9dadc", edge: ["#8f9195", "#c9cacd", "#f1f1f2", "#dcdddf", "#86888c"] },
];

const windowFinishes: readonly DeviceFinish[] = [
  { id: "light", label: "Light", body: "#f3f3f5", edge: ["#f3f3f5", "#f1f1f3", "#eeeef1", "#e9e9ed", "#e6e6ea"] },
  { id: "dark", label: "Dark", body: "#2b2b2f", edge: ["#323236", "#303034", "#2c2c30", "#27272b", "#232327"] },
];

type PlainDevice = {
  readonly id: string;
  readonly name: string;
  readonly kind: DeviceKind;
  readonly camera: "island" | "punch-hole" | null;
  /** Long side over short side the device can believably have. */
  readonly shape: { readonly min: number; readonly max: number; readonly usual: number };
};

/** Unbranded devices take the shape of the picture, within reason. */
const plainDevices: readonly PlainDevice[] = [
  { id: "phone", name: "Phone", kind: "phone", camera: "island", shape: { min: 1.7, max: 2.3, usual: 2.17 } },
  { id: "phone-camera", name: "Phone, round camera", kind: "phone", camera: "punch-hole", shape: { min: 1.7, max: 2.3, usual: 2.17 } },
  { id: "tablet", name: "Tablet", kind: "tablet", camera: null, shape: { min: 1.25, max: 1.6, usual: 1.4 } },
  { id: "laptop", name: "Laptop", kind: "laptop", camera: null, shape: { min: 1.45, max: 1.8, usual: 1.6 } },
  { id: "monitor", name: "Monitor", kind: "monitor", camera: null, shape: { min: 1.5, max: 2.4, usual: 1.78 } },
  { id: "browser", name: "Browser window", kind: "browser", camera: null, shape: { min: 0.4, max: 3.2, usual: 1.6 } },
];

export const deviceCatalogue: readonly DeviceEntry[] = [
  ...plainDevices.map((device) => ({
    id: device.id,
    name: device.name,
    kind: device.kind,
    named: false,
    finishes: device.kind === "browser" ? windowFinishes : plainFinishes,
  })),
  ...namedDevices.map((device) => ({ id: device.id, name: device.name, kind: device.kind, named: true, finishes: device.finishes })),
];

export function deviceEntry(id: string): DeviceEntry | null {
  return deviceCatalogue.find((device) => device.id === id) ?? null;
}

/** Phones and tablets can be held either way. */
export function deviceTurns(kind: DeviceKind): boolean {
  return kind === "phone" || kind === "tablet";
}

/** Settings for a newly chosen device, keeping what still applies. */
export function chooseDevice(id: string, current: DeviceSettings | null): DeviceSettings {
  const entry = deviceEntry(id);
  const base = current ?? defaultDeviceSettings;
  const finish = entry?.finishes.some((item) => item.id === base.finish) === true ? base.finish : entry?.finishes[0]?.id ?? "";
  return { ...base, id, finish };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

function plainSpec(device: PlainDevice, aspect: number, turned: boolean): DeviceSpec {
  const base = { id: device.id, name: device.name, kind: device.kind, smoothing: 0.6, bezel: "#050506", finishes: plainFinishes };

  if (device.kind === "browser") {
    // Drawn for a 1440 px wide window. Narrow pictures get a narrower window,
    // so its bar does not shrink to a sliver.
    const width = Math.round(clamp((1440 * aspect) / 1.2, 480, 1440));
    const height = Math.round(width / aspect);
    const radius = Math.min(12, height / 2);
    return {
      ...base,
      screen: { width, height },
      inset: { top: windowBar, right: 0, bottom: 0, left: 0 },
      bodyRadius: [radius, radius, radius, radius],
      screenRadius: [0, 0, radius, radius],
      rim: 0,
      cutout: null,
      buttons: [],
      stand: null,
      finishes: windowFinishes,
    };
  }

  const short = 1200;
  const px = (part: number): number => Math.max(1, Math.round(short * part));
  // Handhelds are drawn upright, the others lying on their long side.
  const handheld = deviceTurns(device.kind);
  const ratio = handheld && !turned ? 1 / aspect : aspect;
  const inRange = ratio >= 1 ? clamp(ratio, device.shape.min, device.shape.max) : device.shape.usual;
  const length = Math.round(short * inRange);
  const screen = handheld ? { width: short, height: length } : { width: length, height: short };
  const parts = {
    phone: { inset: 0.04, chin: 0, rim: 0.017, radius: 0.14 },
    tablet: { inset: 0.042, chin: 0, rim: 0.008, radius: 0.028 },
    laptop: { inset: 0.026, chin: 0.014, rim: 0.006, radius: 0.012 },
    monitor: { inset: 0.024, chin: 0, rim: 0.006, radius: 0.004 },
  }[device.kind];
  const edge = px(parts.inset);
  const inset = { top: edge, right: edge, bottom: edge + (parts.chin > 0 ? px(parts.chin) : 0), left: edge };
  const radius = px(parts.radius);
  const body = { width: screen.width + edge * 2, height: screen.height + inset.top + inset.bottom };
  const cutout: Cutout | null =
    device.camera === "island" ? { type: "island", width: px(0.31), height: px(0.09), top: px(0.034) }
    : device.camera === "punch-hole" ? { type: "punch-hole", diameter: px(0.075), top: px(0.04) }
    : null;
  const along = (part: number): number => Math.round(body.height * part);
  return {
    ...base,
    screen,
    inset,
    bodyRadius: [radius + edge, radius + edge, radius + edge, radius + edge],
    screenRadius: [radius, radius, radius, radius],
    rim: px(parts.rim),
    cutout,
    buttons: device.kind === "phone" ? [
      { side: "right", offset: along(0.24), length: along(0.1), protrusion: px(0.006) },
      { side: "left", offset: along(0.2), length: along(0.065), protrusion: px(0.006) },
      { side: "left", offset: along(0.28), length: along(0.065), protrusion: px(0.006) },
    ] : [],
    stand:
      device.kind === "laptop" ? { type: "laptop", width: Math.round(body.width * 1.17), height: px(0.032) }
      : device.kind === "monitor" ? { type: "desktop", width: Math.round(body.width * 0.3), height: px(0.24) }
      : null,
  };
}

/* -------------------------------------------------------------------------- */
/* Drawing                                                                     */
/* -------------------------------------------------------------------------- */

export type DevicePaint =
  | string
  /** Runs straight down between two heights. */
  | { readonly from: number; readonly to: number; readonly stops: readonly { readonly at: number; readonly color: string }[] };

export type DeviceShape =
  | {
      readonly type: "path";
      readonly d: string;
      readonly fill?: DevicePaint;
      readonly stroke?: { readonly color: string; readonly width: number };
      readonly evenOdd: boolean;
      readonly opacity: number;
    }
  | { readonly type: "text"; readonly text: string; readonly x: number; readonly y: number; readonly size: number; readonly color: string };

export type DeviceBox = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type DevicePoint = { readonly x: number; readonly y: number };

/** Everything needed to draw one device, in its own pixels. */
export type DeviceArt = {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly kind: DeviceKind;
  /** The shapes are upright: move them here, then turn them when `turned`. */
  readonly origin: DevicePoint;
  readonly turned: boolean;
  /** Where the picture goes, already moved and turned. */
  readonly screen: DeviceBox;
  readonly screenRadius: Corners;
  readonly smoothing: number;
  /** Behind the picture. */
  readonly under: readonly DeviceShape[];
  /** In front of it. */
  readonly over: readonly DeviceShape[];
  /** Outlines the shadow is made from, already moved and turned. */
  readonly silhouette: readonly (readonly DevicePoint[])[];
};

export const deviceFont = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';

const windowBar = 54;
const edgeStops = [0, 0.14, 0.4, 0.75, 1] as const;

/** Colour part of the way across the metal rim. */
function edgeColor(edge: Edge, at: number): string {
  const after = Math.max(1, edgeStops.findIndex((stop) => stop >= at));
  const low = edgeStops[after - 1] ?? 0;
  const high = edgeStops[after] ?? 1;
  const mix = clamp((at - low) / (high - low), 0, 1);
  const channel = (hex: string, index: number): number => parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
  const from = edge[after - 1] ?? edge[0];
  const to = edge[after] ?? edge[4];
  const mixed = [0, 1, 2].map((index) => Math.round(channel(from, index) * (1 - mix) + channel(to, index) * mix));
  return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function solid(d: string, fill: DevicePaint, opacity = 1, evenOdd = false): DeviceShape {
  return { type: "path", d, fill, evenOdd, opacity };
}

function line(d: string, color: string, width: number, opacity: number): DeviceShape {
  return { type: "path", d, stroke: { color, width }, evenOdd: false, opacity };
}

type Body = Size;

function buttonPath(button: DeviceButton, body: Body, depth: number, proud: number, radius: number): string {
  if (button.side === "top") return roundedPath(button.offset, -proud, button.length, depth, radius);
  const x = button.side === "left" ? -proud : body.width + proud - depth;
  return roundedPath(x, button.offset, depth, button.length, radius);
}

function laptopCorners(height: number): Corners {
  return [0, 0, height * 0.75, height * 0.75];
}

function standShapes(spec: DeviceSpec, body: Body, finish: DeviceFinish): readonly DeviceShape[] {
  const { stand } = spec;
  if (stand === null) return [];
  const middle = body.width / 2;
  const top = body.height;
  const { width, height } = stand;
  const dark = finish.edge[0];
  // Lit from above, so the light on the metal runs top to bottom.
  const metal: DevicePaint = {
    from: top,
    to: top + height,
    stops: [{ at: 0, color: edgeColor(finish.edge, 0.2) }, { at: 0.25, color: finish.body }, { at: 1, color: edgeColor(finish.edge, 0.12) }],
  };
  if (stand.type === "laptop") {
    const lip = { width: width * 0.13, height: height * 0.34 };
    return [
      solid(roundedPath(middle - width / 2, top, width, height, laptopCorners(height)), metal),
      solid(roundedPath(middle - lip.width / 2, top, lip.width, lip.height, [0, 0, lip.height, lip.height]), dark, 0.55),
    ];
  }
  const foot = height * 0.09;
  const neck = width * 0.62;
  return [
    solid(roundedPath(middle - neck / 2, top - spec.rim, neck, height - foot / 2 + spec.rim, 0), metal),
    solid(roundedPath(middle - width / 2, top + height - foot, width, foot, foot * 0.45), metal),
    solid(roundedPath(middle - width / 2, top + height - foot * 0.3, width, foot * 0.3, foot * 0.15), dark, 0.5),
  ];
}

function cutoutPath(cutout: Cutout, left: number, top: number, width: number): string {
  const middle = left + width / 2;
  if (cutout.type === "island") {
    return roundedPath(middle - cutout.width / 2, top + cutout.top, cutout.width, cutout.height, Math.min(cutout.width, cutout.height) / 2);
  }
  if (cutout.type === "punch-hole") {
    return roundedPath(middle - cutout.diameter / 2, top + cutout.top, cutout.diameter, cutout.diameter, cutout.diameter / 2);
  }
  // Starts above the edge so no hairline shows where the two meet.
  const radius = Math.min(cutout.cornerRadius, cutout.width / 2, cutout.height);
  return roundedPath(middle - cutout.width / 2, top - 2, cutout.width, cutout.height + 2, [0, 0, radius, radius]);
}

type Layers = { readonly under: readonly DeviceShape[]; readonly over: readonly DeviceShape[] };

function hardwareShapes(spec: DeviceSpec, body: Body, finish: DeviceFinish): Layers {
  const { inset, screen, rim, smoothing, screenRadius } = spec;
  // Every contour shares the screen's easing, which keeps the border even.
  const ring = (gap: number): string =>
    squirclePath(gap, gap, body.width - gap * 2, body.height - gap * 2, insetCorners(spec.bodyRadius, gap), smoothing, screenRadius);
  const hole = squirclePath(inset.left, inset.top, screen.width, screen.height, screenRadius, smoothing);
  // The metal ends under the black border, so its colour cannot bleed into the
  // soft edge of the screen.
  const border = Math.min(inset.top, inset.right, inset.bottom, inset.left) - rim;
  const underBorder = border > 2 ? ring(rim + border / 2) : hole;
  const rings = Math.max(1, Math.min(12, Math.round(rim / 1.75)));
  const proud = spec.buttons.filter((button) => button.protrusion > 0);
  const flush = spec.buttons.filter((button) => button.protrusion === 0);
  const sideColor = edgeColor(finish.edge, 0.1);

  return {
    under: [solid(squirclePath(inset.left - 2, inset.top - 2, screen.width + 4, screen.height + 4, insetCorners(screenRadius, -2), smoothing, screenRadius), "#000000")],
    over: [
      ...standShapes(spec, body, finish),
      ...proud.map((button) => solid(buttonPath(button, body, button.protrusion + rim, button.protrusion, Math.min(button.protrusion * 0.8, button.length / 2)), sideColor)),
      ...Array.from({ length: rings }, (_, index) =>
        solid(`${ring((index / rings) * rim)}${underBorder}`, edgeColor(finish.edge, rings === 1 ? 0.5 : index / (rings - 1)), 1, true)),
      solid(`${ring(rim)}${hole}`, spec.bezel, 1, true),
      ...flush.map((button) => solid(buttonPath(button, body, rim * 0.3, 0, rim * 0.15), "#000000", 0.28)),
      ...(spec.cutout === null ? [] : [solid(cutoutPath(spec.cutout, inset.left, inset.top, screen.width), "#000000")]),
    ],
  };
}

const windowInk = {
  light: { ink: "#4b4b52", field: "#ffffff", hairline: "#000000" },
  dark: { ink: "#c9c9d0", field: "#1b1b1e", hairline: "#ffffff" },
} as const;

/** Shortens text to about `width`, going by an average letter. */
function shorten(text: string, width: number, size: number): string {
  const room = Math.floor(width / (size * 0.56));
  const letters = Array.from(text);
  return letters.length <= room ? text : `${letters.slice(0, Math.max(1, room - 1)).join("")}…`;
}

function windowShapes(spec: DeviceSpec, body: Body, finish: DeviceFinish, address: string): Layers {
  const tone = finish.id === "dark" ? windowInk.dark : windowInk.light;
  const middle = windowBar / 2;
  const over: DeviceShape[] = ["#ff6159", "#ffbd2e", "#28c941"].map((color, index) =>
    solid(roundedPath(14 + index * 20, middle - 6, 12, 12, 6), color));

  // Narrow windows drop the arrows, then the address, before anything overlaps.
  const left = 66;
  const roomy = body.width > 620;
  if (roomy) {
    const arrow = (x: number, way: 1 | -1): string =>
      `M${f(x - way * 2.75)} ${f(middle - 5.5)}l${f(way * 5.5)} 5.5l${f(-way * 5.5)} 5.5`;
    over.push(line(arrow(left + 32, -1), tone.ink, 1.8, 0.85), line(arrow(left + 62, 1), tone.ink, 1.8, 0.35));
    const x = body.width - 28;
    over.push(line(`M${f(x - 5.5)} ${f(middle)}h11M${f(x)} ${f(middle - 5.5)}v11`, tone.ink, 1.8, 0.85));
  }
  const start = left + (roomy ? 92 : 22);
  const end = body.width - (roomy ? start : 16);
  const field = Math.min(roomy ? 680 : Infinity, end - start);
  if (field > 60) {
    const x = roomy ? (body.width - field) / 2 : start;
    const box = roundedPath(x, middle - 16, field, 32, 9);
    over.push(solid(box, tone.field), line(box, tone.hairline, 1, 0.07));
    if (address.trim() !== "") {
      over.push({ type: "text", text: shorten(address.trim(), field - 28, 14), x: x + field / 2, y: middle + 5, size: 14, color: tone.ink });
    }
  }
  over.push(solid(roundedPath(0, windowBar - 1, body.width, 1, 0), tone.hairline, 0.08));
  // Just inside the edge, so the picture keeps its size and the line stays crisp.
  over.push(line(
    squirclePath(0.5, 0.5, body.width - 1, body.height - 1, insetCorners(spec.bodyRadius, 0.5), spec.smoothing),
    tone.hairline, 1, 0.16,
  ));

  return {
    under: [solid(squirclePath(0, 0, body.width, body.height, spec.bodyRadius, spec.smoothing), {
      from: 0,
      to: windowBar,
      stops: edgeStops.map((at, index) => ({ at, color: finish.edge[index] ?? finish.body })),
    })],
    over,
  };
}

/** Outline of a rounded box as points, for shadows. */
export function outline(box: DeviceBox, radius: Corners): readonly DevicePoint[] {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const limit = Math.min(box.width, box.height) / 2;
  const [tl, tr, br, bl] = radius;
  const arcs = [
    [box.x, box.y, 1, 1, tl, Math.PI],
    [right, box.y, -1, 1, tr, -Math.PI / 2],
    [right, bottom, -1, -1, br, 0],
    [box.x, bottom, 1, -1, bl, Math.PI / 2],
  ] as const;
  return arcs.flatMap(([x, y, inX, inY, wanted, from]) => {
    const r = Math.min(wanted, limit);
    if (r <= 0) return [{ x, y }];
    return Array.from({ length: 7 }, (_, step) => {
      const angle = from + (step / 6) * (Math.PI / 2);
      return { x: x + inX * r + Math.cos(angle) * r, y: y + inY * r + Math.sin(angle) * r };
    });
  });
}

function silhouette(spec: DeviceSpec, body: Body): readonly (readonly DevicePoint[])[] {
  // Slightly inside the metal, so the shadow never shows as a dark line.
  const gap = Math.max(1, spec.rim);
  const pieces = [outline({ x: gap, y: gap, width: body.width - gap * 2, height: body.height - gap * 2 }, insetCorners(spec.bodyRadius, gap))];
  const { stand } = spec;
  if (stand === null) return pieces;
  const left = (body.width - stand.width) / 2;
  if (stand.type === "laptop") {
    return [...pieces, outline({ x: left, y: body.height, width: stand.width, height: stand.height - 1 }, laptopCorners(stand.height))];
  }
  const foot = stand.height * 0.09;
  const neck = stand.width * 0.62;
  const middle = body.width / 2;
  return [
    ...pieces,
    outline({ x: middle - neck / 2, y: body.height, width: neck, height: stand.height - foot }, [0, 0, 0, 0]),
    outline({ x: left, y: body.height + stand.height - foot, width: stand.width, height: foot - 1 }, [foot * 0.45, foot * 0.45, foot * 0.45, foot * 0.45]),
  ];
}

function drawDevice(key: string, spec: DeviceSpec, finish: DeviceFinish, turned: boolean, address: string): DeviceArt {
  const { screen, inset, stand } = spec;
  const body = { width: screen.width + inset.left + inset.right, height: screen.height + inset.top + inset.bottom };
  const proud = (side: DeviceButton["side"]): number =>
    spec.buttons.reduce((most, button) => (button.side === side ? Math.max(most, button.protrusion) : most), 0);
  const overhang = stand === null ? 0 : Math.max(0, Math.ceil((stand.width - body.width) / 2));
  const room = {
    top: proud("top"),
    right: Math.max(overhang, proud("right")),
    bottom: stand?.height ?? 0,
    left: Math.max(overhang, proud("left")),
  };
  const upright = { width: room.left + body.width + room.right, height: room.top + body.height + room.bottom };
  const shapes = spec.kind === "browser" ? windowShapes(spec, body, finish, address) : hardwareShapes(spec, body, finish);
  const pieces = silhouette(spec, body);
  const [tl, tr, br, bl] = spec.screenRadius;

  // A quarter turn to the left brings the right edge to the top.
  const origin = turned ? { x: room.top, y: room.right + body.width } : { x: room.left, y: room.top };
  const place = (point: DevicePoint): DevicePoint =>
    turned ? { x: origin.x + point.y, y: origin.y - point.x } : { x: origin.x + point.x, y: origin.y + point.y };
  return {
    key,
    width: turned ? upright.height : upright.width,
    height: turned ? upright.width : upright.height,
    kind: spec.kind,
    origin,
    turned,
    screen: turned
      ? { x: origin.x + inset.top, y: room.right + inset.right, width: screen.height, height: screen.width }
      : { x: origin.x + inset.left, y: origin.y + inset.top, width: screen.width, height: screen.height },
    screenRadius: turned ? [tr, br, bl, tl] : spec.screenRadius,
    smoothing: spec.smoothing,
    ...shapes,
    silhouette: pieces.map((piece) => piece.map(place)),
  };
}

const drawn = new Map<string, DeviceArt>();
const drawnLimit = 24;

/**
 * The device for these settings and this picture, or `null` when the device is
 * not known here. Callers then show the picture without one.
 */
export function deviceArt(settings: DeviceSettings, media: Size): DeviceArt | null {
  const entry = deviceEntry(settings.id);
  if (entry === null || media.width <= 0 || media.height <= 0) return null;
  const aspect = media.width / media.height;
  const turned = deviceTurns(entry.kind) && (settings.turn === "auto" ? aspect > 1 : settings.turn === "landscape");
  const address = entry.kind === "browser" ? settings.address : "";
  const key = [entry.id, settings.finish, String(turned), entry.named ? "" : aspect.toFixed(3), address].join("|");
  const known = drawn.get(key);
  if (known !== undefined) {
    // Moves it to the end, so the device in use is the last to be dropped.
    drawn.delete(key);
    drawn.set(key, known);
    return known;
  }
  const plain = plainDevices.find((device) => device.id === entry.id);
  const spec = plain === undefined ? namedDevices.find((device) => device.id === entry.id) : plainSpec(plain, aspect, turned);
  const finish = spec?.finishes.find((item) => item.id === settings.finish) ?? spec?.finishes[0];
  if (spec === undefined || finish === undefined) return null;
  const art = drawDevice(key, spec, finish, turned, address);
  drawn.set(key, art);
  const oldest = drawn.keys().next();
  if (drawn.size > drawnLimit && oldest.done !== true) drawn.delete(oldest.value);
  return art;
}

/** Outline of the screen when the whole device is drawn `width` wide, from its own corner. */
export function screenPath(art: DeviceArt, width: number): string {
  const scale = width / art.width;
  const [tl, tr, br, bl] = art.screenRadius;
  return squirclePath(0, 0, art.screen.width * scale, art.screen.height * scale, [tl * scale, tr * scale, br * scale, bl * scale], art.smoothing);
}

/* -------------------------------------------------------------------------- */
/* The picture on the screen                                                   */
/* -------------------------------------------------------------------------- */

/** Whole pixels that cover the screen of a device drawn at `outer`. The outline cuts them to the exact shape. */
export function coverScreen(art: DeviceArt, outer: DeviceBox): DeviceBox {
  const scale = outer.width / art.width;
  const x = Math.floor(outer.x + art.screen.x * scale);
  const y = Math.floor(outer.y + art.screen.y * scale);
  return {
    x,
    y,
    width: Math.ceil(outer.x + (art.screen.x + art.screen.width) * scale) - x,
    height: Math.ceil(outer.y + (art.screen.y + art.screen.height) * scale) - y,
  };
}

type Placement = Pick<DeviceSettings, "fit" | "focusX" | "focusY">;

/** Where the whole picture lands so it fills the screen, or fits inside it. */
export function placeOnScreen(media: Size, screen: DeviceBox, { fit, focusX, focusY }: Placement): DeviceBox {
  const across = screen.width / media.width;
  const down = screen.height / media.height;
  const scale = fit === "fill" ? Math.max(across, down) : Math.min(across, down);
  const width = media.width * scale;
  const height = media.height * scale;
  const [x, y] = fit === "fill" ? [focusX / 100, focusY / 100] : [0.5, 0.5];
  return { x: screen.x + (screen.width - width) * x, y: screen.y + (screen.height - height) * y, width, height };
}

/** Share of the picture that filling the screen cuts off, and along which side. */
export function screenCrop(media: Size, screen: Size): { readonly share: number; readonly axis: "x" | "y" } {
  const picture = media.width / media.height;
  const wanted = screen.width / screen.height;
  return picture > wanted
    ? { share: 1 - wanted / picture, axis: "x" }
    : { share: 1 - picture / wanted, axis: "y" };
}

/** A soft reflection falling across the top left of the screen. */
export function glareShape(screen: Size, strength: number): DeviceShape | null {
  if (strength <= 0) return null;
  const { width, height } = screen;
  const light = (part: number): string => `rgb(255 255 255 / ${f(strength * part)}%)`;
  return solid(`M0 0H${f(width * 0.72)}L${f(width * 0.3)} ${f(height)}H0z`, {
    from: 0,
    to: height,
    stops: [{ at: 0, color: light(0.34) }, { at: 0.6, color: light(0.1) }, { at: 1, color: light(0.02) }],
  });
}
