import { z } from "zod";
import { isUsableQuad } from "./quad";

/*
 * A mockup image the user brought, and where its screen is. Only the path is
 * kept; the file stays where it is and is never changed.
 */

/** How far a corner may lie outside the image, for a screen cut off by its edge. */
export const cornerOverhang = 0.05;

const corner = z.object({ x: z.number().min(-cornerOverhang).max(1 + cornerOverhang), y: z.number().min(-cornerOverhang).max(1 + cornerOverhang) });
const share = z.number().min(0).max(100);

export const mockupSettingsSchema = z.object({
  path: z.string().min(1),
  /** The download this image came from, or null for the user's own. */
  pack: z.string().nullable().default(null),
  name: z.string(),
  width: z.number().positive(),
  height: z.number().positive(),
  /** Top left, top right, bottom right, bottom left of the screen, as shares of the image. */
  corners: z.tuple([corner, corner, corner, corner]).refine(isUsableQuad),
  /** Whether the picture lies on the mockup or shows through a hole in it. */
  layer: z.enum(["over", "under"]),
  /** Percent of the screen's short side. */
  radius: z.number().min(0).max(50),
  /** Fill the screen and cut the rest, show everything with bars, or stretch to the screen. */
  fit: z.enum(["fill", "fit", "stretch"]),
  focusX: share,
  focusY: share,
});

export type MockupSettings = z.infer<typeof mockupSettingsSchema>;
export type MockupFit = MockupSettings["fit"];

export const mockupLibraryStorageKey = "capkit.studio.mockups.v1";
/** Older entries drop off the end. */
export const mockupLibraryLimit = 24;

/** One damaged entry never hides the rest. */
export function readMockupLibrary(raw: string | null): readonly MockupSettings[] {
  if (raw === null) return [];
  try {
    const entries = z.array(z.unknown()).safeParse(JSON.parse(raw) as unknown);
    if (!entries.success) return [];
    return entries.data.flatMap((entry) => {
      const parsed = mockupSettingsSchema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

/** A mockup already in the list is updated in place, so tiles don't move while it is edited. */
export function withMockup(library: readonly MockupSettings[], mockup: MockupSettings): readonly MockupSettings[] {
  return library.some((entry) => entry.path === mockup.path)
    ? library.map((entry) => entry.path === mockup.path ? mockup : entry)
    : [mockup, ...library].slice(0, mockupLibraryLimit);
}
