import { animatedBackground, backgroundPalettes, type AnimatedBackgroundId } from "./animatedBackgrounds";
import { defaultDeviceSettings } from "./deviceSettings";
import { defaultTitle, newId, newShot, type MotionAspect, type MotionMedia, type MotionProject, type MotionStyle, type Shot } from "./motionProject";
import type { BackgroundSelection } from "./showcase";
import { defaultVideoScene, type VideoScene } from "./videoScene";

/*
 * Starting points. A template only fills in a project, so everything in it can
 * be changed afterwards.
 */

export type MotionTemplate = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly aspect: MotionAspect;
  /** How many pictures or videos make the most of it. One is always enough. */
  readonly media: number;
  /** Ends where it began, so a GIF repeats without a jump. */
  readonly loops: boolean;
  readonly device: string | null;
  readonly background: BackgroundSelection;
  readonly settings: Partial<Pick<MotionProject, "size" | "float" | "motionBlur" | "depth" | "shine">>;
  /** `media` holds at least one id. */
  readonly shots: (media: readonly [string, ...string[]]) => readonly Shot[];
};

function backdrop(id: AnimatedBackgroundId, palette?: string): BackgroundSelection {
  const background = animatedBackground(id);
  return { ...background, colors: backgroundPalettes.find((entry) => entry.id === palette)?.colors ?? background.colors, speed: 60 };
}

const dusk = backdrop("mesh");
const graphite = backdrop("silk");
const pearl = backdrop("silk", "pearl");
const paper: BackgroundSelection = { kind: "preset", id: "paper" };

/** The upper middle of a picture, where a page usually says what it is. */
const headline = { x: 0.08, y: 0.06, width: 0.5, height: 0.34 };
const detail = { x: 0.5, y: 0.45, width: 0.42, height: 0.4 };

function at(media: readonly [string, ...string[]], index: number): string {
  return media[index % media.length] ?? media[0];
}

export const motionTemplates: readonly MotionTemplate[] = [
  {
    id: "spotlight", name: "Feature spotlight", description: "Opens on the whole screen, then moves in on one part.",
    aspect: "16:9", media: 1, loops: false, device: null, background: dusk, settings: { shine: 30 },
    shots: (media) => [
      newShot(media.slice(0, 1), { seconds: 5, angle: "left", move: "push", focus: headline }),
      newShot(media.slice(0, 1), { seconds: 3, angle: "right", move: "push", focus: detail, join: "glide" }),
      newShot(media.slice(0, 1), { seconds: 2.5, angle: "front", move: "still", join: "glide" }),
    ],
  },
  {
    id: "reveal", name: "Hero reveal", description: "Rises from the table to face the viewer.",
    aspect: "16:9", media: 1, loops: false, device: "laptop", background: graphite, settings: { float: 30, shine: 40, size: 80 },
    shots: (media) => [
      newShot(media.slice(0, 1), { seconds: 4, angle: "front", move: "rise", feel: "calm", title: { ...defaultTitle, text: "Say what’s new", place: "top" } }),
      newShot(media.slice(0, 1), { seconds: 3.5, angle: "hero", move: "orbit", join: "glide" }),
    ],
  },
  {
    id: "film", name: "Product film", description: "Four camera angles, cut like a trailer.",
    aspect: "1:1", media: 3, loops: false, device: null, background: backdrop("horizon"), settings: { depth: 45, motionBlur: 55, shine: 40, size: 86 },
    shots: (media) => [
      newShot([at(media, 0)], { seconds: 3, angle: "isometric", move: "drift" }),
      newShot([at(media, 1)], { seconds: 2.5, angle: "low", move: "push", feel: "snappy", focus: headline }),
      newShot([at(media, 2)], { seconds: 2.5, angle: "side", move: "orbit" }),
      newShot([at(media, 0)], { seconds: 3.5, angle: "front", move: "pull", join: "dissolve", title: { ...defaultTitle, text: "Your product", place: "bottom" } }),
    ],
  },
  {
    id: "story", name: "Vertical story", description: "A phone and one short line per screen.",
    aspect: "9:16", media: 3, loops: false, device: "phone", background: backdrop("rays"), settings: { size: 68, shine: 30 },
    shots: (media) => ["One tap away", "Made to be quick", "Try it today"].map((text, index) => newShot([at(media, index)], {
      seconds: 3, angle: index % 2 === 0 ? "left" : "right", move: index === 0 ? "rise" : "drift", join: index === 0 ? "cut" : "glide",
      title: { ...defaultTitle, text, place: "top", motion: "words" },
    })),
  },
  {
    id: "orbit", name: "Slow orbit", description: "Turns there and back without a seam. Made for GIFs.",
    aspect: "1:1", media: 1, loops: true, device: "phone", background: pearl, settings: { size: 84, float: 0, shine: 50 },
    shots: (media) => [newShot(media.slice(0, 1), { seconds: 5, angle: "front", move: "sway" })],
  },
  {
    id: "trio", name: "Floating trio", description: "Three screens side by side, one in front.",
    aspect: "16:9", media: 3, loops: false, device: "phone", background: backdrop("liquid"), settings: { size: 82, float: 45, depth: 30 },
    shots: (media) => [newShot([at(media, 0), at(media, 1), at(media, 2)], { seconds: 5, layout: "trio", angle: "front", move: "drift", entrance: "rise" })],
  },
  {
    id: "wall", name: "Tilted wall", description: "Your screens as moving columns, seen at an angle.",
    aspect: "16:9", media: 6, loops: false, device: null, background: graphite, settings: { depth: 40, float: 0 },
    shots: (media) => [newShot(media.slice(0, 12), { seconds: 6, layout: "wall", angle: "isometric", move: "drift", title: { ...defaultTitle, text: "Everything in one place", place: "center", motion: "words" } })],
  },
  {
    id: "compare", name: "Before and after", description: "Two versions next to each other, then the new one.",
    aspect: "1:1", media: 2, loops: false, device: null, background: paper, settings: { size: 78 },
    shots: (media) => [
      newShot([at(media, 0), at(media, 1)], { seconds: 3, layout: "pair", angle: "front", move: "push", entrance: "pop", title: { ...defaultTitle, text: "Before and after", place: "top", color: "#1b1d22" } }),
      newShot([at(media, 1)], { seconds: 3.5, angle: "left", move: "push", focus: headline, join: "glide" }),
    ],
  },
  {
    id: "deck", name: "Card stack", description: "Screens stacked in depth, with a gentle turn.",
    aspect: "4:5", media: 3, loops: false, device: null, background: backdrop("aurora"), settings: { size: 82, depth: 35 },
    shots: (media) => [newShot(media.slice(0, 5), { seconds: 4.5, layout: "stack", angle: "hero", move: "orbit", entrance: "rise" })],
  },
  {
    id: "blank", name: "Blank", description: "One shot, facing the front.",
    aspect: "16:9", media: 1, loops: false, device: null, background: dusk, settings: {},
    shots: (media) => [newShot(media.slice(0, 1), { move: "still" })],
  },
];

/** Studio's defaults without the parts that only make sense for a flat recording. */
export function motionLook(style: MotionStyle | null, template: MotionTemplate | null): VideoScene {
  const look = defaultVideoScene(1);
  if (style !== null) return { ...look, scene: { ...style.scene, backgroundEnabled: true }, frame: style.frame, zoom: { ...look.zoom, enabled: false } };
  const device = template?.device ?? null;
  return {
    ...look,
    scene: { ...look.scene, background: template?.background ?? dusk },
    frame: { ...look.frame, frameEnabled: true, device: device === null ? null : { ...defaultDeviceSettings, id: device } },
    zoom: { ...look.zoom, enabled: false },
  };
}

export function newMotionProject(options: {
  readonly template: MotionTemplate;
  readonly media: readonly [MotionMedia, ...MotionMedia[]];
  /** Styling that comes along from Studio; the template's own look is used without it. */
  readonly style?: MotionStyle | null;
  readonly origin?: MotionProject["origin"];
  readonly name?: string;
}): MotionProject {
  const { template, media, style = null, origin = null } = options;
  const [first, ...others] = media;
  return {
    version: 1,
    id: newId(),
    name: (options.name ?? template.name).slice(0, 80),
    updatedAt: 0,
    revision: 0,
    aspect: template.aspect,
    fps: 60,
    uhd: false,
    look: motionLook(style, template),
    model: null,
    media: [...media],
    shots: [...template.shots([first.id, ...others.map((item) => item.id)])],
    size: 74,
    float: 25,
    motionBlur: 35,
    depth: 0,
    shine: 20,
    ...template.settings,
    origin,
  };
}
