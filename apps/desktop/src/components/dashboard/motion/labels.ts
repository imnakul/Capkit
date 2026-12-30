import type { ModelFinish, MotionEase, MotionEntrance, MotionFeel, MotionJoin, MotionLayout, MotionMove, ShotTitle } from "../../../domain/motionProject";

export const moveLabels: Record<MotionMove, { readonly label: string; readonly hint: string }> = {
  still: { label: "Still", hint: "Holds the angle" },
  push: { label: "Push in", hint: "Moves closer" },
  pull: { label: "Pull back", hint: "Starts close and shows the whole" },
  orbit: { label: "Orbit", hint: "Travels around it" },
  sway: { label: "Sway", hint: "There and back, made for loops" },
  drift: { label: "Drift", hint: "Glides past slowly" },
  rise: { label: "Rise", hint: "Stands up from the table" },
};

export const feelLabels: Record<MotionFeel, string> = { calm: "Calm", natural: "Natural", snappy: "Snappy" };

export const easeLabels: Record<MotionEase, string> = { steady: "Steady", glide: "Glide", soft: "Soft", swift: "Swift", calm: "Calm", natural: "Natural", snappy: "Snappy" };

export const joinLabels: Record<MotionJoin, string> = { cut: "Cut", dissolve: "Dissolve", glide: "Glide" };

export const entranceLabels: Record<MotionEntrance, string> = { none: "None", rise: "Rise", pop: "Pop" };

export const layoutLabels: Record<MotionLayout, string> = { single: "One", pair: "Pair", trio: "Trio", stack: "Stack", wall: "Wall" };

export const placeLabels: Record<ShotTitle["place"], string> = { top: "Top", center: "Middle", bottom: "Bottom" };

export const titleMotionLabels: Record<ShotTitle["motion"], string> = { rise: "Rise", words: "Word by word", type: "Typed", fade: "Fade" };

export const finishLabels: Record<ModelFinish, string> = { graphite: "Graphite", silver: "Silver", sand: "Sand", blue: "Blue" };

export function options<T extends string>(labels: Readonly<Record<T, string>>, ids: readonly T[]): { value: T; label: string }[] {
  return ids.map((value) => ({ value, label: labels[value] }));
}
