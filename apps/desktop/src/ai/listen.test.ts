import { afterEach, expect, it, vi } from "vitest";
import type { AiContent, AiRequest } from "../domain/ai";
import type { AiCall } from "./call";
import { startAiControl } from "./listen";
import { AiError } from "./patch";

type Asked = { request: (request: unknown) => void; cancel: (id: string) => void };
const asked = vi.hoisted((): Asked => ({ request: () => undefined, cancel: () => undefined }));
const page = vi.hoisted(() => ({
  stopped: vi.fn(),
  ready: vi.fn(() => Promise.resolve()),
  respond: vi.fn<(id: string, isError: boolean, content: readonly AiContent[]) => Promise<void>>(() => Promise.resolve()),
  progress: vi.fn(() => Promise.resolve()),
  run: vi.fn<(name: string, args: unknown, call: AiCall) => Promise<readonly AiContent[]>>(),
}));

vi.mock("../lib/aiTauri", () => ({
  aiReady: page.ready,
  aiRespond: page.respond,
  aiProgress: page.progress,
  listenForAiRequests: (onRequest: (request: unknown) => void, onCancel: (id: string) => void): Promise<() => void> => {
    asked.request = onRequest;
    asked.cancel = onCancel;
    return Promise.resolve(page.stopped);
  },
}));
vi.mock("./tools", () => ({ runAiTool: page.run }));

const ask = (id: string, tool = "motion_list"): AiRequest => ({ id, client: "Test", tool, arguments: {} });
const done = (text: string): readonly AiContent[] => [{ type: "text", text }];

afterEach(() => { vi.clearAllMocks(); });

it("answers with the result or with the reason", async () => {
  const stop = await startAiControl();
  expect(page.ready).toHaveBeenCalledOnce();
  page.run.mockResolvedValueOnce(done("ok")).mockRejectedValueOnce(new AiError("No such film."));
  asked.request(ask("1"));
  asked.request(ask("2"));
  await vi.waitFor(() => expect(page.respond).toHaveBeenCalledTimes(2));
  expect(page.respond).toHaveBeenCalledWith("1", false, done("ok"));
  expect(page.respond).toHaveBeenCalledWith("2", true, done("No such film."));
  stop();
  expect(page.stopped).toHaveBeenCalledOnce();
});

it("cancels one request, or all of them when it stops, and answers none", async () => {
  const stop = await startAiControl();
  const signals: AbortSignal[] = [];
  page.run.mockImplementation((_name, _args, { signal }) => new Promise((_resolve, reject) => {
    signals.push(signal);
    signal.addEventListener("abort", () => reject(new Error("aborted")));
  }));
  asked.request(ask("1"));
  asked.request(ask("2"));
  await vi.waitFor(() => expect(signals).toHaveLength(2));
  asked.cancel("1");
  expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  stop();
  expect(signals[1]?.aborted).toBe(true);
  await Promise.resolve();
  expect(page.respond).not.toHaveBeenCalled();
});

it("does what concerns the picture one after another", async () => {
  const stop = await startAiControl();
  const order: string[] = [];
  let finish = (): void => undefined;
  page.run.mockImplementation(async (_name, _args, { request }) => {
    order.push(request);
    if (request === "1") await new Promise<void>((resolve) => { finish = resolve; });
    return done(request);
  });
  asked.request(ask("1", "studio_image_open"));
  asked.request(ask("2", "studio_image_edit"));
  asked.request(ask("3", "motion_list"));
  await vi.waitFor(() => expect(order).toHaveLength(2));
  expect(order).not.toContain("2");
  finish();
  await vi.waitFor(() => expect(order.at(-1)).toBe("2"));
  stop();
});

it("reports each whole percent once", async () => {
  const stop = await startAiControl();
  page.run.mockImplementationOnce((_name, _args, { progress }) => {
    for (const fraction of [0.101, 0.104, 0.11, 2]) progress(fraction, "Exporting");
    return Promise.resolve(done("ok"));
  });
  asked.request(ask("1"));
  await vi.waitFor(() => expect(page.respond).toHaveBeenCalledOnce());
  expect(page.progress.mock.calls).toEqual([["1", 0.1, "Exporting"], ["1", 0.11, "Exporting"], ["1", 1, "Exporting"]]);
  stop();
});

it("stops listening when CapKit can't be told that the page is ready", async () => {
  page.ready.mockRejectedValueOnce(new Error("gone"));
  await expect(startAiControl()).rejects.toThrow("gone");
  expect(page.stopped).toHaveBeenCalledOnce();
});
