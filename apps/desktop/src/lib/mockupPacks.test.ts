import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cancelPack, downloadPack, packState, removePack, resetMockupPacks, usePacks } from "./mockupPacks";
import type { PackItem, PackProgress } from "./tauri";

const tauri = vi.hoisted(() => ({
  listStudioPacks: vi.fn<() => Promise<readonly PackItem[]>>(),
  downloadStudioPack: vi.fn<(id: string) => Promise<PackItem>>(),
  cancelStudioPack: vi.fn<(id: string) => Promise<void>>(),
  removeStudioPack: vi.fn<(id: string) => Promise<PackItem>>(),
  listenForPackProgress: vi.fn<(handler: (progress: PackProgress) => void) => Promise<() => void>>(),
  describeInvokeError: (error: unknown): string => String(error),
}));
vi.mock("./tauri", () => tauri);
const mockups = vi.hoisted(() => ({ recheckMockup: vi.fn<(path: string) => void>() }));
vi.mock("./mockupLibrary", () => mockups);

const unlisten = vi.fn();
let progress: (value: PackProgress) => void = () => undefined;

beforeEach(() => {
  resetMockupPacks();
  unlisten.mockClear();
  mockups.recheckMockup.mockClear();
  tauri.listStudioPacks.mockReset().mockResolvedValue([{ id: "a", path: null }, { id: "b", path: "C:/packs/b.jpg" }]);
  tauri.downloadStudioPack.mockReset().mockImplementation((id) => Promise.resolve({ id, path: `C:/packs/${id}.jpg` }));
  tauri.cancelStudioPack.mockReset().mockResolvedValue();
  tauri.removeStudioPack.mockReset().mockImplementation((id) => Promise.resolve({ id, path: null }));
  tauri.listenForPackProgress.mockReset().mockImplementation((handler) => { progress = handler; return Promise.resolve(unlisten); });
});

describe("optional downloads", () => {
  it("knows what is already on this computer, asking once", async () => {
    const { result } = renderHook(() => usePacks());
    renderHook(() => usePacks());
    await waitFor(() => { expect(packState(result.current, "b").path).toBe("C:/packs/b.jpg"); });
    expect(packState(result.current, "a").path).toBeNull();
    expect(tauri.listStudioPacks).toHaveBeenCalledTimes(1);
  });

  it("follows a download, ignores other files' progress and downloads once", async () => {
    let finish: (item: PackItem) => void = () => undefined;
    tauri.downloadStudioPack.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => usePacks());
    let done: Promise<string | null> = Promise.resolve(null);
    await act(async () => { done = downloadPack("a"); await expect(downloadPack("a")).resolves.toBeNull(); });
    act(() => { progress({ id: "b", percent: 80 }); progress({ id: "a", percent: 40 }); });
    expect(packState(result.current, "a").percent).toBe(40);
    await act(async () => { finish({ id: "a", path: "C:/packs/a.jpg" }); await expect(done).resolves.toBe("C:/packs/a.jpg"); });
    expect(packState(result.current, "a")).toEqual({ path: "C:/packs/a.jpg", percent: null, error: null });
    expect(tauri.downloadStudioPack).toHaveBeenCalledTimes(1);
    expect(mockups.recheckMockup).toHaveBeenCalledWith("C:/packs/a.jpg");
    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  it("says why a download failed, and forgets it on the next try", async () => {
    tauri.downloadStudioPack.mockRejectedValueOnce("No connection");
    const { result } = renderHook(() => usePacks());
    await act(async () => { await expect(downloadPack("a")).resolves.toBeNull(); });
    expect(packState(result.current, "a")).toEqual({ path: null, percent: null, error: "No connection" });
    await act(async () => { await expect(downloadPack("a")).resolves.toBe("C:/packs/a.jpg"); });
    expect(packState(result.current, "a").error).toBeNull();
  });

  it("treats a cancelled download as no error", async () => {
    let fail: (error: unknown) => void = () => undefined;
    tauri.downloadStudioPack.mockReturnValue(new Promise((_resolve, reject) => { fail = reject; }));
    const { result } = renderHook(() => usePacks());
    let done: Promise<string | null> = Promise.resolve(null);
    await act(async () => { done = downloadPack("a"); await Promise.resolve(); await Promise.resolve(); });
    cancelPack("a");
    expect(tauri.cancelStudioPack).toHaveBeenCalledWith("a");
    await act(async () => { fail("The download was cancelled"); await expect(done).resolves.toBeNull(); });
    expect(packState(result.current, "a")).toEqual({ path: null, percent: null, error: null });
  });

  it("never starts a download that was cancelled straight away", async () => {
    const done = downloadPack("a");
    cancelPack("a");
    await expect(done).resolves.toBeNull();
    expect(tauri.downloadStudioPack).not.toHaveBeenCalled();
  });

  it("removes a download and has designs look for the file again", async () => {
    const { result } = renderHook(() => usePacks());
    await waitFor(() => { expect(packState(result.current, "b").path).not.toBeNull(); });
    await act(async () => { await expect(removePack("b")).resolves.toBe(true); });
    expect(packState(result.current, "b").path).toBeNull();
    expect(mockups.recheckMockup).toHaveBeenCalledWith("C:/packs/b.jpg");
  });
});
