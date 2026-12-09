# CapKit recorder and Studio upgrade

**Confirmed:** Stop saves a playable MP4 with sound. Edit in Studio stays one click away in Record. For new captures, Editable cursor records cursor movement and clicks separately. Studio preview and export render the smooth pointer. The raw MP4 omits it. System cursor keeps the Windows pointer in the raw file. Existing burned-in pointers remain in legacy footage.

## Recorder

- Use a shared active recording clock across screen, mic, system audio, webcam, and cursor. Pause freezes all tracks. Display and region use the existing GPU capture path. Window mode follows the selected window, fits resized content into fixed output dimensions, pauses on minimize, and finalizes captured footage on close.
- Preserve mic and system audio sidecars for Studio. Finalize a playable MP4 on Stop using Windows Media Foundation with H.264 passthrough. Publish completed files atomically. Preserve source tracks and surface a retry when finalization fails.
- Stream webcam and cursor data in bounded batches. Load recording work only while a session is active.

## Studio

- Keep the existing Record and Studio layout, components, icons, Tailwind tokens, and light and dark themes. Extend the timeline with a clip lane and a zoom lane. Use the existing editor panels for controls.
- Offer Natural and Smooth cursor presets, visibility, size, and a click ring. Use a single time-based motion sampler in preview and export. Keep click feedback anchored to the real click and handle genuine position jumps. Disable replacement for clips with a burned-in pointer.
- Use editable automatic zoom blocks. Group nearby clicks, ease camera travel, and fix opening-frame zoom jumps. Add manual zooms at the playhead and let users move, resize, and reposition the focus with magnification controls. Let users remove individual suggestions or disable automatic zoom per clip. Manual zooms take precedence.
- Trim, split, delete, reorder, and join recordings. Use the native picker for local H.264 MP4 imports with AAC or no audio. Store imported media in the recording directory. Store local versioned drafts with source-relative edit ranges, preserve legacy single-clip edits, and offer relink or removal for missing media.
- Default to hard cuts. Offer crossfades at joins and fades from or to black at the ends. Default to 250 ms, fit the duration to the clips, and apply the matching audio fades. Keep webcam, audio, cursor, and zoom in sync as edits move.
- Derive output resolution from the initial source and selected aspect ratio. Preserve MP4, GIF, and the existing MP4 size targets. Stream output to temporary files with bounded queues and only decode the clips needed by the current preview or export frame.

## Acceptance

Run the frontend and Rust suites. Verify the packaged Windows app with motion and clicks near clip boundaries, both cursor modes, mixed audio, pause and resume, moved/resized/minimized windows, imported clips, transitions, and MP4 playback. Compare baseline and updated idle memory and short versus 20-minute 1080p60 recordings and exports on the same hardware. Check the existing one-frame audio drift budget and bounded media queues. Record actual verification in current status and update the public changelog.
