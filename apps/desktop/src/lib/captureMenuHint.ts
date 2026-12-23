const HINT_KEY = "capkit.capture-menu-hint.v1";

/** True once the user has opened the capture menu, so the "Right-click for tools" hint can stay away. */
export function captureMenuHintSeen(): boolean {
  try {
    return window.localStorage.getItem(HINT_KEY) === "seen";
  } catch {
    return false;
  }
}

export function markCaptureMenuHintSeen(): void {
  try {
    window.localStorage.setItem(HINT_KEY, "seen");
  } catch {
    // Without storage the hint simply shows again next time.
  }
}
