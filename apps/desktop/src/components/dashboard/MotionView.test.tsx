import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listMotionProjects, newShot, saveMotionProject, type MotionMedia, type MotionProject } from "../../domain/motionProject";
import { motionTemplates, newMotionProject } from "../../domain/motionTemplates";
import type { ExportFormat } from "../../lib/videoExport";
import type { MotionSeed } from "../../lib/motionMedia";
import { MotionView } from "./MotionView";

const image = (id: string): MotionMedia => ({ kind: "image", id, path: `C:/${id}.png`, name: `${id}.png`, width: 1600, height: 1000, edits: null });

type Callbacks = { readonly onReady: () => void; readonly onMissing: (id: string) => void };
type ExportOptions = { readonly destination: string; readonly format: ExportFormat; readonly signal: AbortSignal; readonly project: MotionProject };
const mocks = vi.hoisted(() => ({
  pick: vi.fn<(multiple?: boolean) => Promise<readonly unknown[]>>(),
  confirm: vi.fn<() => Promise<boolean>>(),
  save: vi.fn<() => Promise<string | null>>(),
  exportMotion: vi.fn<(options: unknown) => Promise<unknown>>(),
  gone: new Set<string>(),
  effects: true,
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ confirm: mocks.confirm, save: mocks.save }));
vi.mock("../../lib/tauri", () => ({
  describeInvokeError: (error: unknown, fallback: string): string => error instanceof Error ? error.message : fallback,
  importMediaFiles: (): Promise<readonly never[]> => Promise.resolve([]),
  listStudioPacks: (): Promise<readonly never[]> => Promise.resolve([]),
}));
vi.mock("../../lib/recordingTauri", () => ({ recordingSrc: (path: string): string => path }));
vi.mock("../../lib/motionMedia", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/motionMedia")>(),
  pickMotionMedia: mocks.pick,
  reopenMedia: (): Promise<void> => Promise.resolve(),
}));
vi.mock("../../lib/motionExport", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/motionExport")>(),
  exportMotion: mocks.exportMotion,
}));
vi.mock("../../lib/videoExport", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../lib/videoExport")>(),
  canEncodeVideo: (): Promise<boolean> => Promise.resolve(true),
}));
// jsdom has no canvas or graphics card.
vi.mock("../../lib/motionRenderer", () => ({
  MotionRenderer: class {
    readonly effectsAvailable = mocks.effects;
    constructor(private readonly callbacks: Callbacks) {}
    retry(): void { for (const id of mocks.gone) this.callbacks.onMissing(id); }
    render(): boolean { return false; }
    paintMedia(): boolean { return true; }
    close(): void { /* Nothing was opened. */ }
  },
}));

function Harness({ seed: first = null }: { seed?: MotionSeed | null }): React.JSX.Element {
  const [openId, setOpenId] = useState<string | null>(null);
  const [seed, setSeed] = useState(first);
  return <MotionView openId={openId} seed={seed} onOpen={setOpenId} onSeedUsed={() => setSeed(null)} />;
}

const click = (name: string | RegExp): void => { fireEvent.click(screen.getByRole("button", { name })); };
const seed = (patch: Partial<MotionSeed> = {}): MotionSeed => ({ id: "s", name: "a.png", media: [image("a"), image("b")], style: null, origin: null, shots: null, ...patch });
const shotCount = (): number => screen.getAllByRole("button", { name: /^Select shot/ }).length;

function storeFilm(name: string, patch: Partial<MotionProject> = {}): MotionProject {
  const [template] = motionTemplates;
  if (template === undefined) throw new Error("No templates");
  return saveMotionProject(window.localStorage, { ...newMotionProject({ template, media: [image("a")], name }), ...patch }, Date.now());
}

beforeEach(() => {
  window.localStorage.clear();
  mocks.gone.clear();
  mocks.effects = true;
  mocks.pick.mockReset().mockResolvedValue([]);
  mocks.confirm.mockReset().mockResolvedValue(true);
  mocks.save.mockReset().mockResolvedValue("C:/out/film.mp4");
  mocks.exportMotion.mockReset().mockResolvedValue({ dimensions: { width: 1920, height: 1080 }, size: 2_000_000 });
});
afterEach(() => cleanup());

describe("Motion home", () => {
  it("lets a template ask for pictures first, and stays when none are chosen", async () => {
    render(<Harness />);
    expect(screen.getAllByRole("button", { name: /\. / })).toHaveLength(motionTemplates.length);

    click(/^Feature spotlight/);
    await waitFor(() => expect(mocks.pick).toHaveBeenCalledOnce());
    expect(screen.getByRole("heading", { name: "Templates" })).toBeVisible();

    mocks.pick.mockResolvedValue([image("a")]);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Feature spotlight/ })).toBeEnabled());
    click(/^Feature spotlight/);
    expect(await screen.findByRole("main", { name: "Motion preview" })).toBeVisible();
  });

  it("says why files could not be opened", async () => {
    mocks.pick.mockRejectedValue(new Error("This video uses a format CapKit cannot read."));
    render(<Harness />);
    click("Add pictures or videos");
    expect(await screen.findByText("This video uses a format CapKit cannot read.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Add pictures or videos" })).toBeEnabled();
  });

  it("offers the shots of a Studio edit until one of its files is taken out", async () => {
    const shots = [newShot(["a"], { seconds: 2 }), newShot(["b"], { seconds: 3 }), newShot(["a"], { seconds: 1 })];
    render(<Harness seed={seed({ shots })} />);
    expect(screen.getByRole("button", { name: "Your Studio edit, 3 shots" })).toBeVisible();
    click("Remove b.png");
    expect(screen.queryByRole("button", { name: /Studio edit/ })).toBeNull();
    cleanup();

    render(<Harness seed={seed({ shots })} />);
    click("Your Studio edit, 3 shots");
    await screen.findByRole("main", { name: "Motion preview" });
    expect(shotCount()).toBe(3);
  });

  it("opens, and deletes only after asking", async () => {
    storeFilm("Launch");
    render(<Harness />);
    mocks.confirm.mockResolvedValueOnce(false);
    click("Delete Launch");
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
    expect(listMotionProjects(window.localStorage)).toHaveLength(1);

    click("Open Launch");
    expect(screen.getByRole("textbox", { name: "Name of this film" })).toHaveValue("Launch");
    click("Back to all films");
    click("Delete Launch");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Open Launch" })).toBeNull());
    expect(listMotionProjects(window.localStorage)).toHaveLength(0);
  });
});

describe("Motion editor", () => {
  async function open(patch: Partial<MotionProject> = {}): Promise<MotionProject> {
    const film = storeFilm("Launch", patch);
    render(<Harness />);
    click("Open Launch");
    await waitFor(() => expect(screen.getByRole("button", { name: "Export as MP4" })).toBeEnabled());
    return film;
  }

  it("adds, moves and deletes shots, and undoes each step", async () => {
    await open({ shots: [newShot(["a"], { seconds: 2 }), newShot(["a"], { seconds: 3 })] });
    expect(screen.getByRole("button", { name: "Move shot earlier" })).toBeDisabled();
    click("Duplicate");
    expect(shotCount()).toBe(3);
    expect(screen.getByRole("button", { name: "Select shot 2" })).toHaveAttribute("aria-pressed", "true");
    click("Move shot later");
    expect(screen.getByRole("button", { name: "Select shot 3" })).toHaveAttribute("aria-pressed", "true");
    click("Delete shot");
    click("Delete shot");
    expect(shotCount()).toBe(1);
    expect(screen.getByRole("button", { name: "Delete shot" })).toBeDisabled();

    for (let step = 0; step < 4; step += 1) fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(shotCount()).toBe(2);
    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(shotCount()).toBe(3);
  });

  it("saves the last edit when the film is closed", async () => {
    await open();
    fireEvent.change(screen.getByRole("textbox", { name: "Name of this film" }), { target: { value: "Big launch" } });
    click("Back to all films");
    expect(screen.getByRole("button", { name: "Open Big launch" })).toBeVisible();
  });

  it("goes from simple controls to keyframes and back", async () => {
    await open({ shots: [newShot(["a"], { seconds: 4 })] });
    const timeline = within(screen.getByRole("group", { name: "Timeline" }));
    expect(timeline.queryByRole("button", { name: /^Keyframe/ })).toBeNull();
    click("Edit the camera by hand");
    expect(timeline.getAllByRole("button", { name: /^Keyframe/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: "Film preview. Drag to turn the selected keyframe." })).toBeVisible();
    click("Use the simple version");
    expect(timeline.queryByRole("button", { name: /^Keyframe/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Edit the camera by hand" })).toBeVisible();
  });

  it("sets when the camera moves and for how long, inside the shot", async () => {
    const focus = { x: 0, y: 0, width: 0.5, height: 0.5 };
    await open({ shots: [newShot(["a"], { seconds: 5, focus }), newShot(["a"], { seconds: 4, join: "glide" })] });
    const slider = (name: string): HTMLElement => screen.getByRole("slider", { name });
    expect(screen.queryByRole("button", { name: "Use smoother timing" })).toBeNull();
    fireEvent.change(slider("Starts after"), { target: { value: "2" } });
    expect(slider("Move lasts")).toHaveAttribute("max", "3");
    fireEvent.change(slider("Move lasts"), { target: { value: "1.5" } });
    expect(slider("Move lasts")).toHaveValue("1.5");
    click("Match the length of the shot");
    expect(slider("Starts after")).toHaveValue("0.5");

    click("Select shot 2");
    expect(screen.queryByRole("slider", { name: "Starts after" })).toBeNull();
    expect(slider("Glide length")).toHaveAttribute("max", "2");
    fireEvent.change(slider("Glide length"), { target: { value: "1" } });
    expect(slider("Glide length")).toHaveValue("1");
  });

  it("gives an older film the smoother timing only when asked, and undoes it", async () => {
    const focus = { x: 0, y: 0, width: 0.5, height: 0.5 };
    await open({ shots: [newShot(["a"], { seconds: 5, focus, pace: "fixed" })] });
    const lasts = (): string => screen.getByRole<HTMLInputElement>("slider", { name: "Move lasts" }).value;
    const before = lasts();
    click("Use smoother timing");
    expect(lasts()).not.toBe(before);
    expect(screen.queryByRole("button", { name: "Use smoother timing" })).toBeNull();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(lasts()).toBe(before);
    expect(screen.getByRole("button", { name: "Use smoother timing" })).toBeVisible();
  });

  it("asks for a file that was moved and holds the export until it is back", async () => {
    mocks.gone.add("a");
    storeFilm("Launch");
    render(<Harness />);
    click("Open Launch");
    expect(await screen.findByText("“a.png” was moved or deleted.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Export as MP4" })).toBeDisabled();

    mocks.gone.clear();
    mocks.pick.mockResolvedValue([image("found")]);
    click("Choose again");
    await waitFor(() => expect(screen.queryByText(/was moved or deleted/)).toBeNull());
    expect(screen.getByRole("button", { name: "Export as MP4" })).toBeEnabled();
  });

  it("exports, reports the result and cancels", async () => {
    await open();
    click("Export as MP4");
    expect(await screen.findByText(/1920/)).toBeVisible();
    expect(mocks.exportMotion).toHaveBeenCalledWith(expect.objectContaining({ destination: "C:/out/film.mp4", format: "mp4" }));

    mocks.exportMotion.mockImplementation((options) => new Promise((_, reject) => {
      const { signal } = options as ExportOptions;
      signal.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    click("Export as MP4");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel export" }));
    expect(await screen.findByText("Export cancelled")).toBeVisible();
    expect(screen.getByRole("button", { name: "Export as MP4" })).toBeEnabled();
  });

  it("suggests an MP4 before making a very large GIF", async () => {
    await open({ shots: [newShot(["a"], { seconds: 30 })] });
    click("Export as GIF");
    expect(screen.getByText(/This GIF would be about/)).toBeVisible();
    expect(mocks.save).not.toHaveBeenCalled();
    click("Make the GIF anyway");
    await waitFor(() => expect(mocks.exportMotion).toHaveBeenCalledWith(expect.objectContaining({ format: "gif" })));
  });

  it("says so when the graphics card cannot be used", async () => {
    mocks.effects = false;
    // The mocked canvas has no context, so the player needs one to find out.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(Object.create(null) as null);
    await open();
    expect(await screen.findByText(/can’t use this computer’s graphics card/)).toBeVisible();
    vi.restoreAllMocks();
  });
});
