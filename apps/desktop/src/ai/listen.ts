import type { AiContent, AiRequest } from "../domain/ai";
import { aiProgress, aiReady, aiRespond, listenForAiRequests } from "../lib/aiTauri";
import { describeInvokeError } from "../lib/tauri";
import { AiError } from "./patch";
import { say } from "./tool";
import { runAiTool } from "./tools";

/* Loaded only while AI control is on. Runs the requests that CapKit hands to this page. */

function reason(error: unknown): string {
  if (error instanceof AiError) return error.message;
  return describeInvokeError(error, error instanceof Error && error.message !== "" ? error.message : "That didn't work.");
}

/** Tells the AI app how far a long task is, but only when the whole percent changes. */
function reporter(request: string): (fraction: number, message: string) => void {
  let last = -1;
  return (fraction, message) => {
    const percent = Math.floor(Math.min(1, Math.max(0, fraction)) * 100);
    if (percent === last) return;
    last = percent;
    // Progress is a courtesy; the answer says whether it worked.
    aiProgress(request, percent / 100, message).catch(() => undefined);
  };
}

/**
 * Starts answering requests. The returned function stops it and cancels what still runs.
 *
 * @throws when the page can't listen.
 */
export async function startAiControl(): Promise<() => void> {
  const running = new Map<string, AbortController>();
  // The picture in Studio is shared, so what is done to it happens one after another.
  let pictures: Promise<unknown> = Promise.resolve();

  const run = async ({ id, client, tool, arguments: args }: AiRequest, signal: AbortSignal): Promise<readonly AiContent[]> => {
    signal.throwIfAborted();
    return runAiTool(tool, args, { request: id, client, signal, progress: reporter(id) });
  };

  const answer = async (request: AiRequest): Promise<void> => {
    if (running.has(request.id)) return;
    const controller = new AbortController();
    running.set(request.id, controller);
    try {
      let work: Promise<readonly AiContent[]>;
      if (request.tool.startsWith("studio_image_")) {
        work = pictures.then(() => run(request, controller.signal));
        pictures = work.catch(() => undefined);
      } else {
        work = run(request, controller.signal);
      }
      const content = await work;
      await aiRespond(request.id, false, content);
    } catch (error: unknown) {
      // Nobody waits for the answer to a cancelled request.
      if (!controller.signal.aborted) await aiRespond(request.id, true, [say(reason(error))]).catch(() => undefined);
    } finally {
      running.delete(request.id);
    }
  };

  const stopListening = await listenForAiRequests(
    (request) => { void answer(request); },
    (id) => { running.get(id)?.abort(); },
  );
  const stop = (): void => {
    stopListening();
    for (const controller of running.values()) controller.abort();
  };
  try {
    await aiReady();
  } catch (error: unknown) {
    stop();
    throw error;
  }
  return stop;
}
