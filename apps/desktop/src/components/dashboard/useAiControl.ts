import { useEffect, useState } from "react";
import type { AiStatus } from "../../domain/ai";
import { listenForAiStatus, readAiStatus } from "../../lib/aiTauri";

/**
 * Answers AI apps for as long as AI control is on. Its code loads only then.
 * Returns whether it is on.
 */
export function useAiControl(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const lifetime = { active: true, heard: false };
    const follow = (status: AiStatus): void => { if (lifetime.active) setEnabled(status.enabled); };
    const unlisten = listenForAiStatus((status) => { lifetime.heard = true; follow(status); });
    // Listening comes first, so a change made meanwhile is never missed.
    unlisten.then(readAiStatus).then((status) => { if (!lifetime.heard) follow(status); })
      .catch((error: unknown) => { console.error("SH-AI-READY-001", error); });
    return (): void => {
      lifetime.active = false;
      unlisten.then((stop) => stop()).catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const lifetime = { active: true };
    const started = import("../../ai/listen").then((module) => lifetime.active ? module.startAiControl() : null);
    started.catch((error: unknown) => { console.error("SH-AI-READY-001", error); });
    return (): void => {
      lifetime.active = false;
      started.then((stop) => stop?.()).catch(() => undefined);
    };
  }, [enabled]);

  return enabled;
}
