import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FolderOpen } from "../icons";
import { CollapsibleSection } from "./CollapsibleSection";
import { Menu, MenuItem } from "./Menu";
import { PanelTabs } from "./PanelTabs";
import { rovingIndex } from "./rovingKeys";
import { Select } from "./Select";
import { Slider } from "./Slider";
import { Tile } from "./Tile";

afterEach(cleanup);

describe("rovingIndex", () => {
  it.each([
    ["ArrowRight", 2, 0],
    ["ArrowLeft", 0, 2],
    ["ArrowDown", 0, 1],
    ["ArrowUp", 1, 0],
    ["Home", 2, 0],
    ["End", 0, 2],
  ])("moves %s from %i to %i in a row of three", (key, from, to) => {
    expect(rovingIndex(key, from, 3)).toBe(to);
  });

  it("ignores other keys, an empty row and an unknown position", () => {
    expect(rovingIndex("Enter", 0, 3)).toBeNull();
    expect(rovingIndex("End", 0, 0)).toBeNull();
    expect(rovingIndex("ArrowRight", -1, 3)).toBeNull();
  });
});

describe("Select", () => {
  it("groups neighbouring options and reports the typed value", () => {
    const onChange = vi.fn();
    render(
      <Select
        label="Start with"
        options={[
          { value: "last", label: "Last used" },
          { value: "pen", label: "Pen", group: "Always" },
          { value: "arrow", label: "Arrow", group: "Always" },
        ]}
        value="last"
        onChange={onChange}
      />,
    );
    const group = screen.getByRole("group", { name: "Always" });
    expect(group.querySelectorAll("option")).toHaveLength(2);
    fireEvent.change(screen.getByRole("combobox", { name: "Start with" }), { target: { value: "arrow" } });
    expect(onChange).toHaveBeenCalledWith("arrow");
  });
});

describe("Slider", () => {
  it("names the range, shows its unit and reports a number", () => {
    const onChange = vi.fn();
    render(<Slider label="Blur" max={40} min={0} suffix="px" value={12} onChange={onChange} />);
    const range = screen.getByRole("slider", { name: "Blur" });
    expect(range).toHaveValue("12");
    expect(screen.getByText("12px")).toBeInTheDocument();
    fireEvent.change(range, { target: { value: "20" } });
    expect(onChange).toHaveBeenCalledWith(20);
  });
});

function Tabs(): React.JSX.Element {
  const [active, setActive] = useState<"stage" | "motion" | "audio">("stage");
  return (
    <PanelTabs
      active={active}
      label="Sections"
      tabs={[
        { id: "stage", label: "Stage" },
        { id: "motion", label: "Motion" },
        { id: "audio", label: "Audio", ariaLabel: "Show Audio controls" },
      ]}
      onSelect={setActive}
    />
  );
}

describe("PanelTabs", () => {
  it("moves selection and focus together and keeps one tab stop", () => {
    render(<Tabs />);
    fireEvent.keyDown(screen.getByRole("tab", { name: "Stage" }), { key: "ArrowLeft" });
    const audio = screen.getByRole("tab", { name: "Show Audio controls" });
    expect(audio).toHaveAttribute("aria-selected", "true");
    expect(audio).toHaveFocus();
    expect(screen.getAllByRole("tab").filter((tab) => tab.tabIndex === 0)).toEqual([audio]);
  });
});

describe("Menu", () => {
  function openMenu(onClose: () => void, instant: boolean): void {
    render(
      <>
        <button type="button">Outside</button>
        <Menu at={{ x: 20, y: 20, instant }} label="Actions" onClose={onClose}>
          <MenuItem disabled icon={FolderOpen} label="Unavailable" onClick={vi.fn()} />
          <MenuItem icon={FolderOpen} label="First" onClick={vi.fn()} />
          <MenuItem icon={FolderOpen} label="Last" onClick={vi.fn()} />
        </Menu>
      </>,
    );
  }

  it("focuses the first usable item from the keyboard and skips disabled ones", () => {
    openMenu(vi.fn(), true);
    expect(screen.getByRole("menuitem", { name: "First" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowUp" });
    expect(screen.getByRole("menuitem", { name: "Last" })).toHaveFocus();
  });

  it("starts at the top on Down and at the bottom on Up after a pointer opens it", () => {
    openMenu(vi.fn(), false);
    const menu = screen.getByRole("menu");
    expect(menu).toHaveFocus();
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(screen.getByRole("menuitem", { name: "Last" })).toHaveFocus();
    menu.focus();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(screen.getByRole("menuitem", { name: "First" })).toHaveFocus();
  });

  it("closes on Escape and on a press outside, not inside", () => {
    const onClose = vi.fn();
    openMenu(onClose, false);
    fireEvent.pointerDown(screen.getByRole("menuitem", { name: "First" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Outside" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("Tile and CollapsibleSection", () => {
  it("announces the chosen tile", () => {
    render(<Tile active label="Silk" preview={null} onClick={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Silk" })).toHaveAttribute("aria-pressed", "true");
  });

  it("takes folded content out of reach", () => {
    render(
      <CollapsibleSection defaultOpen icon={FolderOpen} title="Shadow">
        <button type="button">Inside</button>
      </CollapsibleSection>,
    );
    const toggle = screen.getByRole("button", { name: /Shadow/ });
    expect(screen.getByText("Inside").closest("[inert]")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Inside").closest("[inert]")).not.toBeNull();
  });
});
