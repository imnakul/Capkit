import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newShot, type Keyframe } from "../../../domain/motionProject";
import { limitFocus, resizeFocus } from "./FocusPicker";
import { limitPose } from "./MotionEditor";
import { limitLength, ShotTimeline } from "./ShotTimeline";

const pose = { yaw: 0, pitch: 0, roll: 0, zoom: 1, x: 0.5, y: 0.5 };
const shots = [newShot(["a"], { seconds: 2 }), newShot(["a"], { seconds: 3 })] as const;
const first = { shot: shots[0], start: 0, end: 2 };
const second = { shot: shots[1], start: 2, end: 5 };
const placed = [first, second];
const keys: readonly Keyframe[] = [{ id: "k1", at: 0, pose, ease: "natural", through: false }, { id: "k2", at: 0.5, pose, ease: "natural", through: false }];

const calls = { onSeek: vi.fn(), onSelect: vi.fn(), onResize: vi.fn(), onSelectKey: vi.fn(), onMoveKey: vi.fn() };

function show(patch: { editable?: boolean; disabled?: boolean } = {}): void {
  render(<ShotTimeline disabled={false} duration={5} editable keys={keys} placed={placed} selected={first} selectedKey={null} time={1} {...patch} {...calls} />);
}

describe("ShotTimeline", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 40));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    for (const call of Object.values(calls)) call.mockReset();
  });

  it("selects a shot and marks the selected one", () => {
    show();
    expect(screen.getByRole("button", { name: "Select shot 1" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Select shot 2" }));
    expect(calls.onSelect).toHaveBeenCalledWith(second.shot.id);
  });

  it("changes a length with the arrow keys and by dragging its end", () => {
    show();
    const handle = screen.getByRole("slider", { name: "Length of shot 1" });
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(calls.onResize).toHaveBeenLastCalledWith(first.shot.id, 2.1);
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(calls.onResize).toHaveBeenLastCalledWith(first.shot.id, 1.9);

    fireEvent.pointerDown(handle, { button: 0, clientX: 200 });
    fireEvent.pointerMove(handle, { clientX: 250 });
    expect(calls.onResize).toHaveBeenLastCalledWith(first.shot.id, 2.5);
    fireEvent.pointerUp(handle);
    calls.onResize.mockClear();
    fireEvent.pointerMove(handle, { clientX: 300 });
    expect(calls.onResize).not.toHaveBeenCalled();
    expect(calls.onSeek).not.toHaveBeenCalled();
  });

  it("moves a keyframe with the keyboard and shows them only while they can be edited", () => {
    show();
    fireEvent.keyDown(screen.getByRole("button", { name: "Keyframe 2 at 1.00 seconds" }), { key: "ArrowRight" });
    expect(calls.onMoveKey).toHaveBeenCalledWith("k2", expect.closeTo(0.525));
    cleanup();
    show({ editable: false });
    expect(screen.queryByRole("button", { name: /Keyframe/ })).toBeNull();
  });

  it("does nothing while an export runs", () => {
    show({ disabled: true });
    fireEvent.pointerDown(screen.getByRole("slider", { name: "Length of shot 1" }), { button: 0, clientX: 200 });
    fireEvent.pointerMove(screen.getByRole("group", { name: "Timeline" }), { clientX: 300 });
    expect(calls.onResize).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Select shot 2" })).toBeDisabled();
  });
});

describe("limits", () => {
  it("keeps a shot between half a second and half a minute", () => {
    expect([0, 1.234, 99].map(limitLength)).toEqual([0.5, 1.2, 30]);
  });

  it("keeps the focus area inside the picture, around its middle", () => {
    expect(limitFocus({ x: 0.9, y: -1, width: 0.4, height: 0 })).toEqual({ x: 0.6, y: 0, width: 0.4, height: 0.06 });
    const grown = resizeFocus({ x: 0.4, y: 0.4, width: 0.2, height: 0.1 }, 0.4);
    expect(grown.width).toBeCloseTo(0.4);
    expect(grown.height).toBeCloseTo(0.2);
    expect(grown.x + grown.width / 2).toBeCloseTo(0.5);
  });

  it("keeps the camera where it can still see something", () => {
    expect(limitPose({ yaw: 400, pitch: -200, roll: 0, zoom: 90, x: 9, y: -9 })).toEqual({ yaw: 180, pitch: -85, roll: 0, zoom: 8, x: 5, y: -4 });
  });
});
