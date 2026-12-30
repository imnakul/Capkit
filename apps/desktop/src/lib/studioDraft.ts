import type { RecordingArtifacts } from "../domain/recording";
import { newStudioProject, readStudioProject, type StudioProject } from "../domain/studioProject";
import { defaultVideoScene, storedVideoScenesSchema, videoSceneStorageKey } from "../domain/videoScene";

/** The edit of a recording as it was left, or a new one. */
export function loadStudioDraft(source: RecordingArtifacts): StudioProject {
  const stored = readStudioProject(window.localStorage, source.id);
  if (stored !== null) return stored;
  let scene = defaultVideoScene(source.durationSeconds);
  try {
    const raw = window.localStorage.getItem(videoSceneStorageKey);
    const legacy = raw === null ? null : storedVideoScenesSchema.safeParse(JSON.parse(raw) as unknown);
    if (legacy?.success === true) scene = legacy.data[source.id] ?? scene;
  } catch {
    // A corrupt legacy preference must not prevent opening the original clip.
  }
  return newStudioProject(source, scene);
}
