import type { FinishedPile, PileAction } from "../lib/pileTauri";
import { completionActionCatalog } from "./captureActions";

/** What the tray and the large view both say and offer. */

export const workingText: Record<PileAction, string> = {
  copy: "Copying…",
  save: "Saving…",
  "copy-and-save": "Copying and saving…",
};

export const pileActions = (["copy", "save", "copy-and-save"] as const).flatMap((id) => {
  const definition = completionActionCatalog.find((candidate) => candidate.id === id);
  return definition === undefined ? [] : [{ id, label: definition.label, icon: definition.icon }];
});

export function countImages(count: number): string {
  return count === 1 ? "1 image" : `${String(count)} images`;
}

export function resultText(action: PileAction, { count, alreadySaved }: Pick<FinishedPile, "count" | "alreadySaved">): string {
  if (action === "copy") return `Copied ${countImages(count)}`;
  const saved = count - alreadySaved;
  if (action === "save") {
    if (saved === 0) return "Already saved";
    return alreadySaved === 0 ? `Saved ${countImages(count)}` : `Saved ${countImages(saved)}, ${String(alreadySaved)} already saved`;
  }
  if (alreadySaved === 0) return `Copied and saved ${countImages(count)}`;
  return `Copied ${countImages(count)}, ${saved === 0 ? "already saved" : `saved ${String(saved)}, ${String(alreadySaved)} already saved`}`;
}
