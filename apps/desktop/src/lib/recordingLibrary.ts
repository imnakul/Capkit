import { recordingLibrarySchema, recordingLibraryStorageKey, type RecordingArtifacts } from "../domain/recording";

/** The recordings and imported videos CapKit knows about, newest first. */
export function readRecordingLibrary(): readonly RecordingArtifacts[] {
  const raw = window.localStorage.getItem(recordingLibraryStorageKey);
  if (raw === null) return [];
  try {
    const parsed = recordingLibrarySchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function addToRecordingLibrary(recording: RecordingArtifacts): readonly RecordingArtifacts[] {
  const entries = [recording, ...readRecordingLibrary()];
  window.localStorage.setItem(recordingLibraryStorageKey, JSON.stringify(entries));
  return entries;
}
