# Feature Roadmap

Implementation progress is tracked separately in [Current implementation status](current-status.md). Items below describe intended scope and are not proof that a feature is complete.

## Phase 1: fast capture and in-place quick editing

**Confirmed for the initial product:**

- Configurable global shortcuts and conflict reporting
- Free-region, window, fullscreen, and monitor capture
- Window and rectangular UI-region hover detection
- Multi-monitor and mixed-DPI behavior
- Timer, cursor inclusion, and repeat-last-region
- Toggleable crosshair, dimensions, magnifier, snapping, guides, coordinates, aspect ratio, and pixel grid
- Frozen-screen selection with resize, move, and pixel adjustment
- Adaptive edge toolbars with Minimal, Annotation, Tutorial, and Custom layouts
- Context menu layout: every tool and action in a glass menu, opened once by itself and then on right-click
- Resize-selection cropping, grouped arrows, smooth curved arrows, lines, rectangles, and ellipses
- Writing group with highlighter, smoothed freehand pencil, and in-place Caveat text; spotlight, counter, blur, secure pixelation, and blackout
- Contextual color, stroke, opacity, fill, radius, arrow, font, alignment, and redaction controls
- Undo and redo
- Smart select (W) boxes detected content; solid, dashed, dotted and sketchy line styles; rounded rectangle corners; pressing a shape with any drawing tool selects and moves it (Alt draws); Neat/Loose/Wild sketch levels and hatch, cross-hatch, zigzag and dots fills
- Eyedropper, OCR copy text, and reviewed redaction suggestions from the completion rail (promoted from Think Later on 2026-10-29; OCR is the built-in Windows engine)
- Save & open in Studio from the completion rail, applying the default style
- Copy, Copy & Save, Save, Save As, Pin, Cancel, and optional watermark completion actions
- Pinned-image resize, rotation, opacity, lock, click-through, copy, save, duplicate, and close
- Scrolling capture with automatic and manual modes, overlap stitching, sticky-region handling, preview, retry, and limitation messaging
- On-demand on-screen presentation toolbar with pencil, text, shapes, arrows, spotlight, magnifier, a press-and-hold presentation laser, eraser, blur, clear, undo/redo, configurable tool numbers, and custom cursors

## Phase 2: Studio

**Confirmed phase boundary:** combine the full image editor and visual asset studio rather than shipping separate products.

**Implemented first slice:** Studio is an on-demand composition surface for images and video (Showcase until 2026-12-25). It is intentionally a live scene editor for the first milestone; raster export, editable project files, and a reusable mockup asset library remain subsequent Studio work.

- Non-destructive layer editing and editable project files
- Multiple images, canvases, and pages
- Advanced typography and image adjustments
- Clipart, icons, stickers, reusable assets, and brand kits
- Background removal, backgrounds, gradients, patterns, borders, shadows, and rounded corners
- Device and browser mockups (drawn devices and importing your own mockup implemented 2026-12-25 for images and video; seven photo mockups as optional downloads implemented the same day; 3D models implemented the same day as part of Motion: short films from screenshots and recordings)
- Social, presentation, tutorial, comparison, and numbered-step layouts
- Templates and reusable watermark presets
- PNG, JPEG, WebP, PDF, and later PPTX-compatible export

CapKit is not intended to become a general PowerPoint replacement.

**Provisional, Phase 2: Browser devtools.** An off-by-default "Developer tools" switch links the CapKit Inspector extension over a paired 127.0.0.1 WebSocket. It adds exact web element detection, exact sensitive-text redaction, a Note tool with a Markdown handoff, and a Notes library. Spec: [browser-devtools](specs/browser-devtools.md).

## Phase 3: local library

The Phase 1 dashboard's on-demand view of the configured save folder is a convenience surface, not the library. It may open, delete, or route an image toward Studio. The inert Cloud upload action was removed on 2026-07-27; sharing returns with the Phase 4 account and storage work rather than as a disabled control. Phase 3 begins when CapKit adds durable metadata and organization.

- Local-first capture history
- Tags, folders, favorites, filters, and search
- Retention and storage limits
- Reopen, duplicate, pin, drag, copy, upload, and export
- Annotation-text search and later OCR content search
- No account requirement

## Phase 4: cloud sharing

- One-click upload and automatic share-URL copy
- Private Cloudflare R2 storage
- Share pages, short links, total views, approximate unique views, downloads, and interactions
- Passwords, expiry, self-destruction, download controls, and asset replacement
- Branding, custom watermark, custom domains, collections, and tags
- Teams and comments later within the phase

## Phase 2.5: recording and Studio

**Confirmed scope:** Recording is promoted out of Think Later. CapKit has advertised "capture, record, and showcase" since its first brief, and the encoder decision that makes it affordable is recorded in the decision log.

- Screen, display, region, and window recording with a countdown and a dock excluded from the video
- System-audio and microphone capture as separate, independently balanced tracks
- A cursor and click metadata track recorded alongside the video, which cannot be reconstructed afterwards
- Smooth interpolated cursor motion and automatic zoom on click, editable as keyframes
- The image styling applied to video: background, padding, corner radius, and shadow
- Webcam as a separate track, croppable to circle, square, or rounded shapes, freely placeable in Studio and included in exports
- Native frame rate following the display's refresh rate, capped by the H.264 level 5.2 macroblock rate
- Recordings saved under `Videos\CapKit`, configurable in Settings
- MP4 and GIF export, with Under 25 MB and Under 10 MB MP4 size targets
- Opt-in keystroke and click labels, and zoom that follows typing
- AI control: AI apps on this computer use the capture, Studio and Motion tools (implemented 2026-12-25, off by default)
- Click effects, moving backdrops, 3D tilt, zoom feel, motion blur and a magnifier for videos

## Think Later

- QR-code detection
- Live presentation tools
- AI editing and semantic search
- Team comments and real-time collaboration
- Browser extensions and mobile companion applications
