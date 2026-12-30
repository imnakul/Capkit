<p align="center">
  <img src=".github/assets/capkit-banner.svg" alt="CapKit — The lightweight desktop toolkit to capture, record, and showcase." width="100%">
</p>

<p align="center">
  <a href="https://github.com/imnakul/Capkit/releases/latest"><img alt="Download the latest release" src="https://img.shields.io/badge/download-latest%20release-D9FF43?style=flat-square&labelColor=151714"></a>
  <img alt="Platform: Windows 11" src="https://img.shields.io/badge/platform-Windows%2011-D9FF43?style=flat-square&labelColor=151714">
  <img alt="Built with Tauri 2" src="https://img.shields.io/badge/built%20with-Tauri%202-D9FF43?style=flat-square&labelColor=151714">
  <a href="LICENSE"><img alt="License: proprietary" src="https://img.shields.io/badge/license-proprietary-D9FF43?style=flat-square&labelColor=151714"></a>
  <a href="https://discord.gg/tfhY2H5HC3"><img alt="Join the Discord" src="https://img.shields.io/badge/discord-join-D9FF43?style=flat-square&labelColor=151714&logo=discord&logoColor=white"></a>
</p>

<p align="center">
  <a href="https://github.com/imnakul/Capkit/releases/latest"><b>Download for Windows</b></a>
  &nbsp;·&nbsp;
  <a href="https://capkit.nakulsrivastava.com/">Website</a>
  &nbsp;·&nbsp;
  <a href="CHANGELOG-PUBLIC.md">What's new</a>
  &nbsp;·&nbsp;
  <a href="https://discord.gg/tfhY2H5HC3">Discord</a>
</p>

<p align="center">
  <img src=".github/assets/capkit-showcase.jpg" alt="The CapKit website hero, Capture. Record. Showcase. One tiny kit for Windows., in a tilted browser window with more of the page stacked behind it" width="100%">
</p>

---

CapKit is a small desktop app that lives in your system tray. Press a shortcut, select part of the screen, mark it up right where it is, then copy, save, or pin it, and get back to work. No editor window, no account, no cloud.

When you need more, the same app records your screen, turns recordings into polished clips, and dresses screenshots up for sharing.

```text
Shortcut  →  select on a frozen screen  →  edit in place  →  copy · save · pin  →  back to work
```


https://github.com/user-attachments/assets/a02efd10-bfd8-4d67-8276-d3a0c0d8bc7f


## Screenshots

<p align="center">
  <img src=".github/assets/screenshots/screenshots.png" alt="The Screenshots page showing a grid of saved captures" width="100%">
</p>

<table>
  <tr>
    <td width="50%"><img src=".github/assets/screenshots/showcase.png" alt="Studio: a capture framed with a background, padding and shadow"></td>
    <td width="50%"><img src=".github/assets/screenshots/record.png" alt="Record: the recordings list with Start recording"></td>
  </tr>
  <tr>
    <td align="center"><b>Studio</b>: frame a capture for sharing</td>
    <td align="center"><b>Record</b>: record and edit your screen</td>
  </tr>
  <tr>
    <td colspan="2"><img src=".github/assets/screenshots/settings.png" alt="Settings: shortcuts, colors and toolbar options"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Settings</b>: shortcuts, colors and toolbar options, stored on your device</td>
  </tr>
</table>

## Features

### Capture

- **One shortcut, frozen screen.** `Alt+Shift+S` freezes the display under your cursor so menus and tooltips stay put while you select.
- **Smart selection.** Drag a region, click a window, or click an individual button or panel inside an app. Resize and move the selection after drawing it.
- **Precision aids.** Crosshair, live dimensions, a magnifier and snapping, each of which you can turn off.
- **Scrolling capture.** Capture a whole long page automatically, or scroll by hand. CapKit stitches the frames and handles sticky headers.
- **Pile.** `Alt+Shift+T` shows or hides a small glass tray that collects images you copy or drop on it, and `Q` in a capture adds that shot. Tick the ones you want, or take them all, to copy or save; enlarge the tray to browse, or drag one out.
- **Direct shortcuts.** Separate shortcuts for Capture & Copy and Capture & Save when you don't need to edit.

### Edit in place

The selected area becomes the editor. Tools appear right beside it.

- Rectangle, ellipse, line, straight and curved arrows, highlighter, pencil, spotlight, numbered steps and text, including a handwritten style.
- **Redaction that sticks.** Blur, pixelate and black out. Protected areas are permanently flattened into the exported image.
- Select, move and delete anything you drew, with full undo and redo.
- Finish with **Copy** (`C`), **Copy & Save** (`A`), **Save** (`S`) or **Pin**.
- Arrange the toolbar your way: one row of tools, grouped rows you order yourself, or a right-click menu with nothing around your selection.

### Pin

- Keep a capture floating above everything: move, resize, rotate, change the opacity, lock it, then copy or save it later.

### Screen Draw

- A separate shortcut puts a drawing layer over your live screen, for demos, calls and teaching.
- Pen, text, shapes, arrows, spotlight, magnifier, a laser pointer that fades, eraser and blur.
- Press `S` to save the whole screen with your drawings.

### Record and edit

- Record a display, a single window, or an area you draw.
- Choose your microphone and speaker. The recording controls stay out of the video.
- Native frame rate up to your monitor's refresh rate.
- The cursor is recorded as its own track, so the editor can smooth it and zoom in automatically on clicks.
- Record your webcam as its own track, then move and shape it in the editor.
- Trim, apply a look in Studio, and export to MP4 or GIF.

### Studio

- Turn a plain screenshot into something worth posting: backgrounds, gradients and wallpapers; padding, rounded corners and shadows; realistic phones, tablets, laptops, monitors and browser windows, or your own mockup picture; tilt and perspective; titles and notes.
- Save your favourite looks as presets.

### Motion

- Turn screenshots and recordings into short films: start from a template, then change each shot's camera angle, zoom, focus and title.
- Use keyframes when you want full control, and place your picture on a 3D phone, tablet, laptop or monitor.
- Export to MP4 or GIF, without sound.

### AI control (off by default)

- Turn on **Settings → Developer → AI control** and copy the shown command into Claude Code or another AI app. It can then take screenshots, record, and make Studio pictures, videos and Motion films for you, with pictures and videos from anywhere on this computer.
- It works while CapKit is open and only on this computer. CapKit asks you before every screenshot, recording and download, your originals stay untouched, and results are saved as new files in the `AI exports` folder next to your screenshots.

### Developer tools (Provisional, off by default)

- Turn on **Settings → Developer → Developer tools** to link the CapKit Inspector browser extension. Hovering a web page then highlights exact page elements, Find sensitive text marks exact rects, and the Note tool pins numbered comments with element details and a Markdown handoff for AI.
- Load the extension: in Chrome or Aside open chrome://extensions, turn on Developer mode, choose Load unpacked, and select `apps/browser-extension/dist` (build it with `pnpm ext:build`). Then click **Pair a browser** in Settings and enter the 6-digit code in the extension popup.
- Notes are listed in the **Notes** tab, where you can copy or drag them out.

### Private by design

- Everything stays on your device. No account, sign-in, telemetry or network access is needed to capture, edit, record or export. Studio's photo mockups and Motion's 3D devices are optional downloads, fetched only when you choose one. If you turn on AI control, the AI app you connect sees what it opens or captures, and handles it under its own terms.
- CapKit idles in the tray and loads its capture, editing and recording tools only when you use them.

## Install

1. Download `CapKit_<version>_x64-setup.exe` from the [latest release](https://github.com/imnakul/Capkit/releases/latest).
2. Run it. It installs for your user account only and doesn't need admin rights.
3. CapKit starts in the system tray. Press `Alt+Shift+S` to capture.

> [!NOTE]
> The installer isn't code-signed yet, so Windows SmartScreen may show "Windows protected your PC". Choose **More info → Run anyway**. Each release includes a `.sha256` file so you can check the download.

Requirements: Windows 11 (Windows 10 version 2004 or later for screen recording) with the WebView2 runtime, which comes with current Windows. macOS, Ubuntu and Fedora support is planned.

## Development

<details>
<summary>Prerequisites, commands and project layout</summary>

### Prerequisites

- Node.js 24+
- pnpm 11+
- Rust 1.95+
- Windows 11 SDK and WebView2

### Commands

```powershell
pnpm.cmd install          # install dependencies
pnpm.cmd tauri dev        # run the desktop app
pnpm.cmd typecheck
pnpm.cmd lint
pnpm.cmd test
pnpm.cmd bundle:windows   # build the NSIS setup
pnpm.cmd bundle:store     # build the Microsoft Store MSIX package
```

Rust checks:

```powershell
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml --check
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

The setup is written to `apps/desktop/src-tauri/target/release/bundle/nsis/CapKit_<version>_x64-setup.exe`. Store packaging is described in [Microsoft Store release](docs/microsoft-store-release.md), and publishing a release in [Releasing CapKit](docs/releasing.md).

### Project layout

```text
apps/desktop/            React capture surface and Tauri host
apps/desktop/src-tauri/  Rust resident core and platform adapters
apps/landing-page/       Next.js marketing site
docs/                    Product and engineering source of truth
```

### Stack

Tauri 2 · Rust · React 19 · TypeScript · Vite · Tailwind CSS 4 · Zod · Vitest. The landing page uses Next.js 16.

</details>

## Project status

- **Confirmed:** Windows 11 is the supported, tested platform.
- **Confirmed:** Capture, editing, Screen Draw, recording and export are local-first and need no account or cloud.
- **Provisional:** macOS, Ubuntu and Fedora are architectural targets. Native permissions, packaging and hardware testing are not done yet.
- **Provisional:** Pricing, paid features and distribution channels.

## Documentation

- [Product brief](docs/product-brief.md)
- [Current implementation status](docs/current-status.md)
- [Local feature inventory](docs/local-features.md)
- [Feature roadmap](docs/feature-roadmap.md)
- [Capture UX specification](docs/capture-ux-spec.md)
- [Technical architecture](docs/technical-architecture.md)
- [Performance and quality](docs/performance-quality.md)
- [Business and cloud](docs/business-cloud.md)
- [Brand and marketing handoff](docs/brand-marketing-handoff.md)
- [Decision log](docs/decision-log.md)

## License

Copyright © 2026 Nakul Srivastava. All rights reserved. CapKit is proprietary software; see [LICENSE](LICENSE). Bundled third-party components, such as the Caveat font (SIL Open Font License 1.1), keep their own licenses.
