import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { CaptureSession, CompletionAction } from "./domain/capture";
import { defaultSnaphubSettings } from "./domain/settings";
import type { CompletionResult } from "./lib/tauri";

const captureMocks = vi.hoisted(() => ({
  cancelCapture: vi.fn(),
  cancelManualScrolling: vi.fn(),
  captureScrolling: vi.fn(),
  completeCapture: vi.fn(),
  copyCaptureText: vi.fn(),
  recognizeCaptureText: vi.fn(),
  isTextRecognitionSupported: vi.fn(),
  listeners: [] as ((mode: "capture" | "pile") => void)[],
  openInShowcase: vi.fn(),
  pickCaptureColor: vi.fn(),
  requestCapture: vi.fn(),
  retryCaptureSave: vi.fn(),
  showCaptureSurface: vi.fn(),
  deliverNote: vi.fn(),
  inspectWebTarget: vi.fn(),
  getBrowserLinkStatus: vi.fn(),
  canvasProps: { current: null as null | Record<string, (...args: never[]) => void> },
}));

vi.mock("./lib/tauri", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/tauri")>();
  return {
    ...actual,
    cancelCapture: captureMocks.cancelCapture,
    cancelManualScrolling: captureMocks.cancelManualScrolling,
    captureScrolling: captureMocks.captureScrolling,
    completeCapture: captureMocks.completeCapture,
    copyCaptureText: captureMocks.copyCaptureText,
    recognizeCaptureText: captureMocks.recognizeCaptureText,
    isTextRecognitionSupported: captureMocks.isTextRecognitionSupported,
    openInShowcase: captureMocks.openInShowcase,
    pickCaptureColor: captureMocks.pickCaptureColor,
    listenForCaptureRequest: vi.fn((callback: (mode: "capture" | "pile") => void) => {
      captureMocks.listeners.push(callback);
      return Promise.resolve((): void => {
        captureMocks.listeners.splice(captureMocks.listeners.indexOf(callback), 1);
      });
    }),
    requestCapture: captureMocks.requestCapture,
    retryCaptureSave: captureMocks.retryCaptureSave,
    showCaptureSurface: captureMocks.showCaptureSurface,
    deliverNote: captureMocks.deliverNote,
    inspectWebTarget: captureMocks.inspectWebTarget,
    getBrowserLinkStatus: captureMocks.getBrowserLinkStatus,
  };
});

function completedResult(action: CompletionAction): CompletionResult {
  return {
    action,
    cleanupWarning: null,
    diagnostic: null,
    outputPath: action === "copy-and-save" || action === "save" ? "Demo/Capkit.png" : null,
    status: "completed" as const,
  };
}

type Deferred<T> = {
  promise: Promise<T>;
  reject: (error: unknown) => void;
  resolve: (value: T) => void;
};

function deferred<T>(): Deferred<T> {
  let rejectPromise: (error: unknown) => void = () => undefined;
  let resolvePromise: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    rejectPromise = reject;
    resolvePromise = resolve;
  });
  return { promise, reject: rejectPromise, resolve: resolvePromise };
}

function createCaptureSession(snapshotUrl = ""): CaptureSession {
  return {
    id: crypto.randomUUID(),
    phase: "snapshot-ready",
    display: {
      id: "display-1",
      name: "Demo display",
      bounds: { x: 0, y: 0, width: 1280, height: 720 },
      scaleFactor: 1,
      isPrimary: true,
    },
    snapshotUrl,
    colorSpace: "srgb",
    createdAt: new Date().toISOString(),
  };
}

function overrideWindowViewport(width: number, height: number): () => void {
  const originalWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
  const originalHeight = Object.getOwnPropertyDescriptor(window, "innerHeight");
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  return (): void => {
    if (originalWidth === undefined) {
      Reflect.deleteProperty(window, "innerWidth");
    } else {
      Object.defineProperty(window, "innerWidth", originalWidth);
    }
    if (originalHeight === undefined) {
      Reflect.deleteProperty(window, "innerHeight");
    } else {
      Object.defineProperty(window, "innerHeight", originalHeight);
    }
  };
}

let originalImageDecode: PropertyDescriptor | undefined;

function mockImageDecode(decode: () => Promise<void>): ReturnType<typeof vi.fn> {
  const imageDecode = vi.fn(decode);
  originalImageDecode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "decode");
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: imageDecode,
  });
  return imageDecode;
}

function restoreImageDecode(): void {
  if (originalImageDecode === undefined) {
    Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
  } else {
    Object.defineProperty(HTMLImageElement.prototype, "decode", originalImageDecode);
  }
  originalImageDecode = undefined;
}

function createAnimationFrameQueue(): {
  flushNext: () => void;
  pendingCount: () => number;
} {
  const callbacks: { callback: FrameRequestCallback; id: number }[] = [];
  let nextId = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback): number => {
    nextId += 1;
    callbacks.push({ callback, id: nextId });
    return nextId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number): void => {
    const index = callbacks.findIndex((frame) => frame.id === id);
    if (index >= 0) callbacks.splice(index, 1);
  });
  return {
    flushNext: (): void => {
      const frame = callbacks.shift();
      if (frame !== undefined) act(() => frame.callback(0));
    },
    pendingCount: (): number => callbacks.length,
  };
}

async function drag(surface: HTMLElement, from: readonly [number, number], to: readonly [number, number]): Promise<void> {
  await act(async () => Promise.resolve());
  fireEvent.pointerDown(surface, { button: 0, clientX: from[0], clientY: from[1], pointerId: 1 });
  fireEvent.pointerMove(surface, { buttons: 1, clientX: to[0], clientY: to[1], pointerId: 1 });
  fireEvent.pointerUp(surface, { buttons: 0, clientX: to[0], clientY: to[1], pointerId: 1 });
}

async function drawRegion(): Promise<HTMLElement> {
  expect(await screen.findAllByText(/Hover to preview targets/)).not.toHaveLength(0);
  const surface = screen.getByRole("main");
  fireEvent.pointerMove(surface, { clientX: 80, clientY: 90, pointerId: 1 });
  fireEvent.pointerDown(surface, { button: 0, clientX: 80, clientY: 90, pointerId: 1 });
  fireEvent.pointerMove(surface, { buttons: 1, clientX: 520, clientY: 390, pointerId: 1 });
  fireEvent.pointerUp(surface, { buttons: 0, clientX: 520, clientY: 390, pointerId: 1 });
  return surface;
}

async function selectRegion(): Promise<HTMLElement> {
  await drawRegion();
  return screen.findByRole("button", { name: "Copy & Save" });
}

vi.mock("./components/AnnotationCanvas", () => ({
  AnnotationCanvas: function MockAnnotationCanvas(props: Record<string, (...args: never[]) => void>): React.JSX.Element {
    captureMocks.canvasProps.current = props;
    return <div aria-label="Screenshot annotation canvas" role="application" />;
  },
}));

describe("App", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    captureMocks.listeners.length = 0;
    captureMocks.cancelCapture.mockResolvedValue(undefined);
    captureMocks.cancelManualScrolling.mockResolvedValue(undefined);
    captureMocks.getBrowserLinkStatus.mockResolvedValue({ enabled: false, state: "off", port: null, error: null, connected: [], paired: [] });
    captureMocks.requestCapture.mockImplementation(() => Promise.resolve(createCaptureSession()));
    captureMocks.showCaptureSurface.mockResolvedValue(undefined);
    captureMocks.isTextRecognitionSupported.mockResolvedValue(false);
    captureMocks.completeCapture.mockImplementation((action: CompletionAction) =>
      Promise.resolve(completedResult(action)),
    );
    captureMocks.retryCaptureSave.mockImplementation(() =>
      Promise.resolve(completedResult("copy-and-save")),
    );
    captureMocks.captureScrolling.mockImplementation(() => Promise.resolve({
      frameCount: 1,
      outputPath: "Demo/scroll.png",
      previewUrl: "Demo/scroll.png",
      stoppedReason: "manual-ready",
      stickyHeaderHeight: 0,
    }));
  });

  afterEach(() => {
    cleanup();
    restoreImageDecode();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("waits for the snapshot backdrop to decode and paint before revealing capture", async () => {
    const decoded = deferred<undefined>();
    const imageDecode = mockImageDecode(() => decoded.promise);
    const frames = createAnimationFrameQueue();
    captureMocks.requestCapture.mockResolvedValueOnce(
      createCaptureSession("asset://capture.bmp"),
    );
    render(<App />);

    await screen.findByRole("main");
    expect(imageDecode).toHaveBeenCalledTimes(1);
    expect(captureMocks.showCaptureSurface).not.toHaveBeenCalled();

    await act(async () => {
      decoded.resolve(undefined);
      await decoded.promise;
    });
    expect(frames.pendingCount()).toBe(1);
    frames.flushNext();
    expect(frames.pendingCount()).toBe(1);
    expect(captureMocks.showCaptureSurface).not.toHaveBeenCalled();
    frames.flushNext();

    await waitFor(() => expect(captureMocks.showCaptureSurface).toHaveBeenCalledTimes(1));
  });

  it("clamps selection and sizes the backdrop to display bounds when the window is one pixel taller", async () => {
    const restoreViewport = overrideWindowViewport(1280, 721);
    mockImageDecode(() => Promise.resolve());
    captureMocks.requestCapture.mockResolvedValueOnce(
      createCaptureSession("asset://capture.bmp"),
    );

    try {
      render(<App />);
      const surface = await screen.findByRole("main");
      const backdrop = surface.querySelector("img");
      if (backdrop === null) throw new Error("The capture backdrop image is missing");
      expect(backdrop).toHaveStyle({
        height: "720px",
        left: "0px",
        top: "0px",
        width: "1280px",
      });

      fireEvent.pointerDown(surface, { button: 0, clientX: 80, clientY: 90, pointerId: 1 });
      fireEvent.pointerMove(surface, {
        buttons: 1,
        clientX: 600,
        clientY: 721,
        pointerId: 1,
      });
      fireEvent.pointerUp(surface, {
        buttons: 0,
        clientX: 600,
        clientY: 721,
        pointerId: 1,
      });

      const selection = surface.querySelector<HTMLElement>(".capture-selection-mask");
      if (selection === null) throw new Error("The capture selection is missing");
      const selectionBottom =
        Number.parseFloat(selection.style.top) + Number.parseFloat(selection.style.height);
      expect(selectionBottom).toBe(720);
    } finally {
      restoreViewport();
    }
  });

  it("reveals after 1500 ms when the backdrop decode never settles", async () => {
    vi.useFakeTimers();
    mockImageDecode(() => new Promise<void>(() => undefined));
    captureMocks.requestCapture.mockResolvedValueOnce(
      createCaptureSession("asset://capture.bmp"),
    );
    render(<App />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(captureMocks.showCaptureSurface).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTimeAsync(1499));
    expect(captureMocks.showCaptureSurface).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1));

    expect(captureMocks.showCaptureSurface).toHaveBeenCalledTimes(1);
  });

  it("does not reveal a cancelled session and allows a later capture", async () => {
    const decoded = deferred<undefined>();
    mockImageDecode(() => decoded.promise);
    captureMocks.requestCapture.mockResolvedValueOnce(
      createCaptureSession("asset://capture.bmp"),
    );
    render(<App />);
    await screen.findByRole("main");

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("main")).not.toBeInTheDocument());
    await act(async () => {
      decoded.resolve(undefined);
      await decoded.promise;
    });
    expect(captureMocks.showCaptureSurface).not.toHaveBeenCalled();

    act(() => captureMocks.listeners.forEach((listener) => listener("capture")));
    await screen.findByRole("main");
    await waitFor(() => expect(captureMocks.showCaptureSurface).toHaveBeenCalledTimes(1));
  });

  /** The demo opens a normal capture first; leave it, then press the pile shortcut. */
  async function openPileCapture(): Promise<HTMLElement> {
    render(<App />);
    await screen.findByRole("main");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("main")).not.toBeInTheDocument());
    act(() => captureMocks.listeners.forEach((listener) => listener("pile")));
    const surface = await screen.findByRole("main");
    expect(await screen.findAllByText(/drag or click to add a shot/)).not.toHaveLength(0);
    return surface;
  }

  it("adds a pile shot as soon as the mouse is released", async () => {
    const added = deferred<CompletionResult>();
    captureMocks.completeCapture.mockReturnValueOnce(added.promise);
    const surface = await openPileCapture();
    await drag(surface, [80, 90], [520, 390]);

    expect(captureMocks.completeCapture).toHaveBeenCalledExactlyOnceWith(
      "pile",
      expect.any(String),
      { x: 80, y: 90, width: 440, height: 300 },
      { version: 1, elements: [] },
    );
    expect(screen.queryByRole("button", { name: "Copy & Save" })).not.toBeInTheDocument();
    await act(async () => {
      added.resolve(completedResult("pile"));
      await added.promise;
    });
    await waitFor(() => expect(screen.queryByRole("main")).not.toBeInTheDocument());
  });

  it("keeps a shot the pile refused open, with the reason and the usual actions", async () => {
    captureMocks.completeCapture.mockRejectedValueOnce("The pile is full");
    const surface = await openPileCapture();
    await drag(surface, [80, 90], [520, 390]);

    expect(await screen.findByRole("button", { name: "Copy & Save" })).toBeEnabled();
    expect((await screen.findAllByText(/Could not add this to the pile.*The pile is full/)).length).toBeGreaterThan(0);
    expect(captureMocks.completeCapture).toHaveBeenCalledOnce();
  });

  it("goes back to a normal capture after a pile capture", async () => {
    const surface = await openPileCapture();
    await drag(surface, [80, 90], [520, 390]);
    await waitFor(() => expect(screen.queryByRole("main")).not.toBeInTheDocument());

    act(() => captureMocks.listeners.forEach((listener) => listener("capture")));
    await drag(await screen.findByRole("main"), [80, 90], [520, 390]);
    expect(await screen.findByRole("button", { name: "Copy & Save" })).toBeEnabled();
    expect(captureMocks.completeCapture).toHaveBeenCalledOnce();
  });

  it("reveals after a failed backdrop decode has passed two frames", async () => {
    const decoded = deferred<undefined>();
    mockImageDecode(() => decoded.promise);
    const frames = createAnimationFrameQueue();
    captureMocks.requestCapture.mockResolvedValueOnce(
      createCaptureSession("asset://capture.bmp"),
    );
    render(<App />);
    await screen.findByRole("main");

    await act(async () => {
      decoded.reject(new Error("decode failed"));
      await decoded.promise.catch(() => undefined);
    });
    expect(frames.pendingCount()).toBe(1);
    frames.flushNext();
    expect(captureMocks.showCaptureSurface).not.toHaveBeenCalled();
    frames.flushNext();

    await waitFor(() => expect(captureMocks.showCaptureSurface).toHaveBeenCalledTimes(1));
  });
  it("copies the colour under the pointer with I and rgb with Shift+I", async () => {
    captureMocks.pickCaptureColor.mockImplementation(
      (_sessionId: string, _point: unknown, format: "hex" | "rgb") =>
        Promise.resolve({ hex: "#12ABFF", copied: format === "hex" ? "#12ABFF" : "rgb(18, 171, 255)" }),
    );
    render(<App />);

    expect(await screen.findAllByText(/Hover to preview targets/)).not.toHaveLength(0);
    fireEvent.pointerMove(screen.getByRole("main"), { clientX: 40, clientY: 60, pointerId: 1 });
    fireEvent.keyDown(window, { key: "i" });
    expect(await screen.findAllByText(/Copied #12ABFF/)).not.toHaveLength(0);
    fireEvent.keyDown(window, { key: "I", shiftKey: true });
    expect(await screen.findAllByText(/Copied rgb\(18, 171, 255\)/)).not.toHaveLength(0);
    expect(captureMocks.pickCaptureColor).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      { x: 40, y: 60 },
      "hex",
    );
    expect(captureMocks.pickCaptureColor).toHaveBeenLastCalledWith(
      expect.any(String),
      { x: 40, y: 60 },
      "rgb",
    );
    expect(screen.getByRole("main")).toBeInTheDocument();
  });

  it("copies selection text, or stays open when none is found", async () => {
    captureMocks.isTextRecognitionSupported.mockResolvedValue(true);
    captureMocks.copyCaptureText
      .mockResolvedValueOnce({ status: "empty", text: "", cleanupWarning: null })
      .mockResolvedValueOnce({ status: "copied", text: "Invoice 42\nDue today", cleanupWarning: null });
    render(<App />);
    await selectRegion();

    fireEvent.click(await screen.findByRole("button", { name: "Copy text" }));
    expect(await screen.findAllByText(/No text found in this selection/)).not.toHaveLength(0);
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(captureMocks.copyCaptureText).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ width: 440, height: 300 }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Copy text" }));
    await waitFor(() => {
      expect(screen.queryByRole("main")).not.toBeInTheDocument();
    });
    expect(captureMocks.completeCapture).not.toHaveBeenCalled();
  });

  it("blacks out only the confirmed sensitive text in one step", async () => {
    captureMocks.isTextRecognitionSupported.mockResolvedValue(true);
    captureMocks.recognizeCaptureText.mockResolvedValue({
      text: "Mail nakul@example.com or call +91 98765 43210",
      language: "en-US",
      lines: [{
        text: "Mail nakul@example.com or call +91 98765 43210",
        words: [
          { text: "Mail", bounds: { x: 4, y: 10, width: 30, height: 14 } },
          { text: "nakul@example.com", bounds: { x: 40, y: 10, width: 120, height: 14 } },
          { text: "or", bounds: { x: 166, y: 10, width: 14, height: 14 } },
          { text: "call", bounds: { x: 186, y: 10, width: 26, height: 14 } },
          { text: "+91", bounds: { x: 218, y: 10, width: 24, height: 14 } },
          { text: "98765", bounds: { x: 248, y: 10, width: 40, height: 14 } },
          { text: "43210", bounds: { x: 294, y: 10, width: 40, height: 14 } },
        ],
      }],
    });
    render(<App />);
    await selectRegion();

    fireEvent.click(await screen.findByRole("button", { name: "Find sensitive text" }));
    const phone = await screen.findByRole("checkbox", { name: /Phone number/ });
    expect(screen.getByRole("checkbox", { name: /Email address/ })).toBeChecked();
    fireEvent.click(phone);
    expect(phone).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Black out 1" }));
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Sensitive text" })).toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(captureMocks.completeCapture).toHaveBeenCalledTimes(1));
    expect(captureMocks.completeCapture).toHaveBeenCalledWith(
      "copy",
      expect.any(String),
      expect.anything(),
      {
        version: 1,
        elements: [expect.objectContaining({
          kind: "blackout",
          bounds: { x: 37, y: 7, width: 126, height: 20 },
        })],
      },
    );
  });

  it("says so when nothing sensitive is found", async () => {
    captureMocks.isTextRecognitionSupported.mockResolvedValue(true);
    captureMocks.recognizeCaptureText.mockResolvedValue({ text: "", language: "en-US", lines: [] });
    render(<App />);
    await selectRegion();
    fireEvent.click(await screen.findByRole("button", { name: "Find sensitive text" }));
    expect(await screen.findByText(/No emails, phone numbers/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText(/No emails, phone numbers/)).toBeNull();
  });

  it("hides Copy text when the OS cannot read text", async () => {
    render(<App />);
    await selectRegion();
    expect(screen.queryByRole("button", { name: "Copy text" })).toBeNull();
  });

  it("dismisses capture with Escape before a region is selected", async () => {
    render(<App />);

    expect(await screen.findAllByText(/Hover to preview targets/)).not.toHaveLength(0);
    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("main")).not.toBeInTheDocument();
    });
  });

  it("cancels the capture before manual scrolling when Escape follows a selection", async () => {
    render(<App />);
    await selectRegion();

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("main")).not.toBeInTheDocument());
    const captureCancelOrder = captureMocks.cancelCapture.mock.invocationCallOrder[0];
    const scrollingCancelOrder = captureMocks.cancelManualScrolling.mock.invocationCallOrder[0];
    if (captureCancelOrder === undefined || scrollingCancelOrder === undefined) {
      throw new Error("Escape cancellation call order was not recorded");
    }
    expect(captureCancelOrder).toBeLessThan(scrollingCancelOrder);
  });

  it("creates an in-place selection and reveals quick actions", async () => {
    render(<App />);

    expect(await screen.findAllByText(/Hover to preview targets/)).not.toHaveLength(0);
    const surface = screen.getByRole("main");
    fireEvent.pointerMove(surface, { clientX: 80, clientY: 90, pointerId: 1 });
    expect(screen.getByLabelText(/Detected window/)).toBeInTheDocument();

    fireEvent.pointerDown(surface, { button: 0, clientX: 80, clientY: 90, pointerId: 1 });
    fireEvent.pointerMove(surface, { buttons: 1, clientX: 520, clientY: 390, pointerId: 1 });
    fireEvent.pointerMove(surface, { buttons: 0, clientX: 700, clientY: 520, pointerId: 1 });

    expect(screen.getByRole("toolbar", { name: "Quick editing tools" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" }).closest(".absolute")).toHaveClass(
      "[&_button]:!cursor-[inherit]",
    );
    expect(screen.getByText("440 × 300 px")).toBeInTheDocument();

    const shapeFamily = screen.getByRole("button", { name: "Smart select group" });
    fireEvent.pointerDown(shapeFamily, { button: 0, pointerId: 2 });
    fireEvent.click(shapeFamily);
    expect(shapeFamily).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Smart select" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("440 × 300 px")).toBeInTheDocument();

    // The first Escape closes the open tool row; the next one cancels the capture.
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Tool properties" })).toBeNull();
    expect(captureMocks.cancelCapture).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("main")).not.toBeInTheDocument();
      expect(screen.queryByRole("toolbar", { name: "Quick editing tools" })).not.toBeInTheDocument();
    });
  });

  it("shows Copy & Save with A between Copy and Save", async () => {
    render(<App />);
    const combined = await selectRegion();
    const toolbar = screen.getByRole("toolbar", { name: "Capture actions" });

    expect(combined).toHaveAttribute("aria-keyshortcuts", "A");
    expect(combined).toHaveTextContent("A");
    expect(
      Array.from(toolbar.querySelectorAll("button")).map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Copy", "Copy & Save", "Save", "Pin", "Save & open in Studio"]);
  });

  it("saves, then opens the saved file in Studio", async () => {
    captureMocks.openInShowcase.mockResolvedValue(undefined);
    render(<App />);
    await selectRegion();
    fireEvent.click(screen.getByRole("button", { name: "Save & open in Studio" }));

    await waitFor(() => expect(captureMocks.openInShowcase).toHaveBeenCalledWith("Demo/Capkit.png"));
    expect(captureMocks.completeCapture).toHaveBeenCalledTimes(1);
    expect(captureMocks.completeCapture.mock.calls[0]?.[0]).toBe("save");
  });

  it("does not open Studio when the save is still pending", async () => {
    captureMocks.completeCapture.mockResolvedValueOnce({
      action: "save",
      cleanupWarning: null,
      diagnostic: "SH-EXPORT-001: disk full",
      outputPath: null,
      status: "save-pending",
    });
    render(<App />);
    await selectRegion();
    fireEvent.click(screen.getByRole("button", { name: "Save & open in Studio" }));

    expect(await screen.findByRole("button", { name: "Retry save" })).toBeVisible();
    expect(captureMocks.openInShowcase).not.toHaveBeenCalled();
  });

  it("ignores the completion key without a selection, with modifiers, or in an editable field", async () => {
    render(<App />);
    expect(await screen.findAllByText(/Hover to preview targets/)).not.toHaveLength(0);
    fireEvent.keyDown(window, { key: "A" });
    await selectRegion();
    fireEvent.keyDown(window, { key: "A", ctrlKey: true });

    const input = document.createElement("input");
    document.body.append(input);
    input.focus();
    fireEvent.keyDown(input, { key: "A" });

    expect(captureMocks.completeCapture).not.toHaveBeenCalled();
    input.remove();
  });

  it("ignores the completion key while a selection is being drafted", async () => {
    render(<App />);
    expect(await screen.findAllByText(/Hover to preview targets/)).not.toHaveLength(0);
    const surface = screen.getByRole("main");
    fireEvent.pointerDown(surface, { button: 0, clientX: 40, clientY: 40, pointerId: 1 });
    fireEvent.pointerMove(surface, { buttons: 1, clientX: 200, clientY: 160, pointerId: 1 });

    fireEvent.keyDown(window, { key: "A" });

    expect(captureMocks.completeCapture).not.toHaveBeenCalled();
  });

  it("ignores the completion key during scrolling preview", async () => {
    render(<App />);
    await selectRegion();
    fireEvent.click(screen.getByRole("button", { name: "Counter group" }));
    fireEvent.click(screen.getByRole("button", { name: "Scrolling capture" }));
    expect(await screen.findByAltText("Stitched scrolling capture preview")).toBeVisible();

    fireEvent.keyDown(window, { key: "A" });

    expect(captureMocks.completeCapture).not.toHaveBeenCalled();
    expect(screen.queryByRole("toolbar", { name: "Capture actions" })).not.toBeInTheDocument();
  });

  it("guards rapid A presses before the first completion settles", async () => {
    const pending = deferred<ReturnType<typeof completedResult>>();
    captureMocks.completeCapture.mockReturnValueOnce(pending.promise);
    render(<App />);
    await selectRegion();

    fireEvent.keyDown(window, { key: "A" });
    fireEvent.keyDown(window, { key: "A" });
    expect(captureMocks.completeCapture).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Copying & saving…");
    expect(screen.getByRole("button", { name: "Copy" })).toBeDisabled();

    act(() => pending.resolve(completedResult("copy-and-save")));
    await waitFor(() => expect(screen.queryByRole("main")).not.toBeInTheDocument());
  });

  it("focuses Retry save after a partial failure and retries save only", async () => {
    captureMocks.completeCapture.mockResolvedValueOnce({
      action: "copy-and-save",
      cleanupWarning: null,
      diagnostic: "SH-EXPORT-001: disk full",
      outputPath: null,
      status: "save-pending",
    });
    render(<App />);
    const combined = await selectRegion();
    fireEvent.click(combined);

    const retry = await screen.findByRole("button", { name: "Retry save" });
    expect(retry).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Copied, but could not save. Retry save or press Esc to cancel.",
    );
    expect(screen.getByText("SH-EXPORT-001: disk full")).toBeVisible();
    expect(screen.getByRole("button", { name: "Copy" })).toBeDisabled();
    expect(screen.queryByRole("toolbar", { name: "Quick editing tools" })).not.toBeInTheDocument();

    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole("main")).not.toBeInTheDocument());
    expect(captureMocks.completeCapture).toHaveBeenCalledTimes(1);
    expect(captureMocks.retryCaptureSave).toHaveBeenCalledTimes(1);
  });

  it("keeps the selected scene editable after a render or clipboard failure", async () => {
    captureMocks.completeCapture.mockRejectedValueOnce(new Error("SH-CLIPBOARD-001: unavailable"));
    render(<App />);
    const combined = await selectRegion();
    fireEvent.click(combined);

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Could not copy this capture. Try again.",
    );
    expect(screen.getByRole("status")).toHaveTextContent("SH-CLIPBOARD-001: unavailable");
    expect(combined).toBeEnabled();
    expect(screen.getByRole("toolbar", { name: "Quick editing tools" })).toBeVisible();
  });

  it("shows a save-specific error and keeps the selected scene after Save fails", async () => {
    captureMocks.completeCapture.mockRejectedValueOnce(new Error("SH-EXPORT-002: read only"));
    render(<App />);
    await selectRegion();

    fireEvent.keyDown(window, { key: "S" });

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Could not save this capture. Try again.");
    expect(status).toHaveTextContent("SH-EXPORT-002: read only");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(screen.getByRole("toolbar", { name: "Quick editing tools" })).toBeVisible();
  });

  it("ignores a stale completion response after cancel and a new capture", async () => {
    const pending = deferred<ReturnType<typeof completedResult>>();
    captureMocks.completeCapture.mockReturnValueOnce(pending.promise);
    render(<App />);
    await selectRegion();
    fireEvent.keyDown(window, { key: "A" });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("main")).not.toBeInTheDocument());

    act(() => {
      captureMocks.listeners.forEach((listener) => listener("capture"));
    });
    expect(await screen.findAllByText(/Hover to preview targets/)).not.toHaveLength(0);
    act(() => {
      pending.resolve(completedResult("copy-and-save"));
    });
    await act(async () => {
      await pending.promise;
    });

    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy & Save" })).not.toBeInTheDocument();
  });
});

describe("App context menu layout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.localStorage.setItem("snaphub.settings.v1", JSON.stringify({
      ...defaultSnaphubSettings,
      toolbar: { ...defaultSnaphubSettings.toolbar, mode: "menu" },
    }));
    captureMocks.listeners.length = 0;
    captureMocks.cancelCapture.mockResolvedValue(undefined);
    captureMocks.requestCapture.mockImplementation(() => Promise.resolve(createCaptureSession()));
    captureMocks.showCaptureSurface.mockResolvedValue(undefined);
    captureMocks.isTextRecognitionSupported.mockResolvedValue(false);
    captureMocks.completeCapture.mockImplementation((action: CompletionAction) => Promise.resolve(completedResult(action)));
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("opens by itself once per capture, and never again after redrawing the area", async () => {
    render(<App />);
    const surface = await drawRegion();
    expect(screen.getByRole("dialog", { name: "Capture menu" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Arrow" }));
    await drag(surface, [600, 400], [900, 600]);
    expect(screen.getByRole("application")).toBeVisible();
    expect(screen.queryByRole("dialog", { name: "Capture menu" })).toBeNull();
  });

  it("goes straight to the last used tool when the automatic menu is off", async () => {
    window.localStorage.setItem("snaphub.settings.v1", JSON.stringify({
      ...defaultSnaphubSettings,
      toolbar: { ...defaultSnaphubSettings.toolbar, mode: "menu", menuAutoOpen: false },
    }));
    window.localStorage.setItem("capkit.capture-last-tool.v1", "arrow");
    render(<App />);
    const surface = await drawRegion();
    expect(screen.queryByRole("dialog", { name: "Capture menu" })).toBeNull();
    expect(captureMocks.canvasProps.current).toMatchObject({ activeTool: "arrow" });
    fireEvent.contextMenu(surface, { clientX: 300, clientY: 200 });
    expect(screen.getByRole("dialog", { name: "Capture menu" })).toBeVisible();
  });

  it("waits for a usable area before it opens by itself", async () => {
    render(<App />);
    await screen.findAllByText(/Hover to preview targets/);
    const surface = screen.getByRole("main");
    await drag(surface, [100, 100], [102, 102]);
    expect(screen.queryByRole("dialog", { name: "Capture menu" })).toBeNull();
    await drag(surface, [100, 100], [400, 300]);
    expect(screen.getByRole("dialog", { name: "Capture menu" })).toBeVisible();
  });

  it("leaves the capture on the first Escape while the menu that opened by itself is showing", async () => {
    render(<App />);
    await drawRegion();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(captureMocks.cancelCapture).toHaveBeenCalledTimes(1));
  });

  it("shows only a hint until a right-click inside the selection opens the menu", async () => {
    render(<App />);
    const surface = await drawRegion();
    fireEvent.pointerDown(surface, { button: 0, clientX: 700, clientY: 500, pointerId: 1 });
    expect(screen.queryByRole("dialog", { name: "Capture menu" })).toBeNull();
    expect(await screen.findByText("Right-click for tools")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Copy & Save" })).toBeNull();
    expect(screen.queryByRole("toolbar")).toBeNull();

    fireEvent.contextMenu(surface, { clientX: 700, clientY: 500 });
    expect(screen.queryByRole("dialog", { name: "Capture menu" })).toBeNull();
    expect(fireEvent.contextMenu(surface, { clientX: 200, clientY: 200 })).toBe(false);
    expect(screen.getByRole("dialog", { name: "Capture menu" })).toBeVisible();
    expect(screen.queryByText("Right-click for tools")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Arrow" }));
    expect(screen.queryByRole("dialog", { name: "Capture menu" })).toBeNull();
    expect(captureMocks.canvasProps.current).toMatchObject({ activeTool: "arrow" });
    expect(screen.queryByText("Right-click for tools")).toBeNull();
  });

  it("closes only the menu on the first Escape and the capture on the second", async () => {
    render(<App />);
    fireEvent.contextMenu(await drawRegion(), { clientX: 200, clientY: 200 });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Capture menu" })).toBeNull();
    expect(captureMocks.cancelCapture).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(captureMocks.cancelCapture).toHaveBeenCalledTimes(1));
  });

  it("opens with the Menu key and leaves Enter to the focused item", async () => {
    render(<App />);
    fireEvent.pointerDown(await drawRegion(), { button: 0, clientX: 700, clientY: 500, pointerId: 1 });
    fireEvent.keyDown(window, { key: "ContextMenu" });
    const focused = document.activeElement;
    expect(focused).toBeInstanceOf(HTMLButtonElement);
    if (focused !== null) fireEvent.keyDown(focused, { key: "Enter" });
    expect(captureMocks.completeCapture).not.toHaveBeenCalled();
  });

  it.each(["open", "closed"])("keeps the finishing keys working while the menu is %s", async (state) => {
    render(<App />);
    const surface = await drawRegion();
    if (state === "closed") fireEvent.pointerDown(surface, { button: 0, clientX: 700, clientY: 500, pointerId: 1 });
    fireEvent.keyDown(document.activeElement ?? window, { key: "Enter" });
    await waitFor(() => expect(captureMocks.completeCapture).toHaveBeenCalledTimes(1));
  });
});

describe("App starting tool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    captureMocks.listeners.length = 0;
    captureMocks.cancelCapture.mockResolvedValue(undefined);
    captureMocks.requestCapture.mockImplementation(() => Promise.resolve(createCaptureSession()));
    captureMocks.showCaptureSurface.mockResolvedValue(undefined);
    captureMocks.isTextRecognitionSupported.mockResolvedValue(false);
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("starts the next capture with the last drawing tool, even after Select and a restart", async () => {
    const view = render(<App />);
    await selectRegion();
    expect(captureMocks.canvasProps.current).toMatchObject({ activeTool: "select" });
    const selectCursor: unknown = captureMocks.canvasProps.current?.cursor;
    fireEvent.keyDown(window, { key: "2" });
    const { activeTool, cursor } = captureMocks.canvasProps.current ?? {};
    expect(activeTool).toBe("highlighter");
    expect(cursor).not.toBe(selectCursor);
    fireEvent.keyDown(window, { key: "v" });
    expect(captureMocks.canvasProps.current).toMatchObject({ activeTool: "select", cursor: selectCursor });
    view.unmount();

    render(<App />);
    await selectRegion();
    expect(captureMocks.canvasProps.current).toMatchObject({ activeTool: "highlighter" });
  });

  it("starts with the favourite tool chosen in Settings", async () => {
    window.localStorage.setItem("snaphub.settings.v1", JSON.stringify({
      ...defaultSnaphubSettings,
      toolbar: { ...defaultSnaphubSettings.toolbar, startWith: "blur" },
    }));
    render(<App />);
    await selectRegion();
    expect(captureMocks.canvasProps.current).toMatchObject({ activeTool: "blur" });
  });
});

describe("App overlay motion", () => {
  function useReducedMotion(reduced: boolean): void {
    vi.stubGlobal("matchMedia", (media: string) => ({
      matches: reduced,
      media,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    captureMocks.listeners.length = 0;
    captureMocks.cancelCapture.mockResolvedValue(undefined);
    captureMocks.cancelManualScrolling.mockResolvedValue(undefined);
    captureMocks.requestCapture.mockImplementation(() => Promise.resolve(createCaptureSession()));
    captureMocks.showCaptureSurface.mockResolvedValue(undefined);
    captureMocks.isTextRecognitionSupported.mockResolvedValue(false);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("fades the overlay in and out natively, with no scrim animation in the page", async () => {
    useReducedMotion(false);
    render(<App />);
    await waitFor(() => expect(captureMocks.showCaptureSurface).toHaveBeenCalledWith(false));
    expect(screen.getByTestId("capture-scrim").style.transition).toBe("");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(captureMocks.cancelCapture).toHaveBeenCalledTimes(1));
    expect(captureMocks.cancelCapture).toHaveBeenCalledWith(expect.any(String), false);
  });

  it("skips both fades under reduced motion", async () => {
    useReducedMotion(true);
    render(<App />);
    await waitFor(() => expect(captureMocks.showCaptureSurface).toHaveBeenCalledWith(true));
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(captureMocks.cancelCapture).toHaveBeenCalledWith(expect.any(String), true));
  });

  it("ignores a saved motion choice from an older version", async () => {
    window.localStorage.setItem("snaphub.settings.v1", JSON.stringify({
      ...defaultSnaphubSettings,
      overlay: { ...defaultSnaphubSettings.overlay, motion: "dim-rise" },
    }));
    useReducedMotion(false);
    render(<App />);
    await waitFor(() => expect(captureMocks.showCaptureSurface).toHaveBeenCalledWith(false));
  });
});

describe("App notes", () => {
  function pin(id: string, value: number): { id: string; kind: "counter"; opacity: number; position: { x: number; y: number }; value: number; color: string; radius: number } {
    return { id, kind: "counter", opacity: 1, position: { x: 20 * value, y: 30 }, value, color: "#d9ff43", radius: 12 };
  }
  function place(id: string, value: number, area: { x: number; y: number; width: number; height: number } | null = null): void {
    const props = captureMocks.canvasProps.current;
    if (props === null) throw new Error("canvas not rendered");
    act(() => (props.onNotePlace as unknown as (p: unknown, a: unknown) => void)(pin(id, value), area));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    captureMocks.listeners.length = 0;
    captureMocks.cancelCapture.mockResolvedValue(undefined);
    captureMocks.requestCapture.mockImplementation(() => Promise.resolve(createCaptureSession()));
    captureMocks.showCaptureSurface.mockResolvedValue(undefined);
    captureMocks.isTextRecognitionSupported.mockResolvedValue(false);
    captureMocks.getBrowserLinkStatus.mockResolvedValue({ enabled: true, state: "listening", port: 47811, error: null, connected: [], paired: [] });
    captureMocks.inspectWebTarget.mockResolvedValue(null);
    captureMocks.completeCapture.mockImplementation((action: CompletionAction) =>
      Promise.resolve({ ...completedResult(action), outputPath: "C:/notes/shot.png" }),
    );
    captureMocks.deliverNote.mockResolvedValue({ copied: true, saved: "C:/notes/x", diagnostic: null });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  async function openWithNotes(): Promise<void> {
    render(<App />);
    await selectRegion();
    await waitFor(() => expect(captureMocks.getBrowserLinkStatus).toHaveBeenCalled());
  }

  it("keeps a comment typed on a pin, without separate note buttons", async () => {
    await openWithNotes();
    place("c1", 1);
    const field = await screen.findByRole("textbox", { name: "Comment for this spot" });
    fireEvent.change(field, { target: { value: "Too tight" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Comment for this spot" })).not.toBeInTheDocument());
    place("c2", 2, { x: 10, y: 10, width: 50, height: 50 });
    expect(await screen.findByText("element: Product workspace")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy note" })).not.toBeInTheDocument();
  });

  it("reopens a pin's comment for editing when the pin is clicked", async () => {
    await openWithNotes();
    place("c1", 1);
    const field = await screen.findByRole("textbox", { name: "Comment for this spot" });
    fireEvent.change(field, { target: { value: "Too tight" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Comment for this spot" })).not.toBeInTheDocument());
    const props = captureMocks.canvasProps.current;
    if (props === null) throw new Error("canvas not rendered");
    act(() => (props.onPinSelect as unknown as (id: string) => void)("c1"));
    expect(await screen.findByRole("textbox", { name: "Comment for this spot" })).toHaveValue("Too tight");
  });

  it("moves a pin's comment with the pin", async () => {
    await openWithNotes();
    place("c1", 1);
    const before = (await screen.findByRole("dialog", { name: "Note 1" })).style.left;
    const props = captureMocks.canvasProps.current;
    if (props === null) throw new Error("canvas not rendered");
    act(() => (props.onPinDrag as unknown as (id: string, p: { x: number; y: number } | null) => void)("c1", { x: 120, y: 60 }));
    const during = screen.getByRole("dialog", { name: "Note 1" }).style.left;
    expect(during).not.toBe(before);
    expect(during).toBe("136px");
  });

  it("renders the note image, then delivers the Markdown", async () => {
    await openWithNotes();
    place("c1", 1);
    const field = await screen.findByRole("textbox", { name: "Comment for this spot" });
    fireEvent.change(field, { target: { value: "Too tight" } });
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.click(await screen.findByRole("button", { name: "Copy" }));
    await waitFor(() => expect(captureMocks.deliverNote).toHaveBeenCalledTimes(1));
    expect(captureMocks.completeCapture.mock.calls.at(-1)?.[0]).toBe("note-image");
    const request = captureMocks.deliverNote.mock.calls[0]?.[0] as { markdown: string; mode: string };
    expect(request.mode).toBe("copy");
    expect(request.markdown).toContain("Too tight");
    await waitFor(() => expect(captureMocks.cancelCapture).toHaveBeenCalled());
  });

  it("stays open when the note cannot be copied", async () => {
    captureMocks.deliverNote.mockResolvedValue({ copied: false, saved: null, diagnostic: "clipboard busy" });
    await openWithNotes();
    place("c1", 1);
    fireEvent.keyDown(await screen.findByRole("textbox", { name: "Comment for this spot" }), { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Comment for this spot" })).not.toBeInTheDocument());
    fireEvent.keyDown(window, { key: "c" });
    expect((await screen.findAllByText(/Couldn.t copy the note. clipboard busy/)).length).toBeGreaterThan(0);
    expect(captureMocks.cancelCapture).not.toHaveBeenCalled();
  });

  it("offers Retry save when the note was copied but not saved", async () => {
    captureMocks.deliverNote
      .mockResolvedValueOnce({ copied: true, saved: null, diagnostic: "disk full" })
      .mockResolvedValueOnce({ copied: true, saved: "C:/notes/x", diagnostic: null });
    await openWithNotes();
    place("c1", 1);
    fireEvent.keyDown(await screen.findByRole("textbox", { name: "Comment for this spot" }), { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Comment for this spot" })).not.toBeInTheDocument());
    fireEvent.keyDown(window, { key: "a" });
    await waitFor(() => expect(captureMocks.deliverNote).toHaveBeenCalledTimes(1));
    expect((captureMocks.deliverNote.mock.calls[0]?.[0] as { mode: string }).mode).toBe("copy-and-save");
    fireEvent.click(await screen.findByRole("button", { name: "Retry save" }));
    await waitFor(() => expect(captureMocks.deliverNote).toHaveBeenCalledTimes(2));
    const retry = captureMocks.deliverNote.mock.calls[1]?.[0] as { mode: string; noteId: string };
    const first = captureMocks.deliverNote.mock.calls[0]?.[0] as { noteId: string };
    expect(retry.mode).toBe("save");
    expect(retry.noteId).toBe(first.noteId);
    expect(captureMocks.retryCaptureSave).not.toHaveBeenCalled();
    await waitFor(() => expect(captureMocks.cancelCapture).toHaveBeenCalled());
  });

  it("applies lookups to the right note when they finish out of order", async () => {
    const first = deferred<null>();
    const second = deferred<null>();
    captureMocks.inspectWebTarget.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await openWithNotes();
    place("c1", 1);
    fireEvent.keyDown(await screen.findByRole("textbox", { name: "Comment for this spot" }), { key: "Enter" });
    place("c2", 2);
    await act(() => { second.resolve(null); first.resolve(null); return Promise.resolve(); });
    expect(await screen.findByText("element: Product workspace")).toBeInTheDocument();
  });

  it("saves the note with S", async () => {
    await openWithNotes();
    place("c1", 1);
    fireEvent.keyDown(await screen.findByRole("textbox", { name: "Comment for this spot" }), { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Comment for this spot" })).not.toBeInTheDocument());
    fireEvent.keyDown(window, { key: "s" });
    await waitFor(() => expect(captureMocks.deliverNote).toHaveBeenCalledTimes(1));
    expect((captureMocks.deliverNote.mock.calls[0]?.[0] as { mode: string }).mode).toBe("save");
  });

  it("copies the plain image with C while the capture has no notes", async () => {
    await openWithNotes();
    fireEvent.keyDown(window, { key: "c" });
    await waitFor(() => expect(captureMocks.completeCapture).toHaveBeenCalledWith("copy", expect.any(String), expect.anything(), expect.anything()));
    expect(captureMocks.deliverNote).not.toHaveBeenCalled();
  });

  it("hides the Note tool when Developer tools is off", async () => {
    captureMocks.getBrowserLinkStatus.mockResolvedValue({ enabled: false, state: "off", port: null, error: null, connected: [], paired: [] });
    await openWithNotes();
    expect(screen.queryByRole("button", { name: "Note" })).not.toBeInTheDocument();
  });
});
