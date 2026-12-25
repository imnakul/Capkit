/**
 * The feature that carries the "New" label in the sidebar, one at a time.
 * Change it when the next one ships; the label goes away once it was opened.
 */
export const newestFeature = "motion";

const storageKey = "capkit.new-feature.seen.v1";

export function isNewFeature(storage: Pick<Storage, "getItem">, id: string): boolean {
  if (id !== newestFeature) return false;
  try {
    return storage.getItem(storageKey) !== id;
  } catch {
    return false;
  }
}

export function markFeatureSeen(storage: Pick<Storage, "setItem">, id: string): void {
  if (id !== newestFeature) return;
  try {
    storage.setItem(storageKey, id);
  } catch {
    // Without storage the label comes back next time, which harms nothing.
  }
}
