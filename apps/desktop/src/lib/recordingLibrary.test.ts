import { beforeEach, describe, expect, it } from "vitest";
import { recordingLibraryStorageKey, type RecordingArtifacts } from "../domain/recording";
import { spaceTogglesPlayback } from "./playbackKeys";
import { addToRecordingLibrary, readRecordingLibrary } from "./recordingLibrary";

const recording = (id: string): RecordingArtifacts => ({
  id, directory: "C:/one", videoPath: `C:/one/${id}.mp4`, cursorPath: null, systemAudioPath: null, microphonePath: null, cameraPath: null, cursorInVideo: false,
  width: 1920, height: 1080, fps: 30, durationSeconds: 4, stats: { paused: false, elapsedSeconds: 4, encodedFrames: 120, droppedFrames: 0, bytesWritten: 1 },
});

describe("the list of recordings", () => {
  beforeEach(() => window.localStorage.clear());

  it("puts the newest first and reads it back", () => {
    addToRecordingLibrary(recording("old"));
    addToRecordingLibrary(recording("new"));
    expect(readRecordingLibrary().map(({ id }) => id)).toEqual(["new", "old"]);
  });

  it("is empty when what was saved cannot be read", () => {
    window.localStorage.setItem(recordingLibraryStorageKey, "{broken");
    expect(readRecordingLibrary()).toEqual([]);
    window.localStorage.setItem(recordingLibraryStorageKey, "[{\"id\":1}]");
    expect(readRecordingLibrary()).toEqual([]);
  });
});

describe("Space", () => {
  it("keeps its meaning while typing and plays from anywhere else", () => {
    document.body.innerHTML = "<main><input id=text><input id=range type=range><p id=plain></p></main>";
    const at = (id: string): boolean => {
      const element = document.getElementById(id);
      if (element === null) throw new Error(id);
      return spaceTogglesPlayback(element);
    };
    expect(at("text")).toBe(false);
    expect(at("range")).toBe(true);
    expect(at("plain")).toBe(true);
  });
});
