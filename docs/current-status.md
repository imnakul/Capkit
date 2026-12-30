# Current Implementation Status

**Checkpoint date:** 2026-09-26

**Overall state:** Phase 1 vertical slice in progress

**Latest Windows artifact:** CapKit `0.1.1` x64 NSIS installer built 2026-07-27 at 3.57 MiB. The optimized executable is 11.01 MiB; this local artifact is not code-signed.

This document records what exists in the runtime today. The roadmap remains the source of truth for intended scope; this page prevents planned features, settings, or extension interfaces from being mistaken for completed behavior.

**Confirmed product name:** CapKit. Tagline: “The lightweight desktop toolkit to capture, record, and showcase.” Windows 11 is the only currently supported and physically tested platform; macOS, Ubuntu, and Fedora remain provisional rollout targets.

## Working reference slice

### Application shell and lifecycle

- **Implemented:** Tauri 2, Rust, React, strict TypeScript, Vite, Tailwind CSS, ESLint, Vitest, and pnpm workspace foundation.
- **Implemented:** Lightweight native system tray with capture, dashboard, and quit actions.
- **Implemented:** Capture/editor windows are created on demand and torn down after completion or cancellation.
- **Implemented, awaiting manual checks:** Copies wait up to one second for a busy clipboard and then name the app holding it, when Windows knows it. On Windows, pictures are encoded before the clipboard is opened and decoded after it is closed.
- **Implemented:** Escape cancels capture and returns control to the normal desktop.
- **Implemented, awaiting manual checks:** Pile (Alt+Shift+T). The shortcut shows or hides a floating glass tray; hiding keeps the images and only the X empties it. Copied images (pictures and image files) and dropped ones join while it is on screen (SVGs are drawn as PNGs; Studio, backgrounds, mockups, Motion and the AI tools open SVGs too), and Q in a capture adds the selection, opening the tray if needed. Copy, Save and Copy & Save take the ticked images, or all, and the tray stays open unless a setting says otherwise. Enlarge, or a click on an image, grows it into a scrolling row in the middle of the screen. Nothing is read from the clipboard unless the tray is on screen. Spec: [pile](specs/pile.md).
- **Implemented:** A local dashboard that indexes compatible images in the configured save folder, displays its path, and uses cached local thumbnails. Users can open the folder, open an image through its Windows default handler (with Open With fallback), and right-click for View, disabled-until-configured Cloud upload, Open in Studio, or confirmed permanent deletion. Clipboard-only captures are never indexed.
- **Implemented:** The dashboard sidebar is ordered Screenshots, Screen record, Studio, Motion, Settings. Screenshots is the saved-capture library and Screen record holds the recordings. Studio styles both, with an Image / Video switch: Edit on a recording opens the video side, and Recordings returns to the list. A check in the running app is pending.
- **Implemented:** The resident service creates `Pictures/CapKit` on startup, migrates the prior default folder when present, and uses `CapKit_` filenames for toolbar, scrolling, pinned, and direct save workflows.
- **Implemented:** Cloud remains a centered `Coming Soon...` placeholder; Studio's image side is a full-width scene builder with saved-capture selection, independently adjustable top/right/bottom/left padding (plus linked mode), background and frame visibility toggles, live background/radius controls, browser/glass frames, drawn device mockups shared with video (six unbranded, ten real models) or the user's own mockup image, direct image dragging plus zoom/position/tilt/depth, shadows, effects, title/note layers, and local preset save/reset.
- **Implemented:** A repeatable x64 Microsoft Store pipeline builds a full-trust Desktop Bridge `.msix`, symbols, and `.msixupload` with the reserved Partner Center identity. MakeAppx semantic validation and the initial Windows App Certification Kit run pass overall; interactive packaged-runtime checks remain required through a locally trusted build or private Store flight.
- **Implemented:** Release executables use the Windows GUI subsystem, preventing an empty terminal window from appearing when an installed build starts. Debug builds retain console output, and the Store packager rejects any future console-subsystem executable.
- **Implemented:** The Store package uses a manifest startup task for Open at startup, chosen at runtime by package identity. The unpackaged build keeps its sign-in entry. When the user or a policy controls the task, Settings locks the switch and explains why. The package declares the microphone and webcam capabilities, and ships `LICENSE.txt` and generated third-party notices. Physical packaged-runtime testing is still pending.
- **Implemented:** Self-hosted Plus Jakarta Sans for interface text and JetBrains Mono for shortcuts, dimensions, color values, and technical data.
- **Implemented:** The dashboard window remains native-hidden through WebView bootstrap and is revealed only after its first styled React frame, preventing the repeated white startup flash.

### Capture and selection

- **Implemented:** Configurable primary global capture shortcut with conflict feedback.
- **Implemented:** Frozen-screen capture surface for the Windows display under the pointer, including negative-origin monitor selection.
- **Implemented:** Smooth free-rectangle selection, selection resize handles, and click-drag movement after selection.
- **Implemented:** Window hover highlighting and click selection.
- **Implemented, physical validation pending:** Optional inner-control detection uses Windows UI Automation in applications that expose accessibility rectangles. A bounded, cached screenshot-only visual-region fallback now highlights stable browser/page rectangles when DOM/CSS is not exposed; it deliberately returns geometry rather than pretending to know live browser semantics. Browsers and custom canvases still need physical tuning.
- **Implemented:** Toggleable crosshair, dimensions, magnifier, snapping, window detection, overlay tint, and custom capture cursor preferences. The configured high-contrast cursor remains active inside the selected frame and over capture controls instead of falling back to an invisible white hand cursor. Drawing tools show a small crosshair with the tool's icon.
- **Implemented:** Start with setting: the last used tool, Select, or a favourite is selected once the area is ready.
- **Implemented:** Adaptive toolbar placement near the selected region, including edge-of-screen handling.

### Enhancements and fixes (0.3.x)

- **Implemented:** One CapKit process. A second launch focuses the dashboard instead of starting another (release builds; `tauri-plugin-single-instance` pinned to 2.4.5 for the same `webview2-com` reason as the updater).
- **Implemented:** Folder paths shown in Settings drop the Windows `\\?\` prefix.
- **Implemented:** Screenshots page: a Copy button on every card, Copy in the context menu, Ctrl+C on a focused card, and drag a card out to another app (native file drag after 5 px of movement).
- **Implemented:** The capture overlay fades in and out; reduced motion skips it. The earlier overlay motion setting was removed.
- **Implemented:** Settings → Screenshots shows or hides each finishing action and places each Individual-mode tool and each action in the horizontal or vertical toolbar. Group mode keeps groups horizontal.
- **Implemented:** Context menu toolbar mode: no bars around the selection, and a glass menu that opens by itself once per capture (optional), then on right-click or the Menu key. Its style options can be hidden. Settings offers an Icon panel or a List with submenus. Checked with component tests and browser screenshots; a check in the running app is pending.
- **Implemented:** Annotations stay fixed on screen when the selection is moved or resized.
- **Implemented:** Capture toolbar is one card. Individual mode shows a style row only for tools that have style. Group mode opens on click, remembers the last tool per group, and Escape closes the open row before it cancels the capture. The toolbar is positioned from its measured size.
- **Implemented:** In-app updates. Launch check, sidebar notice, tray item, Settings → General → Updates. The release workflow publishes the signed installer, its `.sig` and `latest.json`. The updater key pair exists (public key in `tauri.conf.json`, private key and password in GitHub secrets). 0.4.0 is the first signed release; 0.3.0 and earlier carry a placeholder key and must be updated by hand once.
- **Investigated, not fixed:** The pointer that sometimes does not move over the overlay. See the implementation report in `docs/specs/enhancements-and-fixes.md`.

### Browser devtools (Provisional, Phase 2)

- **Implemented, awaiting manual checks:** Settings → Developer holds the "Developer tools" switch, pairing code, paired browsers and the "Get the extension" steps. The listener opens only while the switch is on.
- **Implemented:** the extension answers hover and Find sensitive text for the window under the pointer. If it cannot answer, CapKit falls back to Windows accessibility for that one lookup, and `ui_region_at` is not called when the extension returned elements (counted in a test).
- **Implemented:** the Note tool (shortcut N, shown only with Developer tools on) pins numbered notes; in Select, clicking a pin reopens its comment. Once a capture has a pin, Copy, Save and Copy & Save (C, S, A, and Enter) write the note's Markdown plus a screenshot instead of a plain image, and the Notes tab lists them. Clicking a note opens it in full (screenshot and complete Markdown). Notes commands return "Developer tools is off" when the switch is off.
- **Implemented:** when the extension has no details, a note falls back to the hovered element's role, name and screen-pixel box.
- **Implemented, awaiting manual checks:** Pick and comment in the extension (Alt+Shift+C, popup button, right-click → CapKit). Copy writes compact plain text: a two-line header an agent can follow, then one item per pick (a note, or none to just point the element out). Picks last until the page reloads. Spec: [pick-and-comment](specs/pick-and-comment.md).
- **Implemented, awaiting manual checks:** Font (Alt+Shift+F) and Colour (Alt+Shift+K) tools in the extension, and the dashboard-style restyle of the popup and page panels with bundled Geist. Same spec.
- **Pending:** manual checks in Aside and Chrome, and the release binary size measurement for the SQLite dependency.

### In-place annotation and completion

- **Implemented:** Versioned, serializable annotation scene model with undo and redo.
- **Implemented:** Line, smooth curved arrow, rectangle, ellipse, highlighter, freehand pencil, spotlight, counter, live source-backed blur and pixelation previews, blackout, and inline text tools.
- **Implemented:** Existing annotations are selectable in capture mode, show a boundary and local delete action, and can be dragged to a new position without undoing the scene.
- **Implemented:** Text placeholders select on first click, edit in place on the next click, commit before a subsequent placeholder is created, and expose a local delete action; Caveat is bundled for matching live and native exports.
- **Implemented:** User-configurable Individual, Group and Context menu toolbar modes. Individual mode exposes every tool as its own toggle. Group mode uses ordered rows as enabled toolbar slots, treats the first tool as the group default, and supports drag/reorder, row add/remove, and a disabled-tool pool.
- **Implemented:** Hover-revealed grouped tools with consistently white submenu icons, animated primary indicators, an options-first contextual rail, separated quick-color rings, default color/stroke size, and a submenu that glides horizontally between toolbar slots while flipping/clamping at viewport edges.
- **Implemented:** Copy image, selected-region Copy & Save, save image, scrolling capture, pin, and cancel completion actions.
- **Implemented, physical validation pending:** Eyedropper. In the capture overlay, `I` copies the snapshot colour under the pointer as `#RRGGBB` and `Shift+I` as `rgb(r, g, b)`, read from the frozen snapshot at physical pixels; the overlay stays open.
- **Implemented, Windows only:** Copy text. The completion rail runs the built-in `Windows.Media.Ocr` engine (offline, no download, the user's installed language packs) on the raw selection, upscaling small text 2× first, and copies the lines. Empty results keep the capture open; a missing OCR language points to Windows language settings. The action is hidden where OCR is unavailable.
- **Implemented, Windows only:** Find sensitive text. The same OCR pass returns word boxes; per-line matchers find provider token prefixes and JWTs, Luhn-valid card numbers, emails, 10–15 digit phone numbers, and high-entropy strings. The user reviews the findings (all checked) and applies them as blackout annotations in one undo step, which are rasterised into the export. OCR misreads make this a safety net, not a guarantee, and the panel says so.
- **Implemented:** Save & open in Studio. The completion rail saves the capture, then opens it on Studio's image side with the starred default style applied. Only files inside the save folder are accepted, and a dashboard built for the request still receives it.
- **Implemented:** Configurable `C`/`A`/`S` capture-mode shortcuts complete Copy/Copy & Save/Save from the selected region; global shortcuts and scrolling-capture actions remain separate. Invalid or duplicate persisted local keys are repaired deterministically, while new writes reject collisions.
- **Implemented:** Completion buttons show configured capture-mode keys as compact badges, use one native click activation for mouse, touch, Enter, and Space, and expose a combined action with a distinct icon composition and valid `aria-keyshortcuts`.
- **Implemented, physical validation pending:** Copy & Save renders once in Rust, copies before atomically saving identical pixels, emits one saved event after rename, serializes duplicate completion and Escape against the native session, and retains only the rendered raster for save-only retry after a post-copy file failure.
- **Implemented, manual validation pending:** Smart select (W) snaps a box (Alt: ellipse) to the element under the pointer using the frozen-snapshot detector, plus UI Automation when Detection > controls is on. Line styles, rounded corners and edit-without-switching-tools work in Capture and Screen Draw. Sketch levels (Neat/Loose/Wild) and hatch, cross-hatch, zigzag and dots fills work in Capture, export and Screen Draw. Enter-to-add is not built.
- **Implemented:** Rust-side export composition that combines the immutable capture with the annotation scene.

### Pinning and preferences

- **Implemented:** Always-on-top pinned capture window with explicit routing, visible image content, resize, rotation, opacity, lock, bitmap copy, save, Escape/button close, and temporary-file cleanup.
- **Implemented:** Locally persisted appearance and capture preferences validated at the TypeScript boundary.
- **Implemented:** Light and dark dashboard themes, selectable accent, up to five quick colors plus custom colors, Individual/Group/Context menu toolbar composition with WebView-safe pointer dragging and keyboard reordering, shortcut editing, overlay tint, startup behavior, and cursor settings.
- **Implemented:** Settings is split into four task tabs — General (startup, save location, theme accent), Screenshots (capture toolbar, colors and default size, detection and overlay, capture cursor, scrolling), Screen Draw (on-screen toolbar) and Shortcuts — behind a sticky sliding-pill tab bar. Each tab opens with its first section expanded and the rest collapsed, any number of sections can be open at once, and the tab and section state resets when the dashboard window reloads.
- **Implemented:** Cursor choices use the exact capture cursor while hovering their Settings cards, including the selected size and accent color.
- **Implemented, physical validation pending:** A configurable global shortcut toggles an on-demand transparent on-screen presentation layer on the display under the pointer. Live desktop is the default; Settings can instead preload a frozen frame, with automatic recovery to live mode if capture fails. Its bottom dock includes pencil, text, rectangle, ellipse, arrow, spotlight, magnifier, a press-and-hold presentation laser, Save screen (`S`), eraser, snapshot-backed blur, undo, redo, and undoable Clear. Save screen captures the composed monitor with annotations while keeping the session open; its own controls are hidden briefly. Settings owns unique optional number keys and Ring/Laser/Precision/Crosshair cursor presets. The same shortcut or `Escape` destroys the overlay and cleans its temporary snapshot.
- **Implemented:** Screen Draw Text visibly arms placement, opens a focused in-place editor on the next canvas click, isolates editor events from the drawing surface, and commits once. Screen Draw opens with a Select tool that moves, resizes and deletes committed drawings. Cursor/draft rendering is animation-frame coalesced; the laser dot and trail update SVG elements without per-move React renders, and released trails fade out. Static scene and dock layers avoid cursor-only rerenders. Capture waits for its frozen backdrop to decode and paint before revealing the surface, with a bounded fallback.

### Quality coverage

- **Implemented:** Frontend tests for settings migration/conflicts, selection behavior, combined completion states, keyboard exclusions, duplicate activation, stale-response handling, toolbar interaction, geometry, scene history, and scrolling-image stitching.
- **Implemented:** Rust tests covering combined render/clipboard/save ordering, identical decoded pixels at non-unit scale, secure redaction, render/clipboard/save failures, repeated save-only retry, duplicate IPC, cancellation races, partial cleanup, collision-safe naming, capture/export helpers, platform contracts, settings, pins, scrolling stitching, and related native behavior.
- **Implemented:** Type checking, ESLint, production build, Rust formatting, Clippy, and Rust test commands are part of the required checkpoint verification.

## Partial implementations and Phase 1 gaps

- **Partial:** Capture now targets the display under the pointer and has geometry tests for negative origins and shared monitor edges. Physical mixed-DPI hardware validation, cross-monitor selection, and HDR/SDR handling remain.
- **Partial:** Blur and pixelation have interactive previews and export support, but secure-redaction golden-image coverage across scaling modes remains required before making a security guarantee.
- **Implemented:** Capture, capture-and-copy, and capture-and-save shortcuts are registered together, execute distinct native workflows, and atomically restore prior bindings after a conflict.
- **Implemented:** A persistent native default save directory is shared by toolbar Save, scrolling Save, pinned-image Save, and the direct Capture & save shortcut. The setting uses a native folder picker and survives dashboard/WebView teardown and application restarts.
- **Partial:** Pinning loads the application entry by native `pin-*` window label, renders/copies/saves bitmap data, and routes taskbar Close, in-window Close, and Escape through registry cleanup plus native force-destroy. Pinned images can be moved via a corner drag handle (with mouse drag and keyboard arrow keys); click-through was removed because it had no reachable recovery path. Duplicate remains, and the corrected dynamic-window bootstrap/lifecycle require physical verification against development and packaged builds.
- **Implemented, hardware validation pending:** Scrolling can default to Automatic, Manual, or Always ask. The chooser appears beside the selected region only in Always ask mode and states that choosing a card starts immediately. Automatic capture uses shorter settling and coarse-to-fine sampled overlap matching instead of quadratic full-row comparison. The capture window is restored on worker failures and native diagnostic text is shown while retaining the stitched preview. Browser, code-editor, chat, native-list, animation, and unsupported-app acceptance matrices remain.
- **Partial:** Keyboard and semantic behavior exists for the current React controls; full screen-reader, high-contrast, reduced-motion, and capture-surface accessibility acceptance remains.
- **Partial benchmark:** A hidden development tray process measured 33.18 MB working set and 0% CPU over a five-second idle sample. Release install size, capture latency, and sustained annotation performance still require repeatable benchmarks.
- **Partial benchmark:** A hidden development tray process measured 33.18 MB working set and 0% CPU over a five-second idle sample. Shortcut activation no longer blocks on a duplicate frozen-image preload; release install size, end-to-end capture latency, and sustained annotation performance still require repeatable benchmarks.

## Intentionally outside the current runtime

- **Phase 2:** Combined image editor and visual asset Studio.
- **Phase 3:** Full local-library metadata, organization, tags, search, retention controls, and folder watching. The current dashboard is deliberately a lightweight on-demand view of the configured save directory, not this full library.
- **Phase 4:** Accounts, Cloudflare R2 storage, share URLs, view analytics, quotas, and billing.
- **Implemented, packaged Windows verification pending:** Native display, region, and window recording. Window capture follows its selected handle and scales resized content onto a fixed GPU surface. A shared clock drives audio and cursor timing across pause and resume. Stop prepares a playable H.264 MP4 with mixed mic and system audio, retains separate Studio audio tracks, and offers retry when finalization fails.
- **Implemented, packaged Windows verification pending:** Editable cursor is the default for new recordings. Studio renders the cursor from a disk-backed track. System cursor mode includes the Windows pointer in the raw file. Webcam tracks record separately with bounded writes and an offset against recording time.
- **Implemented, packaged Windows verification pending:** Studio supports local MP4 import, multiple source ranges, editable manual and automatic zooms, clip transitions, and versioned drafts. Preview and export share a renderer. MP4 and GIF export write bounded chunks to temporary files, and MP4 finalization mixes the edited audio timeline. See [the recorder and Studio spec](specs/recording-and-studio.md) for the acceptance checks.
- **Implemented:** Studio additions (2026-10-29). Opt-in keystroke capture in the recorder (polled with the cursor, typed characters reduced to "text" with no identity) drives a key-label overlay in preview and export, with shortcuts-only or all-keys modes, position, size, and optional click labels. Zoom follows typing: bursts of three or more typing presses become zoom targets at the click that placed the caret. MP4 export offers Under 25 MB and Under 10 MB targets that size the bitrate from the trimmed duration and downscale when needed. Showcase styles can be starred as the default for captures sent to Showcase.
- **Implemented, check in the running app pending:** Studio effects (2026-12-25). Click effects, moving backdrops, 3D tilt, zoom feel, motion blur, magnifier and pointer options, drawn the same way in preview and export.
- **Implemented, check in the running app pending:** Motion (2026-12-25). Short films from screenshots and recordings: ten templates made of editable shots, camera angles, focus and depth blur, titles, a keyframe timeline, four 3D devices as optional downloads, and silent MP4 or GIF export.
- **Implemented, check with a real AI app pending:** AI control (2026-12-25). Off by default. AI apps on this computer use CapKit through 29 tools for screenshots, recording, Studio and Motion. A test build was driven through all Studio and Motion steps with its window hidden; the approval question, recording and working next to the user still need a manual check.
- **Think Later:** QR-code detection, AI features inside CapKit, and collaboration.

## Recommended next milestone

Complete **Phase 1 Core Hardening** before expanding into Studio or Cloud:

1. Validate monitor-under-pointer capture on physical mixed-DPI and HDR/SDR hardware, then add cross-monitor selection.
2. Complete secure redaction exports and annotation golden-image coverage.
3. Exercise scrolling capture across the acceptance application matrix, tune overlap/input timing, and add pin duplication.
4. Profile cold trigger latency, pointer/drawing responsiveness, release install size, and teardown behavior.

## Related specifications

- [Feature roadmap](feature-roadmap.md)
- [Capture UX specification](capture-ux-spec.md)
- [Technical architecture](technical-architecture.md)
- [Performance and quality budgets](performance-quality.md)
- [Decision log](decision-log.md)
