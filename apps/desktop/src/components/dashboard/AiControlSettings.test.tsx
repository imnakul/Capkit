import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiStatus } from "../../domain/ai";
import { AiControlSettings, AiControlSummary } from "./AiControlSettings";

const service = vi.hoisted(() => ({
  readAiStatus: vi.fn<() => Promise<AiStatus>>(),
  setAiEnabled: vi.fn<(enabled: boolean) => Promise<AiStatus>>(),
}));
const events = vi.hoisted((): { change: (status: AiStatus) => void } => ({ change: () => undefined }));
vi.mock("../../lib/aiTauri", () => ({
  readAiStatus: service.readAiStatus,
  setAiEnabled: service.setAiEnabled,
  listenForAiStatus: (handler: (status: AiStatus) => void): Promise<() => void> => {
    events.change = handler;
    return Promise.resolve(() => undefined);
  },
}));

const command = "C:\\Program Files\\CapKit\\capkit-desktop.exe";
const off: AiStatus = { enabled: false, state: "off", error: null, clients: [], command };
const ready: AiStatus = { ...off, enabled: true, state: "listening" };
const toggle = (): Promise<HTMLElement> => screen.findByRole("switch", { name: "Let AI apps use CapKit" });

describe("AiControlSettings", () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();
  beforeEach(() => {
    service.readAiStatus.mockResolvedValue(off);
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it("starts off without setup, and shows it once turned on", async () => {
    service.setAiEnabled.mockResolvedValue(ready);
    render(<AiControlSettings />);
    await waitFor(async () => expect(await toggle()).toBeEnabled());
    expect(await toggle()).not.toBeChecked();
    expect(screen.getByText("Off. Nothing is listening.")).toBeVisible();
    expect(screen.queryByText(/claude mcp add/)).toBeNull();

    fireEvent.click(await toggle());
    expect(service.setAiEnabled).toHaveBeenCalledWith(true);
    expect(await screen.findByText("Ready. No AI app is connected.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Copy the Claude Code command" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`claude mcp add capkit -- "${command}" --mcp`));
    fireEvent.click(screen.getByRole("button", { name: "Copy the setup for other apps" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(JSON.parse(writeText.mock.calls[1]?.[0] ?? "")).toEqual({ mcpServers: { capkit: { command, args: ["--mcp"] } } });
    expect(screen.queryByText(/Microsoft Store/)).toBeNull();
  });

  it("follows who is connected, naming each app once", async () => {
    service.readAiStatus.mockResolvedValue(ready);
    render(<AiControlSettings />);
    await screen.findByText("Ready. No AI app is connected.");
    act(() => events.change({ ...ready, clients: ["Claude Code"] }));
    expect(screen.getByText("Claude Code is connected.")).toBeVisible();
    act(() => events.change({ ...ready, clients: ["Claude Code", "Cursor", "Claude Code"] }));
    expect(screen.getByText("Claude Code and Cursor are connected.")).toBeVisible();
  });

  it("shows why it could not start, or change", async () => {
    service.readAiStatus.mockResolvedValue({ ...ready, state: "error", error: "Another program uses CapKit's connection." });
    service.setAiEnabled.mockRejectedValue(new Error("no"));
    render(<AiControlSettings />);
    expect(await screen.findByText("Another program uses CapKit's connection.")).toBeVisible();
    expect(screen.queryByText(/claude mcp add/)).toBeNull();
    fireEvent.click(await toggle());
    expect(await screen.findByRole("alert")).not.toBeEmptyDOMElement();
    await waitFor(async () => expect(await toggle()).toBeEnabled());
  });

  it("says so when the state can't be read or the clipboard refuses", async () => {
    service.readAiStatus.mockRejectedValueOnce(new Error("no"));
    const { unmount } = render(<AiControlSettings />);
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(await toggle()).toBeDisabled();
    unmount();

    service.readAiStatus.mockResolvedValue({ ...ready, command: "C:\\Program Files\\WindowsApps\\CapKit\\capkit-desktop.exe" });
    writeText.mockRejectedValue(new Error("no"));
    render(<AiControlSettings />);
    fireEvent.click(await screen.findByRole("button", { name: "Copy the Claude Code command" }));
    expect(await screen.findByText(/Select the text and copy it by hand/)).toBeVisible();
    expect(screen.getByText(/Microsoft Store version/)).toBeVisible();
  });

  it("sums the state up in one line", async () => {
    render(<AiControlSummary />);
    expect(await screen.findByText("Off")).toBeVisible();
    act(() => events.change({ ...ready, clients: ["Cursor"] }));
    expect(screen.getByText("Cursor is connected")).toBeVisible();
  });
});
