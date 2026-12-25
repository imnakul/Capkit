import { useEffect, useSyncExternalStore } from "react";
import { recheckMockup } from "./mockupLibrary";
import { cancelStudioPack, describeInvokeError, downloadStudioPack, listenForPackProgress, listStudioPacks, removeStudioPack } from "./tauri";

/** One optional download. */
export type PackState = {
  /** Where the file is, or null until it is downloaded. */
  readonly path: string | null;
  /** 0 to 100 while it downloads. */
  readonly percent: number | null;
  readonly error: string | null;
};

const idle: PackState = { path: null, percent: null, error: null };

let packs: ReadonlyMap<string, PackState> = new Map();
let listed: Promise<void> | null = null;
const cancelled = new Set<string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return (): void => { listeners.delete(listener); };
}

function update(id: string, patch: Partial<PackState>): void {
  packs = new Map(packs).set(id, { ...packState(packs, id), ...patch });
  for (const listener of listeners) listener();
}

export function packState(states: ReadonlyMap<string, PackState>, id: string): PackState {
  return states.get(id) ?? idle;
}

/** Forgets everything held in memory, as a restart does. */
export function resetMockupPacks(): void {
  packs = new Map();
  listed = null;
  cancelled.clear();
}

/** Which downloads are on this computer. A list that can't be read only means each one looks new. */
export function usePacks(): ReadonlyMap<string, PackState> {
  useEffect(() => {
    listed ??= listStudioPacks().then(
      (items) => { for (const { id, path } of items) if (packState(packs, id).path === null) update(id, { path }); },
      () => { listed = null; },
    );
  }, []);
  return useSyncExternalStore(subscribe, () => packs);
}

/** Resolves to where the file is, or to null when it was cancelled or failed; the reason is then in its state. */
export async function downloadPack(id: string): Promise<string | null> {
  if (packState(packs, id).percent !== null) return null;
  update(id, { percent: 0, error: null });
  let stopListening: (() => void) | null = null;
  try {
    stopListening = await listenForPackProgress((progress) => {
      if (progress.id === id && packState(packs, id).percent !== null) update(id, { percent: progress.percent });
    });
    // It may have been cancelled before the service knew about it.
    if (cancelled.has(id)) { update(id, { percent: null }); return null; }
    const { path } = await downloadStudioPack(id);
    update(id, { path, percent: null });
    if (path !== null) recheckMockup(path);
    return cancelled.has(id) ? null : path;
  } catch (cause: unknown) {
    update(id, { percent: null, error: cancelled.has(id) ? null : describeInvokeError(cause, "The download didn’t finish.") });
    return null;
  } finally {
    stopListening?.();
    cancelled.delete(id);
  }
}

/** A download that AI control finished, which the user agreed to. */
export function adoptPack(id: string, path: string): void {
  update(id, { path, percent: null, error: null });
  recheckMockup(path);
}

export function cancelPack(id: string): void {
  if (packState(packs, id).percent === null) return;
  cancelled.add(id);
  // It may just have finished, which is fine too.
  cancelStudioPack(id).catch(() => undefined);
}

/** Deletes a download from this computer. Designs that use it offer to download it again. */
export async function removePack(id: string): Promise<boolean> {
  const { path } = packState(packs, id);
  try {
    await removeStudioPack(id);
    update(id, idle);
    if (path !== null) recheckMockup(path);
    return true;
  } catch (cause: unknown) {
    update(id, { error: describeInvokeError(cause, "The download couldn’t be removed.") });
    return false;
  }
}
