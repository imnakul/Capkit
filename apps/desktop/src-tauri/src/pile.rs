//! The pile's tray and its large view: their windows, how the tray moves, and
//! the commands their pages call.
//!
//! Each page asks to be shown once its image is ready, so nothing arrives half
//! drawn. Every window step runs off the main thread, one at a time.

use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicU32, Ordering},
    },
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::{
    PhysicalRect, drag_file_out, emit_capture_saved,
    error::SnaphubError,
    platform::{ClipboardWatch, CopiedPictureBackend, CopiedPictures},
    services::{
        capture::CaptureService,
        pile::{PileDto, PileItem, PileService},
        recording::RecordingService,
    },
};

/// In logical pixels. The page fills the window, so its layout follows this.
const TRAY_SIZE: (f64, f64) = (264.0, 284.0);
const TRAY_MARGIN: f64 = 16.0;
const ENTER: Duration = Duration::from_millis(520);
const LEAVE: Duration = Duration::from_millis(260);
/// The same curve as `--ease-pile`: a soft start and a long, calm landing.
const EASE: (f64, f64, f64, f64) = (0.65, 0.0, 0.15, 1.0);
const LABEL_PREFIX: &str = "pile-";
const VIEWER_PREFIX: &str = "pileview-";
const CHANGED: &str = "capkit://pile-changed";

struct OpenTray {
    label: String,
    shown: bool,
}

pub(crate) struct PileTray {
    pictures: Arc<dyn CopiedPictureBackend>,
    /// Held for a whole window step, so opening and leaving can't overlap.
    window: Mutex<Option<OpenTray>>,
    watch: Mutex<Option<Box<dyn ClipboardWatch>>>,
    /// Held while the large view is replaced, so a double click opens only one.
    viewer: Mutex<()>,
}

impl PileTray {
    pub(crate) fn new(pictures: Arc<dyn CopiedPictureBackend>) -> Self {
        Self {
            pictures,
            window: Mutex::new(None),
            watch: Mutex::new(None),
            viewer: Mutex::new(()),
        }
    }

    fn window(&self) -> Result<MutexGuard<'_, Option<OpenTray>>, SnaphubError> {
        self.window
            .lock()
            .map_err(|_| SnaphubError::Pile("The pile window is unavailable".into()))
    }

    fn stop_watching(&self) {
        let watch = self.watch.lock().ok().and_then(|mut watch| watch.take());
        drop(watch);
    }
}

pub(crate) fn is_tray(label: &str) -> bool {
    label.starts_with(LABEL_PREFIX)
}

fn is_viewer(label: &str) -> bool {
    label.starts_with(VIEWER_PREFIX)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub(crate) struct TrayPosition {
    x: i32,
    y: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum PileAction {
    Copy,
    Save,
    CopyAndSave,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenedPileDto {
    /// `false` when Windows can't blur behind the window; the page paints it solid.
    glass: bool,
    pile: PileDto,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FinishedPileDto {
    count: usize,
    pile: PileDto,
}

/// Adds a finished shot and brings the tray up.
pub(crate) async fn add_shot(app: &AppHandle, path: PathBuf) -> Result<(), SnaphubError> {
    let app = app.clone();
    on_worker(move || {
        let title = app.state::<CaptureService>().source_title();
        app.state::<PileService>().add_shot(&path, title)?;
        present(&app)
    })
    .await
}

/// The pile shortcut: opens a pile to collect into, or closes the open one.
pub(crate) fn toggle(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let pile = app.state::<PileService>();
        // Its images are being copied or saved, or another press is still at work.
        let Ok(_run) = pile.begin() else {
            return;
        };
        let result = if pile.is_open() {
            pile.close().and_then(|()| announce(&app))
        } else {
            pile.open().and_then(|()| {
                present(&app).inspect_err(|_| {
                    // Without a tray, an open pile would collect unseen.
                    let _ = pile.close();
                })
            })
        };
        if let Err(error) = result {
            eprintln!("SH-PILE-TOGGLE-001: {error}");
        }
    });
}

/// The window was asked to close (Alt+F4): the same as the Close button, or,
/// when the pile is already closed, the end of the time to undo.
pub(crate) fn close_requested(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let pile = app.state::<PileService>();
        let result = if pile.is_open() {
            pile.close().and_then(|()| announce(&app))
        } else {
            leave(&app, true).map(|_| ())
        };
        if let Err(error) = result {
            eprintln!("SH-PILE-CLOSE-001: {error}");
        }
    });
}

/// Prepares the hidden window and tells the page what to show.
#[tauri::command]
pub(crate) fn pile_open(
    window: WebviewWindow,
    recording: tauri::State<'_, RecordingService>,
    pile: tauri::State<'_, PileService>,
) -> Result<OpenedPileDto, SnaphubError> {
    ensure_tray(&window)?;
    let mut glass = false;
    if let Ok(handle) = window.hwnd() {
        let _ = recording.set_capture_exclusion(handle.0 as isize, true);
        #[cfg(target_os = "windows")]
        {
            glass = crate::platform::windows_glass::apply_blur(handle.0);
            crate::platform::windows_float::round_corners(handle.0);
        }
    }
    Ok(OpenedPileDto {
        glass,
        pile: pile.snapshot()?,
    })
}

/// Places the tray and slides it in. Returns once it has arrived.
#[tauri::command]
pub(crate) async fn pile_show(
    window: WebviewWindow,
    app: AppHandle,
    position: Option<TrayPosition>,
    reduced_motion: bool,
) -> Result<(), SnaphubError> {
    ensure_tray(&window)?;
    on_worker(move || {
        let tray = app.state::<PileTray>();
        let mut open = tray.window()?;
        let Some(open) = open
            .as_mut()
            .filter(|open| open.label == window.label() && !open.shown)
        else {
            return Ok(());
        };
        let screens = screens(&app)?;
        let (frame, screen) = place_tray(position, &screens, cursor_screen(&app, &screens));
        // Position first: the size has to be set at the scale of the screen it is on.
        window
            .set_position(PhysicalPosition::new(frame.x, frame.y))
            .and_then(|()| window.set_size(PhysicalSize::new(frame.width, frame.height)))
            .map_err(window_error)?;
        let target = (frame.x, frame.y);
        let start = if reduced_motion {
            target
        } else {
            entry_start(frame, screen, &screens)
        };
        reveal(&window, start)?;
        slide(&window, start, target, ENTER);
        open.shown = true;
        Ok(())
    })
    .await
}

/// Starts or stops collecting pictures copied in other apps.
#[tauri::command]
pub(crate) async fn pile_watch_copies(
    window: WebviewWindow,
    app: AppHandle,
    enabled: bool,
) -> Result<(), SnaphubError> {
    ensure_tray(&window)?;
    on_worker(move || {
        let tray = app.state::<PileTray>();
        if !enabled {
            tray.stop_watching();
            return Ok(());
        }
        // A tray that is already leaving must not start a watch nobody would stop.
        let open = tray.window()?;
        if open.is_none() {
            return Ok(());
        }
        let mut watch = tray
            .watch
            .lock()
            .map_err(|_| SnaphubError::Pile("Copied images are unavailable".into()))?;
        if watch.is_none() {
            let watched = app.clone();
            *watch = Some(
                tray.pictures
                    .watch_pictures(Box::new(move || collect_copied(&watched)))?,
            );
        }
        Ok(())
    })
    .await
}

/// Opens one image large, over the whole screen the tray is on.
#[tauri::command]
pub(crate) async fn pile_view(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<(), SnaphubError> {
    ensure_tray(&window)?;
    on_worker(move || {
        static NEXT: AtomicU32 = AtomicU32::new(1);

        if !app.state::<PileService>().contains(&id) {
            return Err(SnaphubError::Pile(
                "That image is no longer in the pile".into(),
            ));
        }
        let tray = app.state::<PileTray>();
        let _viewer = tray
            .viewer
            .lock()
            .map_err(|_| SnaphubError::Pile("The large view is unavailable".into()))?;
        close_viewers(&app);
        let screens = screens(&app)?;
        let screen = screens[screen_of(window_frame(&window)?, &screens).unwrap_or(0)].bounds;
        let label = format!("{VIEWER_PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
        let viewer = WebviewWindowBuilder::new(
            &app,
            &label,
            // The id was just matched against the pile, so it is one of its UUIDs.
            WebviewUrl::App(format!("index.html?image={id}").into()),
        )
        .title("CapKit Pile image")
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .shadow(false)
        .visible(false)
        .build()
        .map_err(window_error)?;
        viewer
            .set_position(PhysicalPosition::new(screen.x, screen.y))
            .and_then(|()| viewer.set_size(PhysicalSize::new(screen.width, screen.height)))
            .map_err(|error| {
                let _ = viewer.destroy();
                window_error(error)
            })
    })
    .await
}

/// Prepares the hidden large view and tells its page what the pile holds.
#[tauri::command]
pub(crate) fn pile_view_open(
    window: WebviewWindow,
    recording: tauri::State<'_, RecordingService>,
    pile: tauri::State<'_, PileService>,
) -> Result<OpenedPileDto, SnaphubError> {
    ensure_viewer(&window)?;
    let mut glass = false;
    if let Ok(handle) = window.hwnd() {
        let _ = recording.set_capture_exclusion(handle.0 as isize, true);
        #[cfg(target_os = "windows")]
        {
            glass = crate::platform::windows_glass::apply_blur(handle.0);
        }
    }
    Ok(OpenedPileDto {
        glass,
        pile: pile.snapshot()?,
    })
}

/// Shows the large view and gives it the keyboard, for Escape and the arrows.
#[tauri::command]
pub(crate) fn pile_view_show(window: WebviewWindow) -> Result<(), SnaphubError> {
    ensure_viewer(&window)?;
    window
        .show()
        .and_then(|()| window.set_focus())
        .map_err(window_error)
}

#[tauri::command]
pub(crate) fn pile_view_close(window: WebviewWindow) -> Result<(), SnaphubError> {
    ensure_viewer(&window)?;
    window.destroy().map_err(window_error)
}

#[tauri::command]
pub(crate) fn pile_remove(
    window: WebviewWindow,
    pile: tauri::State<'_, PileService>,
    id: String,
) -> Result<PileDto, SnaphubError> {
    ensure_tray(&window)?;
    pile.remove(&id)?;
    pile.snapshot()
}

/// Drags one image out as a file. It stays in the pile.
#[tauri::command]
pub(crate) fn pile_drag(
    window: WebviewWindow,
    pile: tauri::State<'_, PileService>,
    id: String,
) -> Result<(), SnaphubError> {
    ensure_tray(&window)?;
    let item = pile.share(&id)?;
    drag_file_out(&window, item.path, item.preview)
}

#[tauri::command]
pub(crate) fn pile_close(
    window: WebviewWindow,
    pile: tauri::State<'_, PileService>,
) -> Result<PileDto, SnaphubError> {
    ensure_tray(&window)?;
    pile.close()?;
    pile.snapshot()
}

#[tauri::command]
pub(crate) fn pile_undo_close(
    window: WebviewWindow,
    pile: tauri::State<'_, PileService>,
) -> Result<PileDto, SnaphubError> {
    ensure_tray(&window)?;
    pile.undo_close()?;
    pile.snapshot()
}

/// Copies or saves every image, then takes them out of the pile. On failure
/// everything stays for another try.
#[tauri::command]
pub(crate) async fn pile_finish(
    window: WebviewWindow,
    app: AppHandle,
    action: PileAction,
) -> Result<FinishedPileDto, SnaphubError> {
    ensure_tray(&window)?;
    on_worker(move || {
        let pile = app.state::<PileService>();
        let _run = pile.begin()?;
        if !matches!(action, PileAction::Copy) {
            save_all(&app, &pile.items()?)?;
        }
        // Read again: saving recorded where each image went.
        let items = pile.items()?;
        let finished: Vec<PileItem> = items
            .into_iter()
            .filter(|item| matches!(action, PileAction::Copy) || item.saved.is_some())
            .collect();
        if finished.is_empty() {
            return Err(SnaphubError::Pile("The pile is empty".into()));
        }
        if !matches!(action, PileAction::Save) {
            copy_all(&app, &finished)?;
        }
        pile.finish(&finished)?;
        Ok(FinishedPileDto {
            count: finished.len(),
            pile: pile.snapshot()?,
        })
    })
    .await
}

/// Slides the tray out and destroys it. `false` when the pile was filled or
/// restored meanwhile, so the tray stays.
#[tauri::command]
pub(crate) async fn pile_dismiss(
    window: WebviewWindow,
    app: AppHandle,
    reduced_motion: bool,
) -> Result<bool, SnaphubError> {
    ensure_tray(&window)?;
    on_worker(move || leave(&app, reduced_motion)).await
}

fn save_all(app: &AppHandle, items: &[PileItem]) -> Result<(), SnaphubError> {
    let capture = app.state::<CaptureService>();
    let pile = app.state::<PileService>();
    for (index, item) in items.iter().enumerate() {
        if item.saved.is_some() {
            continue;
        }
        let saved = image::open(&item.path)
            .map_err(SnaphubError::export)
            .and_then(|image| capture.save_named_image(&image.into_rgba8(), item.title.as_deref()))
            .map_err(|error| {
                SnaphubError::Pile(format!(
                    "Saved {index} of {}. The rest is still here: {error}",
                    items.len()
                ))
            })?;
        pile.mark_saved(&item.id, &saved)?;
        emit_capture_saved(app, &saved.to_string_lossy());
    }
    Ok(())
}

fn copy_all(app: &AppHandle, items: &[PileItem]) -> Result<(), SnaphubError> {
    let capture = app.state::<CaptureService>();
    if let [item] = items {
        return capture.copy_image_path(&item.path);
    }
    let pile = app.state::<PileService>();
    let mut paths = Vec::with_capacity(items.len());
    for item in items {
        match item.saved.as_ref().filter(|saved| saved.is_file()) {
            Some(saved) => paths.push(saved.clone()),
            // The clipboard only names the file, so it has to outlive the pile.
            None => paths.push(pile.share(&item.id)?.path),
        }
    }
    capture.copy_files(&paths)
}

/// Runs on the clipboard watch's thread, so the picture is read elsewhere.
fn collect_copied(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let pile = app.state::<PileService>();
        if !pile.is_open() {
            return;
        }
        let added =
            app.state::<PileTray>()
                .pictures
                .read_pictures()
                .and_then(|copied| match copied {
                    CopiedPictures::Picture(picture) => pile.add_copied(picture),
                    CopiedPictures::Files(paths) => {
                        pile.add_copied_files(&paths).map(|added| added > 0)
                    }
                });
        match added {
            Ok(true) => {
                if let Err(error) = present(&app) {
                    eprintln!("SH-PILE-COPIED-001: {error}");
                }
            }
            Ok(false) => {}
            Err(error) => eprintln!("SH-PILE-COPIED-001: {error}"),
        }
    });
}

/// Updates the open tray, or builds one. Never call from the main thread or an
/// event handler: building a WebView window there deadlocks on Windows.
fn present(app: &AppHandle) -> Result<(), SnaphubError> {
    static NEXT: AtomicU32 = AtomicU32::new(1);

    let tray = app.state::<PileTray>();
    let mut open = tray.window()?;
    if let Some(current) = open.as_ref()
        && let Some(window) = app.get_webview_window(&current.label)
    {
        if current.shown {
            keep_on_screen(app, &window)?;
        }
        return announce(app);
    }
    // A new label each time: the previous window may still be shutting down.
    let label = format!("{LABEL_PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
    WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title("CapKit Pile")
        .inner_size(TRAY_SIZE.0, TRAY_SIZE.1)
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .shadow(false)
        .focused(false)
        .visible(false)
        .build()
        .map_err(window_error)?;
    *open = Some(OpenTray {
        label,
        shown: false,
    });
    Ok(())
}

fn announce(app: &AppHandle) -> Result<(), SnaphubError> {
    let pile = app.state::<PileService>().snapshot()?;
    app.emit_filter(
        CHANGED,
        pile,
        |target| matches!(target, tauri::EventTarget::WebviewWindow { label } if is_tray(label) || is_viewer(label)),
    )
    .map_err(window_error)
}

fn close_viewers(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if is_viewer(&label) {
            let _ = window.destroy();
        }
    }
}

fn leave(app: &AppHandle, reduced_motion: bool) -> Result<bool, SnaphubError> {
    let tray = app.state::<PileTray>();
    let mut open = tray.window()?;
    let pile = app.state::<PileService>();
    if pile.is_open() {
        return Ok(false);
    }
    pile.forget_closed()?;
    tray.stop_watching();
    close_viewers(app);
    if let Some(window) = open
        .take()
        .and_then(|open| app.get_webview_window(&open.label))
    {
        if !reduced_motion && let Ok(frame) = window_frame(&window) {
            let screens = screens(app)?;
            let screen = screen_of(frame, &screens).unwrap_or(0);
            let end = entry_start(frame, screen, &screens);
            slide(&window, (frame.x, frame.y), end, LEAVE);
        }
        window.destroy().map_err(window_error)?;
    }
    Ok(true)
}

/// Brings the tray back if the screen it was on is gone.
fn keep_on_screen(app: &AppHandle, window: &WebviewWindow) -> Result<(), SnaphubError> {
    let frame = window_frame(window)?;
    let screens = screens(app)?;
    let position = TrayPosition {
        x: frame.x,
        y: frame.y,
    };
    if screen_of(frame, &screens).is_none() {
        let (frame, _) = place_tray(Some(position), &screens, cursor_screen(app, &screens));
        window
            .set_position(PhysicalPosition::new(frame.x, frame.y))
            .map_err(window_error)?;
    }
    Ok(())
}

async fn on_worker<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, SnaphubError> + Send + 'static,
) -> Result<T, SnaphubError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| SnaphubError::Pile(format!("The pile worker failed: {error}")))?
}

fn ensure_tray(window: &WebviewWindow) -> Result<(), SnaphubError> {
    if is_tray(window.label()) {
        Ok(())
    } else {
        Err(SnaphubError::Window(
            "Only the pile can use this command".into(),
        ))
    }
}

fn ensure_viewer(window: &WebviewWindow) -> Result<(), SnaphubError> {
    if is_viewer(window.label()) {
        Ok(())
    } else {
        Err(SnaphubError::Window(
            "Only the pile's large view can use this command".into(),
        ))
    }
}

fn window_error(error: tauri::Error) -> SnaphubError {
    SnaphubError::Window(error.to_string())
}

fn window_frame(window: &WebviewWindow) -> Result<PhysicalRect, SnaphubError> {
    let position = window.outer_position().map_err(window_error)?;
    let size = window.outer_size().map_err(window_error)?;
    Ok(PhysicalRect {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    })
}

/// Shows the tray at `start` while the app in use keeps focus.
fn reveal(window: &WebviewWindow, start: (i32, i32)) -> Result<(), SnaphubError> {
    #[cfg(target_os = "windows")]
    if let Ok(handle) = window.hwnd() {
        use crate::platform::windows_float;
        let handle = handle.0 as isize;
        if windows_float::move_to(handle, start.0, start.1)
            && windows_float::show_without_focus(handle)
        {
            return Ok(());
        }
    }
    window
        .set_position(PhysicalPosition::new(start.0, start.1))
        .and_then(|()| window.show())
        .map_err(window_error)
}

/// Moves the window one screen refresh at a time. Stops as soon as something
/// else moves it, so grabbing the tray while it arrives works.
#[cfg(target_os = "windows")]
fn slide(window: &WebviewWindow, from: (i32, i32), to: (i32, i32), duration: Duration) {
    use crate::platform::windows_float;

    if from == to {
        return;
    }
    let Ok(handle) = window.hwnd() else {
        return;
    };
    let handle = handle.0 as isize;
    let began = Instant::now();
    let mut last = from;
    loop {
        windows_float::wait_for_frame();
        if windows_float::position(handle) != Some(last) {
            return;
        }
        let elapsed = began.elapsed().as_secs_f64() / duration.as_secs_f64();
        last = between(from, to, ease(elapsed));
        if !windows_float::move_to(handle, last.0, last.1) || elapsed >= 1.0 {
            return;
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn slide(window: &WebviewWindow, _from: (i32, i32), to: (i32, i32), _duration: Duration) {
    let _ = window.set_position(PhysicalPosition::new(to.0, to.1));
}

fn between(from: (i32, i32), to: (i32, i32), progress: f64) -> (i32, i32) {
    let mix = |from: i32, to: i32| {
        (f64::from(from) + (f64::from(to) - f64::from(from)) * progress).round() as i32
    };
    (mix(from.0, to.0), mix(from.1, to.1))
}

/// `cubic-bezier(EASE)` at `time` (0 to 1), as CSS defines it.
fn ease(time: f64) -> f64 {
    let time = time.clamp(0.0, 1.0);
    let curve = |first: f64, second: f64, t: f64| {
        let rest = 1.0 - t;
        3.0 * rest * rest * t * first + 3.0 * rest * t * t * second + t * t * t
    };
    let (mut low, mut high) = (0.0, 1.0);
    for _ in 0..24 {
        let middle = f64::midpoint(low, high);
        if curve(EASE.0, EASE.2, middle) < time {
            low = middle;
        } else {
            high = middle;
        }
    }
    curve(EASE.1, EASE.3, f64::midpoint(low, high))
}

/// One screen, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Screen {
    bounds: PhysicalRect,
    /// Without the taskbar.
    work: PhysicalRect,
    scale: f64,
}

fn screens(app: &AppHandle) -> Result<Vec<Screen>, SnaphubError> {
    let screens: Vec<Screen> = app
        .available_monitors()
        .map_err(window_error)?
        .iter()
        .map(|monitor| {
            let work = monitor.work_area();
            Screen {
                bounds: PhysicalRect {
                    x: monitor.position().x,
                    y: monitor.position().y,
                    width: monitor.size().width,
                    height: monitor.size().height,
                },
                work: PhysicalRect {
                    x: work.position.x,
                    y: work.position.y,
                    width: work.size.width,
                    height: work.size.height,
                },
                scale: monitor.scale_factor(),
            }
        })
        .collect();
    if screens.is_empty() {
        return Err(SnaphubError::Window(
            "No display is available for the pile".into(),
        ));
    }
    Ok(screens)
}

/// The screen the mouse is on, where the shot was just taken.
fn cursor_screen(app: &AppHandle, screens: &[Screen]) -> usize {
    app.cursor_position()
        .ok()
        .and_then(|cursor| {
            let point = (cursor.x.floor() as i32, cursor.y.floor() as i32);
            screens
                .iter()
                .position(|screen| contains(screen.bounds, point))
        })
        .unwrap_or(0)
}

fn right(rect: PhysicalRect) -> i32 {
    rect.x.saturating_add_unsigned(rect.width)
}

fn bottom(rect: PhysicalRect) -> i32 {
    rect.y.saturating_add_unsigned(rect.height)
}

fn contains(rect: PhysicalRect, (x, y): (i32, i32)) -> bool {
    x >= rect.x && x < right(rect) && y >= rect.y && y < bottom(rect)
}

fn overlaps(first: PhysicalRect, second: PhysicalRect) -> bool {
    first.x < right(second)
        && second.x < right(first)
        && first.y < bottom(second)
        && second.y < bottom(first)
}

/// The screen holding the middle of `frame`.
fn screen_of(frame: PhysicalRect, screens: &[Screen]) -> Option<usize> {
    let middle = (
        frame.x.saturating_add_unsigned(frame.width / 2),
        frame.y.saturating_add_unsigned(frame.height / 2),
    );
    screens
        .iter()
        .position(|screen| contains(screen.bounds, middle))
}

fn tray_size(scale: f64) -> (u32, u32) {
    let physical = |logical: f64| (logical * scale).round() as u32;
    (physical(TRAY_SIZE.0), physical(TRAY_SIZE.1))
}

/// Where the tray goes, and on which screen: where it was last put, kept inside
/// the work area, or the bottom right of the screen in use.
fn place_tray(
    saved: Option<TrayPosition>,
    screens: &[Screen],
    current: usize,
) -> (PhysicalRect, usize) {
    if let Some(saved) = saved {
        for (index, screen) in screens.iter().enumerate() {
            let (width, height) = tray_size(screen.scale);
            let frame = PhysicalRect {
                x: saved.x,
                y: saved.y,
                width,
                height,
            };
            if screen_of(frame, screens) == Some(index) {
                return (keep_inside(frame, screen.work), index);
            }
        }
    }
    let screen = screens[current];
    let (width, height) = tray_size(screen.scale);
    let margin = (TRAY_MARGIN * screen.scale).round() as i32;
    let frame = PhysicalRect {
        x: right(screen.work)
            .saturating_sub_unsigned(width)
            .saturating_sub(margin),
        y: bottom(screen.work)
            .saturating_sub_unsigned(height)
            .saturating_sub(margin),
        width,
        height,
    };
    (keep_inside(frame, screen.work), current)
}

fn keep_inside(frame: PhysicalRect, area: PhysicalRect) -> PhysicalRect {
    // `min` before `max`: on a screen smaller than the tray, its top left stays visible.
    PhysicalRect {
        x: frame
            .x
            .min(right(area).saturating_sub_unsigned(frame.width))
            .max(area.x),
        y: frame
            .y
            .min(bottom(area).saturating_sub_unsigned(frame.height))
            .max(area.y),
        ..frame
    }
}

/// Where the tray comes from: beyond the screen's bottom-right corner. With
/// another screen there it would cross that one, so then from below, from the
/// right, or a short slide.
fn entry_start(frame: PhysicalRect, screen: usize, screens: &[Screen]) -> (i32, i32) {
    let own = screens[screen];
    let beyond = (right(own.bounds), bottom(own.bounds));
    let nudge = (24.0 * own.scale).round() as i32;
    [beyond, (frame.x, beyond.1), (beyond.0, frame.y)]
        .into_iter()
        .find(|&(x, y)| {
            let start = PhysicalRect { x, y, ..frame };
            screens
                .iter()
                .enumerate()
                .all(|(index, other)| index == screen || !overlaps(start, other.bounds))
        })
        .unwrap_or((frame.x + nudge, frame.y + nudge))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(x: i32, y: i32, scale: f64) -> Screen {
        let bounds = PhysicalRect {
            x,
            y,
            width: 1920,
            height: 1080,
        };
        Screen {
            bounds,
            work: PhysicalRect {
                height: 1040,
                ..bounds
            },
            scale,
        }
    }

    #[test]
    fn a_new_tray_sits_bottom_right_above_the_taskbar() {
        let (frame, index) = place_tray(None, &[screen(0, 0, 1.0)], 0);
        assert_eq!((frame.x, frame.y), (1920 - 264 - 16, 1040 - 284 - 16));
        assert_eq!((frame.width, frame.height, index), (264, 284, 0));
    }

    #[test]
    fn the_tray_scales_and_works_left_of_the_primary_screen() {
        let screens = [screen(0, 0, 1.0), screen(-1920, -200, 1.5)];
        let (frame, _) = place_tray(None, &screens, 1);
        assert_eq!((frame.width, frame.height), (396, 426));
        assert_eq!((frame.x, frame.y), (-396 - 24, 840 - 426 - 24));

        let saved = TrayPosition { x: -1900, y: -150 };
        let (frame, index) = place_tray(Some(saved), &screens, 0);
        assert_eq!((frame.x, frame.y, index), (-1900, -150, 1));
    }

    #[test]
    fn a_saved_place_stays_inside_the_work_area() {
        let saved = TrayPosition { x: 1750, y: 900 };
        let (frame, _) = place_tray(Some(saved), &[screen(0, 0, 1.0)], 0);
        assert_eq!((frame.x, frame.y), (1920 - 264, 1040 - 284));
    }

    #[test]
    fn a_place_on_an_unplugged_screen_falls_back() {
        let screens = [screen(0, 0, 1.0)];
        let saved = TrayPosition { x: 2500, y: 100 };
        assert_eq!(
            place_tray(Some(saved), &screens, 0),
            place_tray(None, &screens, 0)
        );
    }

    #[test]
    fn a_tray_larger_than_the_screen_keeps_its_top_left() {
        let tiny = PhysicalRect {
            x: 10,
            y: 20,
            width: 100,
            height: 100,
        };
        let frame = PhysicalRect {
            x: 50,
            y: 50,
            width: 264,
            height: 284,
        };
        let kept = keep_inside(frame, tiny);
        assert_eq!((kept.x, kept.y), (10, 20));
    }

    #[test]
    fn the_tray_never_crosses_another_screen_on_its_way_in() {
        let main = screen(0, 0, 1.0);
        let (frame, _) = place_tray(None, &[main], 0);
        assert_eq!(entry_start(frame, 0, &[main]), (1920, 1080));
        // Beside it: the corner itself is free, being below that screen.
        let beside = [main, screen(1920, 0, 1.0)];
        assert_eq!(entry_start(frame, 0, &beside), (1920, 1080));
        // One reaching past the corner: straight up from below.
        let lower = [main, screen(1920, 300, 1.0)];
        assert_eq!(entry_start(frame, 0, &lower), (frame.x, 1080));
        // One below: from the right.
        let below = [main, screen(100, 1080, 1.0)];
        assert_eq!(entry_start(frame, 0, &below), (1920, frame.y));
        // Both: a short slide in place.
        let both = [main, screen(1920, 300, 1.0), screen(0, 1080, 1.0)];
        assert_eq!(entry_start(frame, 0, &both), (frame.x + 24, frame.y + 24));
    }

    #[test]
    fn the_curve_starts_and_lands_exactly_and_never_turns_back() {
        assert!(ease(0.0).abs() < 1e-6);
        assert!((ease(1.0) - 1.0).abs() < 1e-6);
        assert!((ease(7.0) - 1.0).abs() < 1e-6);
        assert!(ease(0.1) < 0.1, "starts softly");
        assert!(ease(0.6) > 0.8, "lands calmly");
        let steps: Vec<f64> = (0..=50).map(|step| ease(f64::from(step) / 50.0)).collect();
        assert!(steps.is_sorted());
        assert_eq!(between((10, -10), (110, 90), 0.5), (60, 40));
    }

    #[test]
    fn actions_use_the_names_the_page_sends() {
        let action: PileAction = serde_json::from_str("\"copy-and-save\"").unwrap();
        assert_eq!(action, PileAction::CopyAndSave);
        assert!(serde_json::from_str::<PileAction>("\"delete\"").is_err());
        assert!(is_tray("pile-3") && !is_tray("pin-3"));
        assert!(is_viewer("pileview-1") && !is_tray("pileview-1") && !is_viewer("pile-1"));
    }
}
