import { describe, expect, it } from "vitest";
import service from "../../src-tauri/src/services/packs.rs?raw";
import { mockupPhotos, photoMockup } from "./mockupPacks";
import { mockupSettingsSchema } from "./mockupSettings";

const numbers = (text: string | undefined): number[] => (text?.match(/\d+/g) ?? []).map(Number);

describe("mockup photos", () => {
  it("are the photos the download service offers, cropped the same way", () => {
    const offered = [...service.matchAll(/photo!\(\s*"([^"]+)",\s*"[^"]+",\s*\(([^)]+)\),\s*\[([^\]]+)\]/g)]
      .map(([, id, size, crop]) => ({ id, size: numbers(size), crop: numbers(crop) }));
    expect(offered).toEqual(mockupPhotos.map((photo) => ({ id: photo.id, size: [photo.source.width, photo.source.height], crop: [...photo.crop] })));
  });

  it.each(mockupPhotos)("$name has its whole screen inside the part that is kept", (photo) => {
    const mockup = photoMockup(photo, "C:/packs/photo.jpg");
    expect(mockupSettingsSchema.parse(mockup)).toEqual(mockup);
    expect(mockup).toMatchObject({ path: "C:/packs/photo.jpg", pack: photo.id, layer: "over" });
    expect(Math.max(mockup.width, mockup.height)).toBeLessThanOrEqual(2400);
    for (const { x, y } of mockup.corners) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(1);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(1);
    }
  });
});
