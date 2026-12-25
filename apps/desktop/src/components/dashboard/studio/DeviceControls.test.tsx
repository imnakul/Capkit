import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { DeviceSettings } from "../../../domain/deviceSettings";
import { chooseDevice } from "../../../domain/devices";
import { defaultFrameSettings, type FrameSettings, type Size } from "../../../domain/showcase";
import { DeviceControls } from "./DeviceControls";

function Harness({ device = null, mediaSize = { width: 1920, height: 1080 } }: { device?: DeviceSettings | null; mediaSize?: Size }): React.JSX.Element {
  const [frame, setFrame] = useState<FrameSettings>({ ...defaultFrameSettings, frameEnabled: device !== null, device });
  return (
    <>
      <DeviceControls frame={frame} mediaSize={mediaSize} onPatchFrame={(patch) => setFrame((current) => ({ ...current, ...patch }))} />
      <pre data-testid="frame">{JSON.stringify({ on: frame.frameEnabled, ...frame.device })}</pre>
    </>
  );
}

const state = (): string => screen.getByTestId("frame").textContent;

afterEach(cleanup);

describe("DeviceControls", () => {
  it("turns the frame on with a device and takes the device away again", () => {
    render(<Harness />);
    expect(screen.getByRole("button", { name: "Use no device" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("slider", { name: "Screen reflection" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Use the Laptop device" }));
    expect(state()).toContain('"on":true,"id":"laptop"');
    fireEvent.click(screen.getByRole("button", { name: "Silver Laptop" }));
    expect(state()).toContain('"finish":"silver"');

    fireEvent.click(screen.getByRole("button", { name: "Use no device" }));
    expect(state()).toBe('{"on":true}');
  });

  it("asks what to do with a wide picture in an upright phone", () => {
    render(<Harness device={chooseDevice("phone", null)} />);
    expect(screen.queryByRole("slider", { name: "Keep, left to right" })).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Upright" }));
    expect(screen.getByText(/^Cuts \d+% off the sides$/)).toBeVisible();
    fireEvent.change(screen.getByRole("slider", { name: "Keep, left to right" }), { target: { value: "80" } });
    expect(state()).toContain('"focusX":80');

    fireEvent.click(screen.getByRole("radio", { name: "Show all" }));
    expect(state()).toContain('"fit":"fit"');
    expect(screen.queryByRole("slider", { name: "Keep, left to right" })).toBeNull();
  });

  it("offers an address only for the browser window, and turning only for handhelds", () => {
    render(<Harness device={chooseDevice("browser", null)} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Address" }), { target: { value: "example.com" } });
    expect(state()).toContain('"address":"example.com"');
    expect(screen.queryByRole("radio", { name: "Upright" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Use the Tablet device" }));
    expect(screen.queryByRole("textbox", { name: "Address" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Upright" })).toBeVisible();
  });

  it("says when the device is not known here", () => {
    render(<Harness device={{ ...chooseDevice("phone", null), id: "phone-2040" }} />);
    expect(screen.getByText(/this version of CapKit doesn’t have/)).toBeVisible();
  });
});
