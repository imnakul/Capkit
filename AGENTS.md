# Capkit Agent Rules

These instructions apply to every change in this repository.

## Source of truth

Read [README.md](README.md) and the relevant document in [docs](docs) before changing behavior. Update documentation in the same change whenever a decision, interface, user flow, feature phase, performance budget, or commercial assumption changes.

Use these labels consistently:

- **Confirmed:** approved product or engineering direction.
- **Provisional:** a working assumption that requires validation.
- **Think Later:** deliberately excluded from the active phase.

## Product boundary

Phase 1 must preserve the direct workflow: shortcut, select, edit in place, complete, disappear. Do not introduce a dashboard, local library, account requirement, cloud dependency, full editor window, or mandatory telemetry into the Phase 1 capture path.

The resident process must remain small. Load capture, editing, scrolling, and export workers only when invoked. Do not add polling loops.

## Engineering rules

- Strict TypeScript. No `any`. Avoid assertions; explain unavoidable assertions inline.
- Explicit return types for functions and React components.
- Runtime-validate IPC and external inputs with Zod on the TypeScript side and typed Serde structures in Rust.
- Keep UI, domain state, and platform integration separate.
- Keep platform-specific code behind Rust traits in `platform` modules.
- Preserve physical-pixel and logical-coordinate distinctions.
- Redaction exports must permanently rasterize protected regions.
- Interactive controls require semantic elements, accessible names, visible focus, and keyboard behavior.
- Use Tailwind utilities for UI styling; reserve CSS for global tokens or capabilities Tailwind cannot express clearly.
- Add tests for geometry, state transitions, serialization, keyboard flows, and platform boundary behavior.

## Required verification

Before declaring a code task complete, run and fix all failures from:

```powershell
pnpm.cmd typecheck
pnpm.cmd lint:fix
pnpm.cmd test
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml --check
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

Also verify affected components, multi-monitor/DPI-sensitive geometry, loading, empty, error, disabled, success, cancellation, and keyboard states.

## Code Review Rules

### Desktop: Electron security (skip if not Electron)

- [P0] Every `BrowserWindow` and `WebContentsView` keeps `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, and `webSecurity` on.
- [P0] The preload script exposes small, named functions through `contextBridge`, never `ipcRenderer`, `require`, `fs` or `shell` directly.
- [P0] Main-process IPC handlers check the sender and validate every argument (types, paths inside allowed folders, URLs).
- [P0] `shell.openExternal` and navigation allow only expected `https:` URLs; `will-navigate` and `setWindowOpenHandler` deny everything else.
- [P0] No remote code loads in a window with Node access, and a Content Security Policy is set.

### Desktop: Tauri security (skip if not Tauri)

- [P0] Capabilities grant only the commands and scopes each window needs. No wildcard windows. Filesystem, shell and HTTP scopes are narrow.
- [P0] A Content Security Policy is set, `freezePrototype` is on, and updater artifacts are signed.
- [P0] Rust commands validate every argument that comes from the webview.

### Desktop: responsiveness and lifecycle

- [P1] No synchronous file, network or heavy CPU work on the main or UI thread (Electron main process, Tauri main thread, WinUI/WPF UI thread). It freezes every window.
- [P1] A second launch focuses the running app or passes its arguments to it (single instance).
- [P1] Quit, restart for update, sign-out and shutdown flush pending writes, stop recordings safely, and end child processes (no orphan helper or ffmpeg processes).
- [P1] Sleep and wake, screen lock and network changes do not leave the app stuck; timers and connections recover.
- [P1] After a crash, the app restores the previous state where possible. Crash reports contain no personal data or file contents.

### Desktop: Windows, displays and overlays (tray, notch, floating UI)

- [P1] Positions and sizes are correct at 100%, 125%, 150%, 175% and 200% scaling, and across monitors with different scaling.
- [P1] Adding, removing or rearranging monitors, or changing resolution while running, never leaves a window off-screen. Monitors to the left of or above the primary (negative coordinates) work.
- [P1] The taskbar on any edge, an auto-hiding taskbar, and full-screen apps or games are handled; overlays do not steal focus or block input unexpectedly.
- [P1] Always-on-top and click-through windows can still be closed or turned off by the user.
- [P1] New UI supports light, dark and high-contrast themes.
- [P1] File paths handle spaces, non-ASCII user names, OneDrive-redirected folders, long paths, read-only or locked files, and a full disk.

### Desktop: permissions, install and update

- [P1] OS permissions (camera, microphone, screen recording, accessibility, notifications) are requested when needed. Denied or revoked permission shows the user how to fix it instead of failing silently.
- [P0] Auto-update verifies signatures. A failed or interrupted update leaves the current version working.
- [P1] Settings and data from older versions migrate on first launch, and a downgrade does not corrupt them.
- [P1] Uninstall removes start-up entries and background processes.

### Mobile (skip if not mobile)

- [P1] Going to the background, the OS killing the process, permission revocation, low memory, rotation and switching apps mid-operation keep user data and restore state.

<!--
ADD-ON: Screen recording, camera/mic recording, screenshots and video editing (browser and native)
- Save as AGENTS.md inside the recorder/editor folder (e.g. src/recorder/AGENTS.md, src/editor/AGENTS.md).
- Single-folder repo: paste the ### sections under "## Code Review Rules" in the root AGENTS.md.
-->

## Code Review Rules

### Media: permissions and devices

- [P1] Camera, microphone and screen-capture requests handle each failure on its own, with a message and a next step: permission denied, picker closed by the user, no device, device in use by another app, unsupported constraints, and capture not supported in this browser or OS.
- [P1] Permission revoked, a device unplugged, or the user pressing the browser or OS "Stop sharing" control during recording (track `ended` event) stops the recording cleanly and keeps what was recorded.
- [P1] Switching camera, microphone or screen mid-session works, or is clearly disabled while recording.
- [P1] A missing microphone or missing system audio does not block video-only recording unless audio is required, and the user is told.

### Media: recorder state machine

- [P0] Recording has explicit states (idle, requesting permission, ready, recording, paused, stopping, finalizing, saved, failed). Every action checks the current state, so start while recording, stop twice, pause while idle and double-clicks cannot throw or create a second recorder.
- [P1] `new MediaRecorder(...)` is wrapped in try/catch and `onerror` is handled. The MIME type is chosen with `MediaRecorder.isTypeSupported` from an ordered fallback list (MP4/H.264 for Safari, WebM for Chromium and Firefox), and later code uses the type that was actually produced.
- [P1] If the encoder fails after recording starts, the code falls back to another codec, or stops and keeps the data already captured.
- [P1] Native capture: when a hardware encoder is unavailable it falls back to software encoding, and GPU or driver errors are reported, not ignored.

### Media: never lose a recording

- [P0] Recorded data is written in pieces as it arrives (timeslice chunks to IndexedDB, OPFS or disk, or segment files in native apps), so a crash, tab close, out-of-memory or power loss keeps everything up to the last piece.
- [P0] Partial recordings left by a crash are detected and offered for recovery on the next launch.
- [P0] Local recording data is deleted only after the save or upload has finished and been confirmed.
- [P1] Closing the tab or window, or quitting, while recording or with unsaved edits warns the user first.
- [P1] Uploads are chunked, resumable and retried, with real progress. A dropped connection does not restart the upload from zero or lose the file.

### Media: releasing resources

- [P1] Stop, cancel, error, unmount, window close and navigation all stop every MediaStream track (the camera and mic lights turn off), close AudioContexts, revoke object URLs, remove listeners, cancel animation frames, and end workers and ffmpeg processes.
- [P1] Memory stays flat during long recordings and exports: chunks are flushed, not kept in one array for the whole session.
- [P1] Free disk space is checked before long recordings and exports. A full disk mid-write stops safely with a message.
- [P1] Files over 2 GB and 4 GB work (no 32-bit size math, no assumption that the whole file fits in one Blob or in memory).

### Media: output correctness

- [P1] Saved files show the correct duration and can be seeked (browser WebM output usually needs remuxing to add duration and seek data), play in common players, and use the file extension that matches the container.
- [P1] Audio and video stay in sync over long recordings and after pause and resume.
- [P1] Hidden or background tabs throttle timers and `requestAnimationFrame`, which freezes canvas-based compositing and previews. Recording keeps working in that case, or the user is warned.
- [P1] A resolution or window-size change mid-capture, a captured window that closes or minimizes, and protected content that records as black frames are all handled.
- [P1] The app's own overlay, recording controls and notifications are left out of the capture unless the user turns them on.

### Media: screenshots

- [P1] Region selection and coordinates are correct on high-DPI, mixed-DPI and multi-monitor setups, including monitors at negative coordinates.
- [P1] Clipboard write failures, file-name collisions, very large captures (canvas size limits) and save folders that cannot be written are handled.

### Media: editor

- [P1] Trim, cut, split, merge and speed changes handle the boundaries: zero-length clips, start at or after end, a cut at 0 or at the very end, overlapping clips, deleting the last clip.
- [P1] Undo and redo restore the exact previous state for every kind of edit. Autosave never replaces a good project file with a broken one (write to a temp file, then rename).
- [P1] Inputs with different resolutions or frame rates, rotation metadata (portrait phone video), variable frame rate, audio only, video only, or an unsupported codec produce correct output or a clear error.
- [P0] Export never changes or deletes the source media. Cancel or failure mid-export removes temp files and leaves the project usable.
- [P1] Export progress is accurate and always ends in done, failed or cancelled. The exported file matches the preview (timing, crops, audio levels).

### Media: privacy

- [P0] Nothing recorded is uploaded, shared or sent to a third party (including AI services) without an action by the user or a documented setting.
- [P1] A visible indicator shows whenever recording is active.

### Media: tests

- [P1] Changes to recorder or editor logic include tests for state transitions and failure paths. Browser flows can run end-to-end with fake media devices (for example Chromium's fake-device flags with Playwright).

## Project profile

- Preset: 6 — Custom (set 2026-09-24)
- Project types: desktop application, landing page
- Collaboration: solo
- SocratiCode: requested; unavailable and not indexed in the current tooling
- Tests: Y · Logger+IDs: N · Changelog+Decisions: Y · Public changelog: Y · docs/: Y
- Git: auto-commit Y · auto-push N · branches: feature branches + PRs
- Analytics: none · Feature flags: Y · CI on every PR: Y · Error tracking: none · Review bot: none
- Perf suggestions: suggest
- Legacy patterns to avoid: none identified; follow the current repository conventions
- Local-only profile: this repository keeps personal working preferences out of tracked project files.

## Project docs

| File                                                   | Read when                                                            |
| ------------------------------------------------------ | -------------------------------------------------------------------- |
| `CHANGELOG.md`                                         | Resuming work or investigating a regression                          |
| `CHANGELOG-PUBLIC.md`                                  | Shipping a user-visible change                                       |
| `docs/DECISIONS.md`                                    | Recording a setup or engineering tradeoff                            |
| `docs/PLAN.md`                                         | Starting or resuming a task                                          |
| `docs/FEATURES.md`                                     | Touching a feature or reviewing feature state                        |
| `docs/NOTES.md`                                        | Debugging unusual behavior or integrating an API                     |
| `docs/DESIGN.md`                                       | Before a UI change                                                   |
| `docs/decision-log.md`                                 | Before a product or architecture decision; canonical product history |
| `docs/feature-roadmap.md` and `docs/current-status.md` | Touching a feature; intended scope and actual implementation         |
| `docs/brand-marketing-handoff.md`                      | Brand and visual-direction work                                      |

The repository `AGENTS.md`, `README.md`, and `docs/README.md` remain the shared source of truth. Follow their stricter requirements when they differ from this local profile.
