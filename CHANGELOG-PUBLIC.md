# What's new

User-facing changes only, grouped by date under Added / Improved / Fixed.

## Unreleased

### Added

- Studio: click effects. Clicks can ripple like water, send a shockwave, light a spotlight or draw a double ring, with your colour, reach, strength and duration.
- Studio: six moving backdrops with colour sets, your own colours, speed and grain.
- Studio: tilt the video in 3D, pick a Calm, Natural or Snappy zoom, add camera blur, and magnify what's under the pointer.
- Studio: new pointer shapes and colours. The pointer can press in on clicks, blur as it moves and hide when it's still.
- Studio: put a screenshot or a video on a device. Choose a phone, tablet, laptop, monitor or browser window, or one of ten real models, with colours, a screen reflection and control over which part stays visible.
- Studio: use your own mockup picture. Add any image with a screen in it, and CapKit finds the see-through screen or lets you mark its four corners. Works for screenshots and videos, also on screens seen at an angle.
- Studio: put your screenshot or video on a photo of a real device. Seven photo mockups download the first time you use them, with the screen already placed.
- Studio: use the flowing backdrops behind screenshots too.
- Motion: a new section that turns screenshots and recordings into short films. Pick one of ten templates, then change the camera angles, zoom, focus, titles and timing of every shot.
- Motion: the camera glides through the whole shot instead of rushing in and stopping. Set when it starts, how long the move lasts and how long a glide between shots takes. Films you already saved stay as they are until you choose "Use smoother timing".
- Motion: a full timeline with keyframes when you want to control every move.
- Motion: show your picture on a 3D phone, tablet, laptop or monitor. Each one downloads the first time you use it.
- Motion: export to MP4 or GIF, without sound. "Animate in Motion" starts a film from a screenshot, a recording or your Studio design.
- AI control: let Claude Code and other AI apps on this computer use CapKit. They can take screenshots, record, and make Studio pictures, videos and Motion films. It is off until you turn it on in Settings, asks before every capture, and never changes your originals.

- Open SVG files in Studio and Motion, as pictures, backgrounds or mockups. They stay sharp, even small icons.
- Pile: press Alt+Shift+T to open a small glass tray, and every image you copy or drop on it joins, including image files and SVGs from File Explorer. SVGs become sharp PNGs. Press Q in a screenshot to add that shot instead of copying or saving it. Tick the images you want, or take them all, then copy, save, or do both. The tray stays until you close it, and the shortcut hides it without losing anything. Enlarge it to scroll through the images in the middle of the screen, or drag one into another app.

### Improved

- Showcase and the video editor are now one Studio, with a switch between Image and Video. Your styles and drafts are kept.
- Dashboard: one consistent glass look on every page. Buttons, sliders, menus, tabs and cards now match everywhere, including Studio.
- Dashboard: smoother motion. Buttons respond to a press, menus grow from the pointer, and tabs and choices glide.
- Dashboard: surfaces turn solid when Windows transparency effects are off or contrast is raised.

### Fixed

- Copying waits up to a second when another app is using the clipboard, and names that app if it can't copy.
- Copying a large screenshot no longer blocks copy and paste in other apps while it is prepared.
- Pile: some copied images were refused or came out shifted by a few pixels.
- Dialogs, colour pickers and copied ticks now animate instead of jumping into place.

## 0.9.0 — 2026-12-24

### Added

- Capture: a new Context menu layout. Nothing sits around your selection; a menu with every tool and action opens once you draw the area, and right-click brings it back. Choose an icon panel or a list with submenus in Settings, stop the menu from opening automatically, or hide its style options.
- Capture: your last used tool is ready as soon as you draw the area. Prefer a favourite tool or Select? Choose it under Start with in Settings.
- Capture: the cursor shows the icon of the tool you're drawing with.

### Improved

- Capture: tool tooltips are frosted glass instead of solid black.

### Fixed

- Spotlight now keeps its area clear and dims everything around it, instead of drawing a coloured box. You can adjust how dark it gets.
- One click on the tray icon opens CapKit, including the first time after Windows starts.
- Studio: edits you make while an imported or relinked video is still copying are no longer lost.
- Studio: dragging a trim handle back out now restores footage you trimmed from the start or end of the video.
- Studio: crossfades no longer flash black while the next clip loads, and sound waits for the picture.
- Recordings made before you change the recordings folder still export to MP4 with their sound.
- Webcam footage stays in sync when a recorded window is briefly minimized.

## 0.8.0 — 2026-12-08

### Added

- Stop a recording and open a playable MP4 with mic and system sound.
- Studio: edit smooth cursor motion and automatic or manual zooms.
- Studio: trim, split, join, and import clips, then add crossfades or fades to black.
- Studio: use any image from your computer as the video background. Images you add are shared with Showcase and stay listed for next time.
- Studio: press Space or click the preview to play and pause.
- Website: a new, darker home page with live demos of every tool and an accent colour picker you can try.
- Website: the logo and browser-tab icon follow the accent colour you pick, and links shared on social media show a preview card.

### Improved

- Studio exports MP4 and GIF with fewer media buffers kept in memory.

### Fixed

- Recorded system sound and microphone audio no longer crackle.
- Editing a recording in Studio while it plays no longer turns the preview black, and jumping around a long recording is now instant.

## 0.7.1 — 2026-11-27

### Added

- Screen record: a Show cursor option in the recorder's settings, on by default, puts the mouse pointer in the video file itself, so it shows in any player. Zoom on click still works, and Edit doesn't draw a second pointer on top.

### Fixed

- Screen record: Edit said every recording had no cursor track, so the pointer, smoothing and zoom on click were missing in Edit and in exports. Fixed, including for recordings you already made.

## 0.7.0 — 2026-11-27

### Added

- Browser extension: Pick and comment. Click elements on any page, add a comment to each, and copy them all as compact text an AI agent understands without an extra prompt. A note can ask for a change or just point an element out. Start it with Alt+Shift+C, from the extension popup, or by right-clicking the page → CapKit.
- Browser extension: Font tool. Hover any text to see its font, size, weight, line height and colour; click to copy it as CSS. Alt+Shift+F or right-click → CapKit → Font.
- Browser extension: Colour tool. Hover to see an element's text, background and border colours; click to lock it and copy any of them as HEX. Press E to pick any pixel on screen. Alt+Shift+K or right-click → CapKit → Colour.
- Screen record: hover a recording to copy the video file (paste it into a folder, chat or email) or show it in its folder.

### Improved

- Screen record: clicking a recording opens it in your default video player. If none is set, Windows asks which app to use. The in-app player and its full-screen button, which could break the dashboard window, are gone.
- Browser extension: the popup and on-page panels now match the CapKit dashboard: Geist font, compact buttons, and light and dark themes. The extension uses the CapKit app logo.

### Fixed

- Browser extension: after the extension updates, its tools start on pages that were already open, instead of asking you to reload the page.

## 0.6.2 — 2026-11-26

### Fixed

- Clicking with the Text tool on the capture screen creates a text box again.

## 0.6.1 — 2026-11-24

### Fixed

- The pointer no longer freezes on the capture screen on some graphics cards.

## 0.6.0 — 2026-11-21

### Added

- Your own keys for toolbar tools: Settings → Toolbar → Tool keys. Smart select now comes first by default for new installs.
- Sketch level (Neat, Loose, Wild) for the Sketchy line style, and hand-drawn fills (hatching, cross-hatch, zigzag, dots) for rectangles and ellipses. Set your defaults in Settings.
- Smart select (W): hover to see an outline around the button, card or image under your pointer, then click to box it. Alt+click draws an ellipse instead; drag to draw a box yourself.
- Line styles: solid, dashed, dotted or sketchy (hand-drawn) for shapes, lines and arrows, in Capture and Screen Draw. Set your default in Settings.
- Rounded corners for rectangles, with a Corners slider and a default in Settings.
- Press any shape with a drawing tool to select and move it, without switching to the cursor. Hold Alt to draw on top of it instead. Escape deselects before it closes the capture.

### Improved

- Changing colour, size, line style, fill, corners or font now updates the shape you have selected. Smart select's outline is solid and glides from one element to the next.
- Text appears on the first click, shows a faint "Type something" hint, and clicking away leaves no empty box. Shift+Enter adds a new line, and it matches in the saved image.

## 0.5.1 — 2026-11-20

### Fixed

- Reopening CapKit from the system tray after closing it no longer shows a second title bar and a pale, washed-out window.
- After a failed save, the Retry save button gets keyboard focus immediately.

## 0.5.0 — 2026-11-20

### Added

- Star your favourite screenshots. Hover a screenshot and press the star; it fills in and stays visible. Use the All | Favourites switch at the top of the Screenshots page to see only your favourites.
- Screenshots are now named after the page or app you captured, with the date and time, for example `GitHub - capkit - Google Chrome, Nov 20, 11:52 AM`. Older captures that were all called "CapKit" now show a readable date instead.
- Recordings show a thumbnail of their first frame instead of a black box.
- Copy and favourite buttons have a soft click sound and a gentle press effect. The copy icon turns into a check the moment you press it. Settings switches get the same sound and press effect.
- A new left-hand menu groups your work: Screenshots and Screen record at the top, Showcase under Studio, and Settings at the bottom. A soft highlight glides to whatever you point at.

### Improved

- A fresh glass look across the dashboard: frosted buttons and cards that follow your accent colour in light and dark, Geist and Geist Mono as the fonts everywhere, and one consistent set of icons.
- The custom accent colour can be changed by clicking the swatch, and the CapKit logo and tagline are back on the dashboard.
- Screenshot, recording and note cards are the same size, fill each row evenly and no longer leave an odd gap on the right. Screenshot cards no longer repeat the date twice.
- Notes (now called Page notes) show the title and the website on one line, with a shorter preview.
- Settings content now fades softly under the tabs as you scroll instead of overlapping them.
- The page no longer jumps sideways when you switch between tabs of different length.
- "Record" is now called "Screen record". The minimize, maximize and close buttons are visible in light mode.
- Refresh on the Screenshots page now visibly spins, and the file count is no longer stuck at 200 (up to 1000 are shown).
- Your save folder is now `PicturesCapKit`. If you used the old Snaphub or ShotHub folder, CapKit renames it for you and keeps your files.

## 0.4.0 — 2026-11-20

### Added

- The CapKit Inspector extension now uses the accent colour you chose in CapKit.
- Developer tools (off by default): link the CapKit Inspector browser extension to see exact page elements, find sensitive text precisely, and pin numbered notes on a page. Notes copy as Markdown with a screenshot and are kept in a new Notes tab.
- CapKit can update itself. It checks GitHub once when it starts, tells you when a new version is ready, and installs only when you click Install and restart. You can turn the check off in Settings → General. Install 0.4.0 by hand once; later versions arrive through the app.
- Copy any capture from the Screenshots page, and drag it straight into another app.
- Capture toolbar groups open when you click them and remember the last tool you used in each group.
- Settings → Screenshots lets you show or hide each finishing action (Copy, Save, Pin, Showcase and more) and choose whether each tool and action sits in the horizontal or the vertical toolbar.

### Improved

- The dashboard has a calmer look: one accent-tinted palette in light and dark, glass behind the window on Windows 11, consistent page headers, and quieter motion. Settings sections open from anywhere on their row, show their current value while closed, and animate smoothly.

- Press 1–9 and 0 to pick a tool in the capture toolbar, and V for Select. Each button shows its number in the corner, like C, S and A.
- Copy, Save and Copy & Save (C, S, A) now deliver your note when the capture has pins, so the separate note buttons are gone.
- Click a note pin with the Select tool to edit its comment, and drag the pin to move its comment with it.
- The capture toolbar is a single card, with the colour and size row only for tools that use them.
- Only one CapKit runs at a time; opening it again brings the existing window forward.
- Shapes, arrows, pen strokes and highlights can be resized: select one and drag any of its eight handles, or focus a handle and use the arrow keys.
- The highlight that follows your pointer before you select now glides smoothly from one area to the next. It jumps instantly when Windows animation effects are off.
- Folder paths in Settings no longer start with `\\?\`.
- The capture overlay fades in and out. The other overlay animations and their setting are gone.
- Drawings stay where they are on screen when you move or resize the capture area.

### Fixed

- The CapKit Inspector extension reconnects by itself after CapKit restarts, instead of staying disconnected until you open its popup.
- The show/hide switches in Settings → Screenshots (tools and finishing actions) respond to clicks again.
- Saved notes show their screenshot again in the Notes tab.
- Click a saved note to read all of it: the full screenshot and every pin's comment and details.
- Detection works again when a tiling window manager such as FancyWM is running. Before, it found nothing in tiled windows.
- Screenshots in Aside now highlight exact page elements when the CapKit Inspector extension is linked.
- Detection mode finds parts of web pages in Chrome, Edge and other Chromium browsers again, not just the browser's own buttons.

## Earlier — 2026-10-29

### Added

- Pick a colour while selecting: press I to copy the colour under the pointer as a hex code, or Shift+I for RGB.
- Copy text from a capture. It's read on your PC with Windows' built-in text recognition, so nothing is uploaded.
- Find sensitive text: CapKit spots things like API keys, card numbers, emails and phone numbers in a capture, and you choose which to black out.
- Save & Showcase sends a capture straight to Showcase. Star a style there to apply it to every capture you send.
- Recordings can show the shortcuts you press and your clicks as on-screen labels. It's off by default, and CapKit never records what you type.
- Zoom can follow your typing, so typed text stays readable in recordings.
- Export a recording to fit under 25 MB or 10 MB, for places with upload limits.

### Improved

- Open at startup works in the Microsoft Store version, using Windows' own startup list.
- If you turned CapKit off in Windows' startup settings, CapKit's Settings now tells you so and opens the right Windows page to turn it back on.
- The Store version asks for camera and microphone access through Windows' standard prompts.

## 0.3.0 — 2026-09-28

### Fixed

- Recordings play back with their real duration, in the Record list and in Studio.
- The camera bubble closes when recording stops or is discarded, clips cleanly to its circle, rounded or square shape, and drags anywhere.

### Added

- The camera records as its own track: move it freely in Studio, toggle it, and keep it in MP4 and GIF exports.
- Native frame rate: record at your monitor's refresh rate on fast displays.
- Recordings save to Videos\CapKit, changeable with choose, open and reset in Settings.
- The recorder is a single draggable row that stays where you put it.

### Improved

- The Recordings grid shows four columns on wide windows, like Screenshots.

## 0.2.1 — 2026-09-28

### Fixed

- The recorder opens on the first click.
- The source previews are visible.
- The Screenshots page is full width.
- The cursor shows in recordings.
- Camera access can be retried.

### Added

- Draw an area to record.
- Choose the microphone and speaker.

## 0.2.0 — 2026-09-26

### Added

- Select tool in Screen Draw: move, resize and delete what you've drawn. It's now the default.
- Copy & Save to selected-region completion, with a configurable `A` shortcut by default. It copies the finished image first and saves the same rendered pixels to your configured folder.
- Save the whole screen with your Screen Draw annotations by pressing S.

### Improved

- Capture opens faster and closes instantly.
- Settings are organized into General, Screenshots, Screen Draw and Shortcuts tabs.
- Record now holds your recordings and editing; Dashboard is renamed Screenshots.
- Drag pinned images anywhere with the handle in their corner.

### Fixed

- Closing capture no longer leaves a black screen.
- Text in Screen Draw now appears where you click.
- Recording opens again from Record and its shortcut.
- The capture screen no longer shifts slightly when it opens, and saved screenshots match the selected area exactly.
- Capture no longer flashes dark when it opens.
- The Screen Draw laser follows the cursor smoothly and fades out after you release it.

### Removed

- Click-through for pinned images.

## 2026-09-25

### Added

- Added Copy & Save to selected-region completion, with a configurable `A` shortcut by default. It copies the finished image first and saves the same rendered pixels to your configured folder.
- Save the whole screen with your Screen Draw annotations by pressing S.

### Fixed

- The capture screen no longer shifts slightly when it opens, and saved screenshots match the selected area exactly.
- Capture no longer flashes dark when it opens.
- The Screen Draw laser follows the cursor smoothly and fades out after you release it.
