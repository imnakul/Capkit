import type { FocusArea, Keyframe, MotionAngle, MotionEase, MotionEntrance, MotionFeel, MotionLayout, MotionProject, PlacedShot, Pose, Shot, ShotTitle } from "./motionProject";
import { shortestMove, zoomRange } from "./motionProject";
import type { Size } from "./showcase";

/*
 * Where the camera is, and where things stand.
 *
 * Lengths are in stage heights: the stage is 1 high and `aspect` wide, with
 * the middle at 0 and y pointing up.
 */

type Angles = Pick<Pose, "yaw" | "pitch" | "roll">;

export const angleSettings: Readonly<Record<MotionAngle, Angles & { readonly label: string }>> = {
  front: { label: "Front", yaw: 0, pitch: 0, roll: 0 },
  left: { label: "Left", yaw: 26, pitch: 5, roll: 0 },
  right: { label: "Right", yaw: -26, pitch: 5, roll: 0 },
  hero: { label: "Hero", yaw: -24, pitch: 16, roll: 4 },
  low: { label: "From below", yaw: 14, pitch: -20, roll: -2 },
  side: { label: "Side", yaw: 52, pitch: 4, roll: 0 },
  tabletop: { label: "Tabletop", yaw: 0, pitch: 50, roll: 0 },
  isometric: { label: "Isometric", yaw: -20, pitch: 42, roll: 24 },
};

/** Seconds the camera takes to arrive in a shot with the fixed pace. */
const travelSeconds: Readonly<Record<MotionFeel, number>> = { calm: 1.7, natural: 1.15, snappy: 0.65 };

function settling(p: number, lead: number): number {
  const q = 1 - Math.pow(1 - p, lead);
  return q * q * (3 - 2 * q);
}

const eases: Readonly<Record<MotionEase, (p: number) => number>> = {
  steady: (p) => p,
  glide: (p) => 0.5 - Math.cos(Math.PI * p) / 2,
  // The same slow start, with a longer and longer time to settle.
  soft: (p) => settling(p, 1.6),
  swift: (p) => settling(p, 2.2),
  calm: (p) => p * p * p * (p * (p * 6 - 15) + 10),
  natural: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  // Starts fast and settles, with a short lead-in so it does not jerk.
  snappy: (p) => { const q = 1 - Math.pow(1 - p, 4); return q * Math.min(1, p * 8) + p * (1 - Math.min(1, p * 8)); },
};

/** How fast an ease sets off and arrives, where that isn't from and to a standstill. */
const easeEnds: Partial<Record<MotionEase, readonly [number, number]>> = { steady: [1, 1], snappy: [1, 0] };

const smoothEases: Readonly<Record<MotionFeel, MotionEase>> = { calm: "glide", natural: "soft", snappy: "swift" };

export function motionEase(ease: MotionEase, progress: number): number {
  return eases[ease](Math.min(1, Math.max(0, progress)));
}

/* -------------------------------------------------------------------------- */
/* What stands on the stage                                                    */
/* -------------------------------------------------------------------------- */

/** One picture with everything around it. */
export type Subject = {
  /** Width divided by height, device included. */
  readonly ratio: number;
  /** Where the picture lies on it, in shares, from the top left. It may reach outside a screen that cuts it. */
  readonly picture: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  /** It has a base or a foot in front of the screen, which hides the screen when seen from below. */
  readonly stands?: boolean;
};

/** The same angle for something that stands: always from a little above. */
function fromAbove(pitch: number): number {
  return -(4 + Math.abs(pitch) * 0.34);
}

export function subjectBox(ratio: number, aspect: number, size: number): Size {
  const height = Math.min(size / 100, (aspect * size) / 100 / ratio);
  return { width: height * ratio, height };
}

export type Slot = {
  /** Index into the shot's media, repeated when there are fewer. */
  readonly item: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  /** Stage heights it travels up over the shot. */
  readonly travel: number;
};

const still = { x: 0, y: 0, z: 0, yaw: 0, scale: 1, travel: 0 };

export function layoutSlots(layout: MotionLayout, count: number, box: Size, aspect: number): readonly Slot[] {
  switch (layout) {
    case "single":
      return [{ ...still, item: 0 }];
    case "pair": {
      const scale = Math.min(1, (aspect * 0.86) / (box.width * 2.12));
      const x = box.width * scale * 0.53;
      return [{ ...still, item: 0, x: -x, yaw: 9, scale }, { ...still, item: 1, x, yaw: -9, scale }];
    }
    case "trio": {
      const scale = Math.min(1, (aspect * 0.9) / (box.width * 2.3));
      const x = box.width * scale * 0.82;
      return [
        { ...still, item: 0, z: 0.12, scale },
        { ...still, item: 1, x: -x, y: 0.02, z: -0.22, yaw: 16, scale: scale * 0.94 },
        { ...still, item: 2, x, y: 0.02, z: -0.22, yaw: -16, scale: scale * 0.94 },
      ];
    }
    case "stack":
      return Array.from({ length: Math.min(5, Math.max(3, count)) }, (_, item) => ({
        ...still, item, x: item * 0.05, y: item * 0.055, z: item * -0.2, scale: 0.86,
      }));
    case "wall": {
      // Wide enough to reach past the edges when it is turned.
      const columns = box.width > box.height ? 5 : 7;
      const scale = (aspect * 1.7) / columns / (box.width * 1.08);
      const width = box.width * scale * 1.08;
      const height = box.height * scale + width * 0.08;
      const rows = Math.min(9, Math.ceil(2.1 / height) | 1);
      const middle = Math.floor(columns / 2);
      const slots = Array.from({ length: columns * rows }, (_, index): Slot => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const odd = column % 2 !== middle % 2;
        return {
          ...still,
          item: index + row,
          x: (column - middle) * width,
          y: (Math.floor(rows / 2) - row + (odd ? 0.5 : 0)) * height,
          scale,
          travel: odd ? -0.16 : 0.16,
        };
      });
      // The one in the middle leads.
      const lead = Math.floor(rows / 2) * columns + middle;
      const first = slots[lead];
      return first === undefined ? slots : [{ ...first, item: 0 }, ...slots.filter((_, index) => index !== lead)];
    }
  }
}

/* -------------------------------------------------------------------------- */
/* From a shot to keyframes                                                    */
/* -------------------------------------------------------------------------- */

const facing: Pose = { yaw: 0, pitch: 0, roll: 0, zoom: 1, x: 0.5, y: 0.5 };
/** A focused part fills this much of the stage. */
const focusFill = 0.84;

function limitZoom(zoom: number): number {
  return Math.min(zoomRange.max, Math.max(zoomRange.min, zoom));
}

/** The pose that shows one part of the picture. Turned less than the shot, so it can be read. */
export function focusPose(focus: FocusArea, angles: Angles, subject: Subject, slot: Slot, box: Size, aspect: number): Pose {
  const { picture } = subject;
  const width = focus.width * picture.width * box.width * slot.scale;
  const height = focus.height * picture.height * box.height * slot.scale;
  const x = picture.x + (focus.x + focus.width / 2) * picture.width;
  const y = picture.y + (focus.y + focus.height / 2) * picture.height;
  return {
    yaw: angles.yaw * 0.4,
    pitch: angles.pitch * 0.4,
    roll: angles.roll * 0.3,
    zoom: limitZoom(Math.min((aspect * focusFill) / width, focusFill / height)),
    x: 0.5 + slot.x / box.width + (x - 0.5) * slot.scale,
    y: 0.5 - slot.y / box.height + (y - 0.5) * slot.scale,
  };
}

/** Letter height of a title, in stage heights. */
export function titleHeight(title: Pick<ShotTitle, "size">, aspect: number): number {
  return Math.min(0.082, 0.1 * aspect) * (title.size / 100);
}

/** Space between a title and the edge of the stage, in stage heights. */
export function titleMargin(aspect: number): number {
  return Math.min(0.08, 0.1 * aspect);
}

/** How far a title reaches into the stage from its edge, in stage heights. */
function titleReach(title: ShotTitle, aspect: number): number {
  const letters = titleHeight(title, aspect);
  const lines = Math.min(3, Math.max(1, Math.ceil((title.text.length * letters * 0.52) / (aspect * 0.86))));
  return titleMargin(aspect) + letters * (lines * 1.12 + (title.note === "" ? 0 : 0.75) + 0.45);
}

/** Moves the picture out of the way of a title above or below it. */
function besideTitle(title: ShotTitle | null, box: Size, aspect: number): { readonly zoom: number; readonly y: number } {
  if (title === null || title.place === "center" || (title.text === "" && title.note === "")) return { zoom: 1, y: 0 };
  const reach = titleReach(title, aspect);
  const free = 0.95 - reach;
  const zoom = Math.min(1, free / box.height);
  const down = Math.max(0, reach - (1 - box.height * zoom) / 2);
  const y = down / (box.height * zoom);
  return { zoom, y: title.place === "top" ? -y : y };
}

/** The camera waits, moves and settles in this shot. The other moves last the whole shot. */
export function hasTimedMove(shot: Shot): boolean {
  return shot.keys === null && (shot.focus !== null || shot.move === "rise");
}

/** When the main move of a shot begins and how long it takes, in shares of the shot. */
function moveShares(shot: Shot): { readonly start: number; readonly travel: number } {
  const [focused, back] = [shot.focus !== null, shot.focus !== null && shot.move === "pull"];
  if (shot.pace === "fixed") return { start: back ? 0.3 : focused ? 0.16 : 0, travel: Math.min(0.6, travelSeconds[shot.feel] / shot.seconds) };
  const start = Math.min(shot.moveStart ?? shot.seconds * (back ? 0.2 : focused ? 0.1 : 0), shot.seconds - shortestMove);
  const left = shot.seconds - start;
  return { start: start / shot.seconds, travel: Math.min(left, Math.max(shortestMove, shot.moveSeconds ?? left * 0.87)) / shot.seconds };
}

/** The same in seconds, after the limits of the shot. */
export function moveTiming(shot: Shot): { readonly moveStart: number; readonly moveSeconds: number } {
  const { start, travel } = moveShares(shot);
  return { moveStart: start * shot.seconds, moveSeconds: travel * shot.seconds };
}

/** A change to the timing of the move. A shot with the fixed pace keeps the half that isn't changed. */
export function retimeMove(shot: Shot, patch: Partial<Pick<Shot, "moveStart" | "moveSeconds">>): Partial<Shot> {
  if (shot.pace === "smooth") return patch;
  const { moveStart, moveSeconds } = moveTiming(shot);
  return { pace: "smooth", moveStart, moveSeconds: Math.max(shortestMove, moveSeconds), ...patch };
}

/** The smooth pace would change how this film moves. */
export function hasFixedPace(shots: readonly Shot[]): boolean {
  return shots.some((shot, index) => shot.pace === "fixed" && (hasTimedMove(shot) || (index > 0 && shot.join === "glide")));
}

/** The keyframes behind the simple controls of a shot. */
export function compileShot(shot: Shot, subject: Subject, aspect: number, size: number): readonly Keyframe[] {
  if (shot.keys !== null) return shot.keys;
  const box = subjectBox(subject.ratio, aspect, size);
  const { yaw, ...angle } = angleSettings[shot.angle];
  const lean = (pitch: number): number => (subject.stands === true ? fromAbove(pitch) : pitch);
  const pitch = lean(angle.pitch);
  const roll = subject.stands === true ? angle.roll * 0.4 : angle.roll;
  const base: Pose = { ...facing, yaw, pitch, roll };
  const room = besideTitle(shot.title, box, aspect);
  const keyframe = (at: number, pose: Pose, ease: MotionEase): Keyframe => ({ id: `${shot.id}-${String(at)}`, at, pose, ease, through: false });
  const key = (at: number, patch: Partial<Pose>, ease: MotionEase = "glide"): Keyframe => {
    const pose = { ...base, ...patch };
    return keyframe(at, { ...pose, zoom: limitZoom(pose.zoom * room.zoom), y: pose.y + room.y }, ease);
  };
  const { start, travel } = moveShares(shot);
  /** Waits, moves and settles without a stop in between. */
  const flow = (opening: Pose, ready: Pose, arrived: Pose, last: Pose): readonly Keyframe[] => {
    const ease = smoothEases[shot.feel];
    const end = start + travel;
    const settles = end < 0.995;
    return [
      keyframe(0, opening, "glide"),
      ...(start > 0.005 ? [{ ...keyframe(start, ready, "glide"), through: true }] : []),
      ...(settles ? [{ ...keyframe(end, arrived, ease), through: true }] : []),
      keyframe(1, last, settles ? "glide" : ease),
    ];
  };
  const low: Partial<Pose> = { pitch: lean(Math.min(80, angle.pitch + 34)), y: 0.36, zoom: 0.9 };
  const [slot] = layoutSlots(shot.layout, shot.media.length, box, aspect);

  if (shot.focus !== null && slot !== undefined) {
    const close = focusPose(shot.focus, base, subject, slot, box, aspect);
    const closer = { ...close, zoom: limitZoom(close.zoom * 1.05) };
    if (shot.pace === "smooth") {
      if (shot.move === "pull") return flow(closer, close, key(0, {}).pose, key(0, { zoom: 0.98 }).pose);
      const [from, ready] = shot.move === "rise" ? [low, { ...low, zoom: 0.94 }] : [{}, { zoom: 1.02 }];
      return flow(key(0, from).pose, key(0, ready).pose, close, closer);
    }
    if (shot.move === "pull") return [keyframe(0, closer, "glide"), keyframe(start, close, "glide"), key(start + travel, {}, shot.feel), key(1, { zoom: 0.98 })];
    const opening = shot.move === "rise" ? low : {};
    return [key(0, opening), key(start, shot.move === "rise" ? { ...low, zoom: 0.94 } : { zoom: 1.02 }), keyframe(start + travel, close, shot.feel), keyframe(1, closer, "glide")];
  }
  switch (shot.move) {
    case "still": return [key(0, {})];
    case "push": return [key(0, {}), key(1, { zoom: 1.22 })];
    case "pull": return [key(0, { zoom: 1.24 }), key(1, {})];
    case "orbit": return [key(0, { yaw: yaw - 16 }), key(1, { yaw: yaw + 16 })];
    case "sway": return [key(0, { yaw: yaw - 12 }), key(0.5, { yaw: yaw + 12 }), key(1, { yaw: yaw - 12 })];
    case "drift": return [key(0, { yaw: yaw - 5, x: 0.46, zoom: 1.04 }), key(1, { yaw: yaw + 5, x: 0.54, zoom: 1.1 })];
    case "rise":
      if (shot.pace === "smooth") return flow(key(0, low).pose, key(0, { ...low, zoom: 0.92 }).pose, key(0, {}).pose, key(0, { zoom: 1.05 }).pose);
      return [key(0, low), key(travel, {}, shot.feel), key(1, { zoom: 1.05 })];
  }
}

function mix(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}

export function mixPose(a: Pose, b: Pose, amount: number): Pose {
  // Even steps in scale look like an even speed.
  const zoom = Math.exp(mix(Math.log(a.zoom), Math.log(b.zoom), amount));
  // Follow the zoom, so the part in focus does not swing out of view on the way.
  const along = Math.abs(b.zoom - a.zoom) < 0.01 ? amount : (1 / a.zoom - 1 / zoom) / (1 / a.zoom - 1 / b.zoom);
  return {
    yaw: mix(a.yaw, b.yaw, amount),
    pitch: mix(a.pitch, b.pitch, amount),
    roll: mix(a.roll, b.roll, amount),
    zoom,
    x: mix(a.x, b.x, along),
    y: mix(a.y, b.y, along),
  };
}

export function sortKeys(keys: readonly Keyframe[]): readonly Keyframe[] {
  return [...keys].sort((a, b) => a.at - b.at);
}

/** The speed at which two stretches of a path meet: never more than twice the slower one, and none where it turns around. */
function meetingSpeed(before: number, after: number): number {
  return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
}

/** The pose as numbers that change evenly: the zoom as its logarithm. */
function channels({ yaw, pitch, roll, zoom, x, y }: Pose): readonly number[] {
  return [yaw, pitch, roll, Math.log(zoom), x, y];
}

/** How fast each channel changes on the straight way between two keyframes, per share of the shot. */
function speeds(a: Keyframe | undefined, b: Keyframe | undefined): readonly number[] | null {
  if (a === undefined || b === undefined || b.at <= a.at) return null;
  const from = channels(a.pose);
  return channels(b.pose).map((value, index) => (value - (from[index] ?? 0)) / (b.at - a.at));
}

/** The speed with which the camera passes a keyframe. */
function passing(key: Keyframe, before: readonly number[] | null, after: readonly number[] | null): readonly number[] | null {
  return !key.through || before === null || after === null ? null : before.map((value, index) => meetingSpeed(value, after[index] ?? 0));
}

/** `keys` must be sorted. Before the first and after the last the camera holds. */
export function poseAt(keys: readonly Keyframe[], progress: number): Pose {
  const next = keys.findIndex((key) => key.at > progress);
  const after = next < 0 ? undefined : keys[next];
  const before = next < 0 ? keys.at(-1) : keys[next - 1];
  if (before === undefined) return after?.pose ?? facing;
  if (after === undefined) return before.pose;
  const length = after.at - before.at;
  const p = (progress - before.at) / length;
  const pose = mixPose(before.pose, after.pose, motionEase(after.ease, p));
  const direct = speeds(before, after);
  const leaving = passing(before, speeds(keys[next - 2], before), direct);
  const arriving = passing(after, direct, speeds(after, keys[next + 1]));
  if (direct === null || (leaving === null && arriving === null)) return pose;
  // The ease stands still at both ends. These add speed there without moving the ends.
  const [setsOff, lands] = easeEnds[after.ease] ?? [0, 0];
  const extra = (index: number): number => {
    const even = direct[index] ?? 0;
    const first = leaving === null ? 0 : (leaving[index] ?? 0) - setsOff * even;
    const last = arriving === null ? 0 : (arriving[index] ?? 0) - lands * even;
    return length * (first * p * Math.pow(1 - p, 3) - last * Math.pow(p, 3) * (1 - p));
  };
  return {
    yaw: pose.yaw + extra(0),
    pitch: pose.pitch + extra(1),
    roll: pose.roll + extra(2),
    zoom: pose.zoom * Math.exp(extra(3)),
    x: pose.x + extra(4),
    y: pose.y + extra(5),
  };
}

/* -------------------------------------------------------------------------- */
/* One moment of the project                                                   */
/* -------------------------------------------------------------------------- */

/** A slow sway on top of every shot. It repeats exactly with the project, so a GIF loops without a jump. */
export function floating(pose: Pose, amount: number, time: number, total: number): Pose {
  if (amount <= 0 || total <= 0) return pose;
  const turns = Math.max(1, Math.round(total / 6));
  const phase = (time / total) * turns * Math.PI * 2;
  const strength = amount / 100 / Math.sqrt(pose.zoom);
  return {
    ...pose,
    yaw: pose.yaw + Math.sin(phase) * 3.2 * strength,
    pitch: pose.pitch + Math.sin(phase + 1.3) * 2.2 * strength,
    roll: pose.roll + Math.sin(phase + 2.4) * 0.7 * strength,
    y: pose.y + Math.sin(phase + 0.6) * 0.012 * strength,
  };
}

export function joinSeconds(shot: Shot, previous: Shot | undefined): number {
  if (previous === undefined || shot.join === "cut") return 0;
  const usual = shot.join === "dissolve" ? 0.6 : shot.pace === "smooth" ? 1.8 : 1.1;
  return Math.min(shot.joinLength ?? usual, longestJoin(shot, previous));
}

/** A join never takes more than half of either shot. */
export function longestJoin(shot: Shot, previous: Shot): number {
  return Math.min(shot.seconds, previous.seconds) / 2;
}

/** Two shots that show the same things can share one picture while the camera travels. */
export function sameContent(a: Shot, b: Shot): boolean {
  return a.layout === b.layout && a.media.length === b.media.length && a.media.every((id, index) => id === b.media[index]);
}

export type Layer = {
  readonly index: number;
  readonly shot: Shot;
  /** Seconds into the shot. It runs on past the end while the next one fades in. */
  readonly local: number;
  readonly pose: Pose;
  /** The layers of one moment add up to 1, so whatever they share does not flicker while they blend. */
  readonly opacity: number;
};

/** What to draw at `time`, from back to front. `keysOf` gives the sorted keyframes of a shot. */
export function layersAt(
  project: Pick<MotionProject, "float">,
  placed: readonly PlacedShot[],
  time: number,
  keysOf: (shot: Shot) => readonly Keyframe[],
): readonly Layer[] {
  const total = placed.at(-1)?.end ?? 0;
  const found = placed.findIndex((entry) => time < entry.end);
  const index = found < 0 ? placed.length - 1 : found;
  const entry = placed[index];
  if (entry === undefined) return [];
  const { shot } = entry;
  const local = Math.max(0, time - entry.start);
  const pose = poseAt(keysOf(shot), Math.min(1, local / shot.seconds));
  const float = (value: Pose): Pose => floating(value, project.float, time, total);
  const before = placed[index - 1];
  const join = joinSeconds(shot, before?.shot);
  if (before === undefined || local >= join) return [{ index, shot, local, pose: float(pose), opacity: 1 }];
  const amount = motionEase(shot.pace === "smooth" ? "glide" : "natural", local / join);
  const leaving = poseAt(keysOf(before.shot), 1);
  const shared = shot.join === "glide" ? mixPose(leaving, pose, amount) : null;
  const arriving: Layer = { index, shot, local, pose: float(shared ?? pose), opacity: amount };
  if (shared !== null && sameContent(before.shot, shot)) return [{ ...arriving, opacity: 1 }];
  return [
    { index: index - 1, shot: before.shot, local: before.shot.seconds + local, pose: float(shared ?? leaving), opacity: 1 - amount },
    arriving,
  ];
}

/** How far an item has come in: offset in stage heights, lean in degrees, and opacity. */
export function entranceAt(entrance: MotionEntrance, order: number, local: number): { readonly y: number; readonly pitch: number; readonly scale: number; readonly opacity: number } {
  const settled = { y: 0, pitch: 0, scale: 1, opacity: 1 };
  if (entrance === "none") return settled;
  const progress = Math.min(1, Math.max(0, (local - Math.min(order, 10) * 0.07) / 0.9));
  if (progress >= 1) return settled;
  const left = Math.pow(1 - progress, 4);
  const opacity = Math.min(1, progress * 3.5);
  return entrance === "rise"
    ? { y: -0.32 * left, pitch: 24 * left, scale: 1, opacity }
    : { y: 0, pitch: 0, scale: 1 - 0.14 * left, opacity };
}

/* -------------------------------------------------------------------------- */
/* Projection                                                                  */
/* -------------------------------------------------------------------------- */

/** Column by column, as the graphics card reads it. */
export type Matrix = readonly number[];

export function multiply(a: Matrix, b: Matrix): Matrix {
  const at = (matrix: Matrix, column: number, row: number): number => matrix[column * 4 + row] ?? 0;
  return Array.from({ length: 16 }, (_, index) => {
    const column = Math.floor(index / 4);
    const row = index % 4;
    return at(a, 0, row) * at(b, column, 0) + at(a, 1, row) * at(b, column, 1) + at(a, 2, row) * at(b, column, 2) + at(a, 3, row) * at(b, column, 3);
  });
}

export function translation(x: number, y: number, z: number): Matrix {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
}

export function scaling(value: number): Matrix {
  return [value, 0, 0, 0, 0, value, 0, 0, 0, 0, value, 0, 0, 0, 0, 1];
}

export function rotation({ yaw, pitch, roll }: Angles): Matrix {
  const radians = Math.PI / 180;
  const [sy, cy] = [Math.sin(yaw * radians), Math.cos(yaw * radians)];
  const [sx, cx] = [Math.sin(-pitch * radians), Math.cos(-pitch * radians)];
  const [sz, cz] = [Math.sin(roll * radians), Math.cos(roll * radians)];
  const turn = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1];
  const lean = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1];
  const twist = [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  return multiply(twist, multiply(lean, turn));
}

export type Camera = { readonly view: Matrix; readonly projection: Matrix; readonly distance: number };

/** `box` is the size of the first item, which the pose's x and y refer to. */
export function cameraFor(pose: Pose, box: Size, aspect: number): Camera {
  // Half of a zoom is a longer lens and half is moving closer: moving alone would bend the picture.
  const lens = Math.sqrt(pose.zoom);
  const base = 2.3 * Math.max(1, aspect);
  const distance = base / lens;
  const near = 0.05;
  const far = distance + 12;
  const focal = 2 * base * lens;
  const target = translation(-(pose.x - 0.5) * box.width, (pose.y - 0.5) * box.height, 0);
  return {
    view: multiply(translation(0, 0, -distance), multiply(rotation(pose), target)),
    projection: [focal / aspect, 0, 0, 0, 0, focal, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0],
    distance,
  };
}

/** Clip-space x, y and w of a point. */
export function project(matrix: Matrix, x: number, y: number, z: number): { readonly x: number; readonly y: number; readonly w: number } {
  const row = (index: number): number => (matrix[index] ?? 0) * x + (matrix[index + 4] ?? 0) * y + (matrix[index + 8] ?? 0) * z + (matrix[index + 12] ?? 0);
  return { x: row(0), y: row(1), w: row(3) };
}

/* -------------------------------------------------------------------------- */
/* Sharpness                                                                   */
/* -------------------------------------------------------------------------- */

/** Pixels of the picture for each pixel of the export at the closest point of a shot. Below about 0.6 it looks soft. */
export function sharpnessOf(keys: readonly Keyframe[], picture: Size, subject: Subject, slot: Slot, box: Size, outputHeight: number): number {
  const zoom = Math.max(...keys.map((key) => key.pose.zoom));
  return picture.height / (subject.picture.height * box.height * slot.scale * zoom * outputHeight);
}

export const softBelow = 0.6;
