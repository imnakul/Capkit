import { describe, expect, it } from "vitest";
import { setMediaTime } from "./studioMedia";

function media(state: { readyState: number; seeking: boolean; currentTime: number }): HTMLVideoElement {
  const video = document.createElement("video");
  let time = state.currentTime;
  Object.defineProperty(video, "readyState", { value: state.readyState });
  Object.defineProperty(video, "seeking", { value: state.seeking });
  Object.defineProperty(video, "currentTime", { get: () => time, set: (next: number) => { time = next; } });
  return video;
}

describe("setMediaTime", () => {
  it("seeks a ready element to the playhead", () => {
    const video = media({ readyState: 4, seeking: false, currentTime: 0 });
    setMediaTime(video, 5, false);
    expect(video.currentTime).toBe(5);
  });

  it("never restarts a seek that is still in flight", () => {
    const video = media({ readyState: 1, seeking: true, currentTime: 2 });
    setMediaTime(video, 5, false);
    expect(video.currentTime).toBe(2);
  });

  it("tolerates small drift while playing instead of seeking every frame", () => {
    const video = media({ readyState: 4, seeking: false, currentTime: 5 });
    setMediaTime(video, 5.2, false);
    expect(video.currentTime).toBe(5.2);
    const playing = media({ readyState: 4, seeking: false, currentTime: 5 });
    Object.defineProperty(playing, "paused", { value: false });
    setMediaTime(playing, 5.2, true);
    expect(playing.currentTime).toBe(5);
  });
});
