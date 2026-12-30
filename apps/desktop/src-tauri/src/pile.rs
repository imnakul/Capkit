//! The pile's tray and its large view: their windows, how the tray moves, and
//! the commands their pages call.
//!
//! Each page asks to be shown once it is ready, so nothing arrives half drawn.
//! The large view is built hidden as soon as the tray is there and then reused:
//! starting a page takes seconds, showing a finished one does not. Every window
//! step runs off the main thread, one at a time.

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
const VIEW: &str = "capkit://pile-view";
const NOTICE: &str = "capkit://pile-notice";
const DRAWING: &str = "capkit://pile-drawing";
/// A copied SVG larger than this is refused: it travels to the page as text.
const DRAWING_LIMIT: u64 = 20 * 1024 * 1024;
/// A dropped file larger than this is refused instead of being read.
const DROP_LIMIT: usize = 100 * 1024 * 1024;

struct OpenTray {
    label: String,
    shown: bool,
    /// Where the tray was when the shortcut hid it.
    tucked: Option<TrayPosition>,
}

/// A copied SVG for the tray's page to draw.
#[derive(Debug, Clone, Serialize)]
struct DrawingDto {
    name: String,
    svg: String,
}

/// One request to show an image large. `turn` tells the page a new request from a repeated one.
#[derive(Debug, Clone, PartialEq, Serialize)]
struct ViewDto {
    turn: u32,
    id: String,
    /// The tray on that screen, in CSS pixels: the view grows out of it.
    origin: OriginDto,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
struct OriginDto {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

pub(crate) struct PileTray {
    pictures: Arc<dyn CopiedPictureBackend>,
    /// Held for a whole window step, so opening and leaving can't overlap.
    window: Mutex<Option<OpenTray>>,
    watch: Mutex<Option<Box<dyn ClipboardWatch>>>,
    /// The label of the large view's window. Lock `window` first.
    viewer: Mutex<Option<String>>,
    /// What the large view shows. Commands on the main thread read it, so it is
    /// never held during a window step.
    view: Mutex<Option<ViewDto>>,
}

impl PileTray {
    pub(crate) fn new(pictures: Arc<dyn CopiedPictureBackend>) -> Self {
        Self {
            pictures,
            window: Mutex::new(None),
            watch: Mutex::new(None),
            viewer: Mutex::new(None),
            view: Mutex::new(None),
        }
    }

    fn window(&self) -> Result<MutexGuard<'_, Option<OpenTray>>, SnaphubError> {
        self.window
            .lock()
            .map_err(|_| SnaphubError::Pile("The pile window is unavailable".into()))
    }

    fn view(&self) -> Result<MutexGuard<'_, Option<ViewDto>>, SnaphubError> {
        self.view
            .lock()
            .map_err(|_| SnaphubError::Pile("The large view is unavailable".into()))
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenedViewDto {
    glass: bool,
    pile: PileDto,
    /// An image asked for while the page was still loading.
    view: Option<ViewDto>,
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
    /// Of those, the ones that were saved before and not saved again.
    already_saved: usize,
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

/// The pile shortcut: opens a pile to collect into, hides it with its images,
/// or brings it back.
pub(crate) fn toggle(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let pile = app.state::<PileService>();
        // Its images are being copied or saved, or another press is still at work.
        let Ok(run) = pile.begin() else {
            return;
        };
        let result = if pile.is_collecting() {
            put_away(&app)
        } else {
            let was_open = pile.is_open();
            pile.open().and_then(|()| {
                // Free again before the tray slides in, so its buttons work at once.
                drop(run);
                present(&app).inspect_err(|_| {
                    // Without a tray, a new pile would collect unseen.
                    if !was_open {
                        let _ = pile.close();
                    }
                })
            })
        };
        if let Err(error) = result {
            eprintln!("SH-PILE-TOGGLE-001: {error}");
        }
    });
}

/// Hides the tray and keeps its images. An empty pile has none, so it closes.
fn put_away(app: &AppHandle) -> Result<(), SnaphubError> {
    let tray = app.state::<PileTray>();
    let mut open = tray.window()?;
    let pile = app.state::<PileService>();
    let Some((current, window)) = open
        .as_mut()
        .filter(|open| open.shown && open.tucked.is_none())
        .and_then(|open| {
            let window = app.get_webview_window(&open.label)?;
            Some((open, window))
        })
    else {
        return Ok(());
    };
    if !pile.hide()? {
        pile.close()?;
        return announce(app);
    }
    tray.close_viewer(app);
    announce(app)?;
    let frame = window_frame(&window)?;
    slide_out(app, &window, frame, !animations_enabled())?;
    window.hide().map_err(window_error)?;
    current.tucked = Some(TrayPosition {
        x: frame.x,
        y: frame.y,
    });
    Ok(())
}

/// The window was asked to close (Alt+F4): the tray is put away, or, when the
/// pile is already closed, the time to undo ends.
pub(crate) fn close_requested(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let pile = app.state::<PileService>();
        let result = if pile.is_open() {
            pile.begin().and_then(|_run| put_away(&app))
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
        let Some(current) = open
            .as_mut()
            .filter(|open| open.label == window.label() && !open.shown)
        else {
            return Ok(());
        };
        arrive(&app, &window, position, reduced_motion)?;
        current.shown = true;
        drop(open);
        // Now, so building it can't disturb the slide.
        prepare_viewer(&app);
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

/// Opens the large view at one image, on the screen the tray is on.
#[tauri::command]
pub(crate) async fn pile_view(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<(), SnaphubError> {
    ensure_tray(&window)?;
    on_worker(move || {
        static TURN: AtomicU32 = AtomicU32::new(1);

        if !app.state::<PileService>().contains(&id) {
            return Err(SnaphubError::Pile(
                "That image is no longer in the pile".into(),
            ));
        }
        let tray = app.state::<PileTray>();
        let _open = tray.window()?;
        let viewer = viewer_window(&app)?;
        if viewer.is_visible().map_err(window_error)? {
            return Ok(());
        }
        let frame = window_frame(&window)?;
        let screens = screens(&app)?;
        let screen = screens[screen_of(frame, &screens).unwrap_or(0)];
        let bounds = screen.bounds;
        viewer
            .set_position(PhysicalPosition::new(bounds.x, bounds.y))
            .and_then(|()| viewer.set_size(PhysicalSize::new(bounds.width, bounds.height)))
            .map_err(window_error)?;
        let view = ViewDto {
            turn: TURN.fetch_add(1, Ordering::Relaxed),
            id,
            origin: origin_on(screen, frame),
        };
        // A page that is still loading reads it when it opens.
        *tray.view()? = Some(view.clone());
        app.emit_to(
            tauri::EventTarget::webview_window(viewer.label()),
            VIEW,
            view,
        )
        .map_err(window_error)
    })
    .await
}

/// Prepares the hidden large view and tells its page what the pile holds.
#[tauri::command]
pub(crate) fn pile_view_open(
    window: WebviewWindow,
    recording: tauri::State<'_, RecordingService>,
    pile: tauri::State<'_, PileService>,
    tray: tauri::State<'_, PileTray>,
) -> Result<OpenedViewDto, SnaphubError> {
    ensure_viewer(&window)?;
    let mut glass = false;
    if let Ok(handle) = window.hwnd() {
        let _ = recording.set_capture_exclusion(handle.0 as isize, true);
        #[cfg(target_os = "windows")]
        {
            glass = crate::platform::windows_glass::apply_blur(handle.0);
        }
    }
    let view = tray.view()?.clone();
    Ok(OpenedViewDto {
        glass,
        pile: pile.snapshot()?,
        view,
    })
}

/// Shows the large view and gives it the keyboard, for Escape and the arrows.
#[tauri::command]
pub(crate) fn pile_view_show(
    window: WebviewWindow,
    tray: tauri::State<'_, PileTray>,
    turn: u32,
) -> Result<(), SnaphubError> {
    ensure_viewer(&window)?;
    if tray.view()?.as_ref().is_none_or(|view| view.turn != turn) {
        return Ok(());
    }
    window
        .show()
        .and_then(|()| window.set_focus())
        .map_err(window_error)
}

/// Hides the large view and keeps it ready for the next image.
#[tauri::command]
pub(crate) fn pile_view_close(
    window: WebviewWindow,
    tray: tauri::State<'_, PileTray>,
) -> Result<(), SnaphubError> {
    ensure_viewer(&window)?;
    *tray.view()? = None;
    window.hide().map_err(window_error)
}

/// Ticks or unticks images, for the tray and the large view alike.
#[tauri::command]
pub(crate) fn pile_select(
    window: WebviewWindow,
    app: AppHandle,
    pile: tauri::State<'_, PileService>,
    ids: Vec<String>,
    selected: bool,
) -> Result<PileDto, SnaphubError> {
    ensure_pile_window(&window)?;
    pile.select(&ids, selected)?;
    announce(&app)?;
    pile.snapshot()
}

/// Adds one image dropped on the tray. The body is the file; the page sends its name.
#[tauri::command]
pub(crate) async fn pile_drop(
    window: WebviewWindow,
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<(), SnaphubError> {
    ensure_tray(&window)?;
    let name = request
        .headers()
        .get("x-capkit-name")
        .and_then(|value| value.to_str().ok())
        // JSON with everything outside ASCII escaped, because headers cannot carry it.
        .and_then(|value| serde_json::from_str::<String>(value).ok());
    let (Some(name), tauri::ipc::InvokeBody::Raw(bytes)) = (name, request.body()) else {
        return Err(SnaphubError::Pile("That image could not be read".into()));
    };
    if bytes.len() > DROP_LIMIT {
        return Err(SnaphubError::Pile(format!("{name} is larger than 100 MB")));
    }
    // Something copied joins only an open pile; something dropped opens it again.
    let copied = request.headers().contains_key("x-capkit-copied");
    let bytes = bytes.clone();
    on_worker(move || {
        let pile = app.state::<PileService>();
        if !copied {
            pile.add_dropped(&name, &bytes)?;
        } else if !pile.add_copied_drawing(&name, &bytes)? {
            return Ok(());
        }
        present(&app)
    })
    .await
}

/// Hides the tray and keeps its images. The shortcut brings it back.
#[tauri::command]
pub(crate) async fn pile_hide(window: WebviewWindow, app: AppHandle) -> Result<(), SnaphubError> {
    ensure_tray(&window)?;
    on_worker(move || {
        let pile = app.state::<PileService>();
        let _run = pile.begin()?;
        put_away(&app)
    })
    .await
}

#[tauri::command]
pub(crate) fn pile_remove(
    window: WebviewWindow,
    app: AppHandle,
    pile: tauri::State<'_, PileService>,
    id: String,
) -> Result<PileDto, SnaphubError> {
    ensure_pile_window(&window)?;
    pile.remove(&id)?;
    announce(&app)?;
    pile.snapshot()
}

/// Drags one image out as a file. It stays in the pile. Returns when the drag is
/// over, so the tray knows its own image when it is dropped back.
#[tauri::command]
pub(crate) async fn pile_drag(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<(), SnaphubError> {
    ensure_tray(&window)?;
    on_worker(move || {
        let item = app.state::<PileService>().share(&id)?;
        let end = drag_file_out(&window, item.path, item.preview)?;
        let _ = end.recv();
        Ok(())
    })
    .await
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

/// Copies or saves the ticked images, or all without any. They stay when the pile
/// is kept open, and leave it otherwise. On failure everything stays for another try.
#[tauri::command]
pub(crate) async fn pile_finish(
    window: WebviewWindow,
    app: AppHandle,
    action: PileAction,
    keep_open: bool,
) -> Result<FinishedPileDto, SnaphubError> {
    ensure_pile_window(&window)?;
    on_worker(move || {
        let pile = app.state::<PileService>();
        let _run = pile.begin()?;
        let chosen = pile.chosen()?;
        let already_saved = if matches!(action, PileAction::Copy) {
            0
        } else {
            save_all(&app, &chosen)?
        };
        // Read again: saving recorded where each image went, and one may have been removed.
        let finished: Vec<PileItem> = pile
            .items()?
            .into_iter()
            .filter(|item| chosen.iter().any(|other| other.id == item.id))
            .collect();
        if finished.is_empty() {
            return Err(SnaphubError::Pile("The pile is empty".into()));
        }
        if !matches!(action, PileAction::Save) {
            copy_all(&app, &finished)?;
        }
        pile.finish(&finished, keep_open)?;
        announce(&app)?;
        Ok(FinishedPileDto {
            count: finished.len(),
            already_saved,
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

/// Saves the images that have no saved file yet and returns how many already had one.
fn save_all(app: &AppHandle, items: &[PileItem]) -> Result<usize, SnaphubError> {
    let capture = app.state::<CaptureService>();
    let pile = app.state::<PileService>();
    let mut already_saved = 0;
    for (index, item) in items.iter().enumerate() {
        if item.saved_file().is_some() {
            already_saved += 1;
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
    Ok(already_saved)
}

fn copy_all(app: &AppHandle, items: &[PileItem]) -> Result<(), SnaphubError> {
    let capture = app.state::<CaptureService>();
    if let [item] = items {
        return capture.copy_image_path(&item.path);
    }
    let pile = app.state::<PileService>();
    let mut paths = Vec::with_capacity(items.len());
    for item in items {
        match item.saved_file() {
            Some(saved) => paths.push(saved.to_path_buf()),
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
        if !pile.is_collecting() {
            return;
        }
        let added =
            app.state::<PileTray>()
                .pictures
                .read_pictures()
                .and_then(|copied| match copied {
                    CopiedPictures::Picture(picture) => pile.add_copied(picture),
                    CopiedPictures::Files(paths) => pile
                        .add_copied_files(&paths)
                        .inspect(|added| {
                            if added.full {
                                notify(&app, pile.ensure_room());
                            }
                            for path in &added.drawings {
                                notify(&app, send_drawing(&app, path));
                            }
                        })
                        .map(|added| added.count > 0),
                });
        match added {
            Ok(true) => {
                if let Err(error) = present(&app) {
                    eprintln!("SH-PILE-COPIED-001: {error}");
                }
            }
            Ok(false) => {}
            Err(error) => {
                eprintln!("SH-PILE-COPIED-001: {error}");
                notify(&app, Err(error));
            }
        }
    });
}

/// Hands a copied SVG to the tray, which draws it and sends it back as a picture.
fn send_drawing(app: &AppHandle, path: &std::path::Path) -> Result<(), SnaphubError> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let unreadable = |_| SnaphubError::Pile(format!("CapKit can't open {name} as an image"));
    if std::fs::metadata(path).map_err(unreadable)?.len() > DRAWING_LIMIT {
        return Err(SnaphubError::Pile(format!("{name} is larger than 20 MB")));
    }
    let svg = std::fs::read_to_string(path).map_err(unreadable)?;
    let drawing = DrawingDto {
        name: name.clone().into_owned(),
        svg,
    };
    app.emit_filter(
        DRAWING,
        drawing,
        |target| matches!(target, tauri::EventTarget::WebviewWindow { label } if is_tray(label)),
    )
    .map_err(|error| SnaphubError::Pile(error.to_string()))
}

/// Tells the tray why something didn't join.
fn notify(app: &AppHandle, result: Result<(), SnaphubError>) {
    if let Err(error) = result {
        let _ = app.emit_filter(
            NOTICE,
            error.to_string(),
            |target| matches!(target, tauri::EventTarget::WebviewWindow { label } if is_tray(label)),
        );
    }
}

/// Updates the open tray, brings a hidden one back, or builds one. Never call from the main thread or an
/// event handler: building a WebView window there deadlocks on Windows.
fn present(app: &AppHandle) -> Result<(), SnaphubError> {
    static NEXT: AtomicU32 = AtomicU32::new(1);

    let tray = app.state::<PileTray>();
    let mut open = tray.window()?;
    // Under the lock: hiding may have finished just before this.
    app.state::<PileService>().unhide()?;
    if let Some(current) = open.as_mut()
        && let Some(window) = app.get_webview_window(&current.label)
    {
        announce(app)?;
        if let Some(place) = current.tucked {
            arrive(app, &window, Some(place), !animations_enabled())?;
            current.tucked = None;
            drop(open);
            prepare_viewer(app);
        } else if current.shown {
            keep_on_screen(app, &window)?;
        }
        return Ok(());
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
        // Tauri's own handler takes files only; the page also takes images from a browser.
        .disable_drag_drop_handler()
        .build()
        .map_err(window_error)?;
    *open = Some(OpenTray {
        label,
        shown: false,
        tucked: None,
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

/// Builds the large view ahead of time. Without it the first click builds it.
fn prepare_viewer(app: &AppHandle) {
    let tray = app.state::<PileTray>();
    let result = tray.window().and_then(|open| {
        // The tray may have left or been hidden meanwhile.
        if open.as_ref().is_some_and(|open| open.tucked.is_none()) {
            viewer_window(app).map(drop)
        } else {
            Ok(())
        }
    });
    if let Err(error) = result {
        eprintln!("SH-PILE-VIEW-001: {error}");
    }
}

/// The large view's window, built if needed. Call with the tray's window locked.
fn viewer_window(app: &AppHandle) -> Result<WebviewWindow, SnaphubError> {
    static NEXT: AtomicU32 = AtomicU32::new(1);

    let tray = app.state::<PileTray>();
    let mut viewer = tray
        .viewer
        .lock()
        .map_err(|_| SnaphubError::Pile("The large view is unavailable".into()))?;
    if let Some(window) = viewer
        .as_ref()
        .and_then(|label| app.get_webview_window(label))
    {
        return Ok(window);
    }
    let label = format!("{VIEWER_PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title("CapKit Pile image")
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
    *viewer = Some(label);
    Ok(window)
}

impl PileTray {
    /// Ends the large view, so a hidden pile leaves no page running for it.
    fn close_viewer(&self, app: &AppHandle) {
        if let Ok(mut view) = self.view() {
            *view = None;
        }
        let label = self.viewer.lock().ok().and_then(|mut viewer| viewer.take());
        if let Some(window) = label.and_then(|label| app.get_webview_window(&label)) {
            let _ = window.destroy();
        }
    }
}

/// Places a hidden tray and slides it in.
fn arrive(
    app: &AppHandle,
    window: &WebviewWindow,
    position: Option<TrayPosition>,
    reduced_motion: bool,
) -> Result<(), SnaphubError> {
    let screens = screens(app)?;
    let (frame, screen) = place_tray(position, &screens, cursor_screen(app, &screens));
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
    reveal(window, start)?;
    slide(window, start, target, ENTER);
    Ok(())
}

fn slide_out(
    app: &AppHandle,
    window: &WebviewWindow,
    frame: PhysicalRect,
    reduced_motion: bool,
) -> Result<(), SnaphubError> {
    if !reduced_motion {
        let screens = screens(app)?;
        let screen = screen_of(frame, &screens).unwrap_or(0);
        let end = entry_start(frame, screen, &screens);
        slide(window, (frame.x, frame.y), end, LEAVE);
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn animations_enabled() -> bool {
    crate::platform::windows_float::animations_enabled()
}

#[cfg(not(target_os = "windows"))]
fn animations_enabled() -> bool {
    true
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
    tray.close_viewer(app);
    if let Some(window) = open
        .take()
        .and_then(|open| app.get_webview_window(&open.label))
    {
        if let Ok(frame) = window_frame(&window) {
            slide_out(app, &window, frame, reduced_motion)?;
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

fn ensure_pile_window(window: &WebviewWindow) -> Result<(), SnaphubError> {
    if is_viewer(window.label()) {
        Ok(())
    } else {
        ensure_tray(window)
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

/// `frame` as a page covering `screen` sees it.
fn origin_on(screen: Screen, frame: PhysicalRect) -> OriginDto {
    OriginDto {
        x: f64::from(frame.x - screen.bounds.x) / screen.scale,
        y: f64::from(frame.y - screen.bounds.y) / screen.scale,
        width: f64::from(frame.width) / screen.scale,
        height: f64::from(frame.height) / screen.scale,
    }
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
    fn the_large_view_grows_from_the_tray_on_its_own_screen() {
        let frame = PhysicalRect {
            x: -396,
            y: 400,
            width: 396,
            height: 426,
        };
        let origin = origin_on(screen(-1920, -200, 1.5), frame);
        assert_eq!((origin.x, origin.y), (1016.0, 400.0));
        assert_eq!((origin.width, origin.height), (264.0, 284.0));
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
