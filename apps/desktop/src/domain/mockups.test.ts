import { describe, expect, it } from "vitest";
import { mockupCrop, mockupLayout, newMockup, replaceMockup } from "./mockups";
import { mockupLibraryLimit, mockupSettingsSchema, readMockupLibrary, withMockup, type MockupSettings } from "./mockupSettings";
import { defaultFrameSettings, frameForLook, frameSettingsSchema, hasOwnFrame, shownDevice, shownMockup } from "./showcase";
import { defaultDeviceSettings } from "./deviceSettings";

const file = { path: "C:\\art\\desk.png", name: "desk.png", width: 2000, height: 1000 };
const mockup: MockupSettings = {
  ...newMockup(file, { corners: [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.75, y: 0.75 }, { x: 0.25, y: 0.75 }], radius: 4 }),
};
const outer = { x: 100, y: 50, width: 1000, height: 500 };

describe("mockup layout", () => {
  it("fills the screen and starts at the top of a tall picture", () => {
    const layout = mockupLayout(mockup, { width: 500, height: 1000 }, outer);
    expect(layout.quad[0]).toEqual({ x: 350, y: 175 });
    expect(layout.screen).toEqual({ width: 500, height: 250 });
    expect(layout.picture).toEqual({ x: 0, y: 0, width: 500, height: 1000 });
    expect(layout.radius).toBeCloseTo(10);
  });

  it("shows the whole picture", () => {
    const { picture } = mockupLayout({ ...mockup, fit: "fit" }, { width: 500, height: 1000 }, outer);
    expect(picture).toEqual({ x: 187.5, y: 0, width: 125, height: 250 });
  });

  it("stretches the whole picture over the screen without cutting it", () => {
    const { screen, picture } = mockupLayout({ ...mockup, fit: "stretch" }, { width: 500, height: 1000 }, outer);
    expect(screen.width / screen.height).toBeCloseTo(0.5);
    expect(picture.width).toBeCloseTo(screen.width);
    expect(picture.height).toBeCloseTo(screen.height);
  });

  it("measures the cut on the mockup's own pixels", () => {
    expect(mockupCrop(mockup, { width: 1000, height: 1000 })).toEqual({ share: 0.5, axis: "y" });
  });
});

describe("new and replaced mockups", () => {
  it("lies on top until corners are placed when there is no hole", () => {
    expect(newMockup(file, null).layer).toBe("over");
    expect(mockup.layer).toBe("under");
    expect(mockupSettingsSchema.safeParse(newMockup(file, null)).success).toBe(true);
  });

  it("keeps the corners for a file of the same shape only", () => {
    const same = replaceMockup(mockup, newMockup({ path: "D:\\desk@2x.png", name: "desk@2x.png", width: 4000, height: 2000 }, null));
    expect(same).toMatchObject({ path: "D:\\desk@2x.png", width: 4000, corners: mockup.corners, layer: "under" });
    const other = newMockup({ path: "D:\\phone.png", name: "phone.png", width: 800, height: 2000 }, null);
    expect(replaceMockup(mockup, other)).toEqual(other);
  });
});

describe("mockup library", () => {
  it("skips damaged entries and unreadable storage", () => {
    expect(readMockupLibrary(JSON.stringify([mockup, { path: 3 }, null]))).toEqual([mockup]);
    expect(readMockupLibrary("{")).toEqual([]);
    expect(readMockupLibrary("{}")).toEqual([]);
    expect(readMockupLibrary(null)).toEqual([]);
  });

  it("updates in place, adds first and stays short", () => {
    const other = { ...mockup, path: "b" };
    expect(withMockup([other, mockup], { ...mockup, radius: 9 }).map((entry) => entry.radius)).toEqual([4, 9]);
    const many = Array.from({ length: mockupLibraryLimit }, (_, index) => ({ ...mockup, path: String(index) }));
    const next = withMockup(many, mockup);
    expect(next).toHaveLength(mockupLibraryLimit);
    expect(next[0]).toEqual(mockup);
  });
});

describe("frame settings with a mockup", () => {
  it("opens projects saved before mockups, and drops a damaged one", () => {
    const old: Record<string, unknown> = { ...defaultFrameSettings };
    delete old.mockup;
    expect(frameSettingsSchema.parse(old).mockup).toBeNull();
    const crossed = { ...mockup, corners: [mockup.corners[0], mockup.corners[2], mockup.corners[1], mockup.corners[3]] };
    expect(frameSettingsSchema.parse({ ...defaultFrameSettings, mockup: crossed }).mockup).toBeNull();
    expect(frameSettingsSchema.parse({ ...defaultFrameSettings, mockup }).mockup).toEqual(mockup);
  });

  it("shows one frame at a time and none when frames are off", () => {
    const frame = { ...defaultFrameSettings, frameEnabled: true, mockup, device: defaultDeviceSettings };
    expect(shownMockup(frame)).toEqual(mockup);
    expect(shownDevice(frame)).toBeNull();
    expect(hasOwnFrame(frame)).toBe(true);
    expect(shownMockup({ ...frame, frameEnabled: false })).toBeNull();
    expect(frameForLook(frame, { frame: {} } as Parameters<typeof frameForLook>[1]).mockup).toBeNull();
  });
});
