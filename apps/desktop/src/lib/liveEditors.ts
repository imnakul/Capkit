import type { FrameSettings, ImageSettings, MediaItem, SceneSettings, Size, TextSettings } from "../domain/showcase";
import type { MotionProject } from "../domain/motionProject";
import type { StudioProject } from "../domain/studioProject";

/*
 * The editors that are open right now. AI control changes an open project
 * through its editor, so the change is visible at once and can be undone.
 */

export type ImageDesign = {
  readonly image: ImageSettings;
  readonly scene: SceneSettings;
  readonly frame: FrameSettings;
  readonly text: TextSettings;
};

export type LiveImage = {
  readonly read: () => { readonly media: MediaItem | null; readonly size: Size | null; readonly design: ImageDesign };
  readonly apply: (design: ImageDesign) => void;
  readonly open: (item: MediaItem, signal: AbortSignal) => Promise<void>;
  /** Draws the design as an export does. */
  readonly render: (options: { readonly format: "png" | "jpeg"; readonly scale: 1 | 2 | 3; readonly signal: AbortSignal }) => Promise<Blob>;
  /** Why it can't be changed right now, or null. */
  readonly busy: () => string | null;
};

export type LiveProject<T> = {
  readonly id: string;
  readonly read: () => T;
  readonly apply: (project: T) => void;
  readonly busy: () => string | null;
};

export type DashboardTarget =
  | { readonly kind: "image" }
  | { readonly kind: "video"; readonly id: string }
  | { readonly kind: "motion"; readonly id: string | null };

export type LiveDashboard = {
  /** Loads the image editor out of sight if it isn't open. */
  readonly needImageEditor: () => void;
  readonly show: (target: DashboardTarget) => void;
};

type Editors = {
  image: LiveImage;
  video: LiveProject<StudioProject>;
  motion: LiveProject<MotionProject>;
  dashboard: LiveDashboard;
};

const editors: { [Slot in keyof Editors]?: Editors[Slot] | undefined } = {};

/** Waits for something the page does later, without asking again and again. */
export class Gate {
  private readonly checks = new Set<() => void>();

  /** Runs every waiting check. Call it whenever something may have changed. */
  poke(): void {
    for (const check of [...this.checks]) check();
  }

  /** Resolves with the first value `read` returns that isn't null. Rejects when it throws or `signal` ends. */
  wait<T>(read: () => T | null, signal: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
      const finish = (): void => {
        this.checks.delete(check);
        signal.removeEventListener("abort", abort);
      };
      const abort = (): void => {
        finish();
        reject(new DOMException("Cancelled", "AbortError"));
      };
      const check = (): void => {
        try {
          const value = read();
          if (value === null) return;
          finish();
          resolve(value);
        } catch (error: unknown) {
          finish();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };
      if (signal.aborted) { abort(); return; }
      this.checks.add(check);
      signal.addEventListener("abort", abort, { once: true });
      check();
    });
  }
}

const arrivals = new Gate();

/** Returns a function that takes the editor away again, unless another took its place. */
export function registerLive<Slot extends keyof Editors>(slot: Slot, editor: Editors[Slot]): () => void {
  editors[slot] = editor;
  arrivals.poke();
  return (): void => {
    if (editors[slot] === editor) editors[slot] = undefined;
  };
}

export function liveEditor<Slot extends keyof Editors>(slot: Slot): Editors[Slot] | null {
  return editors[slot] ?? null;
}

export function whenLive<Slot extends keyof Editors>(slot: Slot, signal: AbortSignal): Promise<Editors[Slot]> {
  return arrivals.wait(() => liveEditor(slot), signal);
}

/** A project was created or changed outside of its list. */
export const projectsChangedEvent = "capkit:projects-changed";

export function announceProjects(): void {
  window.dispatchEvent(new Event(projectsChangedEvent));
}
