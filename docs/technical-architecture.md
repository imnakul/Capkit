# Technical Architecture

## Stack

- Tauri 2 desktop host
- Rust resident core and platform integration
- React, strict TypeScript, Vite, and Tailwind CSS capture surface
- Konva-backed typed annotation scene
- Zod validation at TypeScript IPC boundaries and Serde types in Rust
- pnpm workspace and Cargo crate

The OS webview is created for active UI and destroyed or hidden out of the resident path after completion. No bundled Chromium runtime is planned.

## Runtime responsibilities

### Resident core

- Tray lifecycle
- Global shortcut registration
- Single-instance enforcement
- Settings loading
- Capture-session orchestration
- Structured logging and crash-safe cleanup

### On-demand workers

- Display/window capture
- Scrolling capture and stitching
- Raster export and secure redaction
- Pinned windows
- On-screen presentation overlay with lazy, first-use magnifier/blur snapshot; screen capture and image encoding stay outside the common toggle path
- Later OCR, library indexing, and upload

## State machine

`Idle -> Triggered -> SnapshotReady -> Selecting -> Editing -> Exporting | SavePending -> Completed | Cancelled | Failed`

Transitions are explicit and validated. Terminal states release capture windows, image buffers, hooks, and temporary files before returning to `Idle`.

## Platform interfaces

- `CaptureBackend`: displays, snapshots, windows, and capture capabilities
- `GlobalShortcutBackend`: register, unregister, update, and conflict details
- `TargetDetectionBackend`: cached windows and optional semantic UI Automation regions at a point; pixel-color inference is excluded from the interactive hover path
- `ClipboardBackend`: image output and compatibility reporting
- `PinnedWindowBackend`: create and control pinned image windows
- `PermissionBackend`: inspect, request, and open platform permission settings
- `ScrollingCaptureBackend`: automatic/manual input and frame acquisition
- `ScreenRecordingBackend`: recordable sources, capability probe, and session start; sessions expose pause, resume, stats, and stop
- `AudioDeviceBackend`: capture-device enumeration and the default loopback endpoint
- `PointerTrackBackend`: cursor and click sampling for the duration of a recording
- `WindowCaptureExclusionBackend`: mark a window invisible to screen capture

Recording backends are registered as their own service rather than extending the capture backend, so the screenshot path and its tests stay unaware of recording.

Windows uses Windows Graphics Capture or DXGI as appropriate, Win32 shortcut/window APIs, and optional UI Automation. macOS will use ScreenCaptureKit. Linux will use XDG portals/PipeWire on Wayland and an X11 fallback.

The Windows scrolling worker is on-demand: it hides the capture WebView, sends bounded wheel input at the selected region, samples only that region, detects unchanged frames, removes a repeated sticky prefix from later frames, and performs overlap stitching off the UI thread. Manual fallback uses the same immutable frame/stitch pipeline but gives the user a short overlay-hidden interval to move the underlying scroll container. Temporary stitched previews remain within the scoped CapKit session directory and are runtime-validated before completion.

The on-screen presentation mode is a distinct `onscreen` Tauri window with a small native lifecycle state (`Idle`, `Preparing`, or `Active`). The shared global-shortcut registry toggles it. Live desktop is the default and reveals the transparent WebView without capture work; magnifier and blur lazily request and reuse one raster when first invoked. The optional frozen-frame mode captures and preloads one validated monitor snapshot while the window remains hidden, then renders that frame beneath the vector annotations. Spotlight and the press-and-hold presentation laser remain transient WebView layers in both modes; laser samples never enter scene history and are discarded together on pointer release/cancel. Exit by the same shortcut, `Escape`, or a native close request destroys the window, cancels the temporary capture session, and deletes any snapshot.

The recorder remains a separate Tauri dock excluded from capture. Display and region use a display frame pool with a GPU crop. Window mode targets the selected HWND and fits changes in content size onto a fixed encoder surface. The active clock starts with the first screen frame and excludes pauses. WASAPI packet timing is aligned to that clock, and cursor samples spool to disk in the existing versioned sidecar format. Webcam media records separately with a start offset and bounded IPC writes. Stop mixes available audio sidecars with the compressed H.264 video through Media Foundation before publishing the MP4.

Studio is one dashboard section (`StudioPage`) with an image side (`ShowcaseView`) and a video side (`StudioView`) that share the scene settings. The image side stays mounted while hidden; the video side closes to release its decoders and graphics context. Versioned local drafts refer to source ranges. Preview and export share timeline mapping and the Canvas2D compositor. Each path holds the active clip and the overlapping clip during a crossfade. WebCodecs and the GIF writer send bounded export chunks to a native temporary file, with a disk-backed retry for size targets and a native audio mix before final save. See [the recorder and Studio spec](specs/recording-and-studio.md).


Motion (`MotionView`) is a lazy chunk of its own and holds nothing until it is opened. A project is a list of shots plus a style; `domain/motionCamera` turns a time into a camera pose with no drawing involved. Flat pictures, devices and backdrops come from the same Canvas2D compositor as Studio, and `lib/motionRenderer` places them in space with a small WebGL 2 renderer. `domain/glb` reads the downloaded 3D models and rejects malformed files. Preview and export call the same renderer, and export uses the same native session as Studio (`lib/exportSession`). A shot's `pace` says how its simple controls become keyframes: `fixed` is the timing films had before it could be set, and the value a stored shot without the field gets; new shots use `smooth`. A keyframe marked `through` is passed at speed instead of stopped at.

AI control lets AI apps on the same computer use CapKit through the Model Context Protocol. The AI app starts `capkit-desktop.exe --mcp`, a helper without a window that speaks the protocol on standard input and output and passes calls over a named pipe that only the same Windows user can open. The pipe exists only while the switch is on. `services/ai_control` tracks connections, requests, progress and cancellation; the dashboard page runs the tools (`src/ai`), because Studio and Motion render there. Its code loads only while the switch is on, and it also works while the window is hidden. Open editors register themselves in `lib/liveEditors`, so an AI edit goes through the same undo history as the user's; every edit carries the version it was based on and is refused if the project changed since. `ai-tools.json` is generated from the page's Zod schemas and is checked by a test.

## Shared models

Every capture contains physical bounds, logical bounds, scale factor, display identity, rotation, cursor inclusion, pixel format, color space, and immutable raster identity.

The versioned annotation scene uses discriminated unions. Shapes store source-space coordinates so scaling the preview does not alter export geometry. Raster filters reference regions and parameters; they do not mutate the source before export.

## Image transport

Do not send large captures as JSON or base64. A session registers an in-memory raster resource with an opaque identifier and exposes it through a scoped custom protocol. The webview renders that resource while commands exchange small typed metadata. Export returns an opaque result identifier or writes directly through the Rust backend. Selected-region Copy & Save renders one native `RgbaImage`, passes that same value to the clipboard and atomic PNG writer, and retains it in native session state only when a save-only retry is required.

## Storage

- Pinned windows load plain `index.html`, route by their native `pin-*` window label, and resolve their image through an in-memory native registry; filesystem paths are never transported as application-URL query strings.
Phase 1 stores settings and user-requested exports only. A small native storage preference persists the default save directory so resident shortcut workflows do not depend on a running WebView. Selected-region Copy & Save, Toolbar Save, scrolling Save, pinned-image Save, and direct Capture & save all resolve collision-safe PNG filenames through this same service. The selected-region service serializes completion and cancellation per session, removes failed partial files, and retains a copied raster only across an explicit save-pending retry. The dashboard enumerates the configured directory only when opened or when a native save event arrives, and generates bounded thumbnails under the temporary CapKit directory; it does not poll or create a database. Temporary session resources are memory-backed where possible and deleted on terminal state. The later full local library will use SQLite metadata while originals remain normal files.

The WebView bundles Caveat Variable for inline annotation editing, while Rust embeds the matching OFL-licensed TTF at compile time so native Copy, Save, and Pin exports do not depend on a user-installed font. Dashboard windows remain hidden through lazy frontend bootstrap and invoke a native ready command after their first styled frame.

Windows UI Automation scans run on a blocking worker rather than Tauri's UI/IPC thread, following Microsoft's threading guidance. Results are cached as plain rectangles for one capture session and ranked smallest-first within the actual topmost underlying window.

When accessibility metadata is absent or too coarse, a dependency-free visual fallback flood-fills bounded, near-uniform regions around several cursor-adjacent seeds in the immutable raster. It rejects tiny, sparse, screen-sized, and over-budget regions, caches successful rectangles and quantized misses for the session, and never runs while idle. This improves browsers and custom canvases without adding OpenCV-sized resident or package overhead.

Dashboard shell actions canonicalize every requested image against the configured save directory before opening or deleting it. Windows `ShellExecuteW` launches the default viewer and retries with the Open With verb when no association exists. Delete remains an explicit, confirmed, permanent local operation.

Scrolling overlap detection uses a bounded coarse search followed by single-pixel refinement around the best candidate. Each score samples at most a fixed row/column grid, avoiding the previous quadratic work as selection height increases.

## Browser link and notes (Provisional, Phase 2)

- `BrowserLinkService` (Rust, `tokio-tungstenite`) listens on 127.0.0.1 only while "Developer tools" is on. Pairing uses a one-time 6-digit code (2 minutes, 5 guesses) and returns a token stored in `browser-link.json`. The webview never sees tokens.
- The protocol is versioned and mirrored in `packages/devtools-protocol` (Zod) and Serde. Requests are `hitTest`, `inspect` and `findSensitive`, each with a timeout and a size-mismatch guard.
- `CaptureService` asks the extension first for a hovered browser viewport and falls back to Windows accessibility for that lookup only.
- `services/notes.rs` stores notes in SQLite (WAL, opened lazily on the first notes command). Every notes command first checks that Developer tools is on.
- Status reaches the UI through the `browser-link://status` event, which includes `pairingLocked` after five wrong codes.

## Security and privacy

- No capture pixels leave the device in Phase 1.
- No account or telemetry is required.
- Logs exclude pixels, recognized text, paths unless necessary, and clipboard contents.
- IPC capabilities are scoped to the capture window and active session.
- Export paths are validated and writes are atomic.
- Secure redaction is rasterized before any output leaves the export pipeline.

## Packaging and rollout

Build a complete Windows reference behind shared traits, then implement macOS and Linux adapters without changing domain contracts. The root `bundle:windows` script produces the Windows NSIS installer; `bundle:store` assembles the Tauri executable as a full-trust Desktop Bridge MSIX and `.msixupload` using the reserved Partner Center identity; generic `bundle` builds the formats configured for the host OS. Native bundles must be built, signed where the distribution channel requires it, and acceptance-tested on their target platform. CI eventually builds and tests each platform; hardware and compositor matrices remain required before claiming support.
