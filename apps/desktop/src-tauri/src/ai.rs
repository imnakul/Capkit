//! AI control's commands: what the dashboard page may ask for on behalf of an AI app.
//!
//! The page runs the tools, but it cannot take a picture, record or write a file for one by
//! itself: every command here takes the id of a request that is still running, and captures also
//! need the user's Allow in a Windows dialog the page cannot draw or press.

use std::{
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

use crate::{
    domain::{RecordingArtifactsDto, RecordingRequestDto, Rect},
    emit_capture_saved,
    error::{SnaphubError, save_problem},
    platform::{
        windows_prompt,
        xcap_backend::{self, ScreenDto},
    },
    services::{
        ai_control::{
            self, AiContent, AiControl, AiHost, AiRequestDto, AiStatusDto, readable_text,
        },
        ai_files::{self, AiFolderDto, AiMediaDto, EXPORT_FOLDER},
        capture::CaptureService,
        packs::{self, PackItemDto, PackProgressDto, PackStore},
        recording::RecordingService,
        studio::StudioExport,
    },
};

const ANSWER_WITHIN: Duration = Duration::from_secs(60);
/// The dialog needs to be off the screen before a picture of the screen is taken.
const DIALOG_LEAVES: Duration = Duration::from_millis(250);
const DECLINED: &str = "The user did not allow this. Do not ask again unless they tell you to.";
const SMALLEST_AREA: f64 = 16.0;

/// One question at a time, so an answer can never land on a dialog that just replaced another.
#[derive(Default)]
pub struct Approval(tokio::sync::Mutex<()>);

/// True while a recording runs that an AI app started. Only that one may be stopped by an AI app.
static AI_RECORDING: AtomicBool = AtomicBool::new(false);

/// Any recording ended, whoever stopped it.
pub fn recording_ended() {
    AI_RECORDING.store(false, Ordering::SeqCst);
}

pub struct DashboardHost(pub AppHandle);

impl AiHost for DashboardHost {
    fn status_changed(&self, status: &AiStatusDto) {
        let _ = self
            .0
            .emit_to("dashboard", ai_control::STATUS_EVENT, status.clone());
    }

    fn send_request(&self, request: &AiRequestDto) {
        let _ = self
            .0
            .emit_to("dashboard", ai_control::REQUEST_EVENT, request.clone());
    }

    fn send_cancel(&self, id: &str) {
        let _ = self
            .0
            .emit_to("dashboard", ai_control::CANCEL_EVENT, id.to_owned());
    }

    fn open_page(&self) -> Result<(), SnaphubError> {
        crate::open_dashboard_unseen(&self.0)
    }

    fn close_unseen_page(&self) {
        crate::close_unseen_dashboard(&self.0);
    }
}

fn ensure_dashboard(window: &WebviewWindow) -> Result<(), SnaphubError> {
    if window.label() == "dashboard" {
        Ok(())
    } else {
        Err(SnaphubError::Ai(
            "AI control is managed from the dashboard".into(),
        ))
    }
}

/// Everything below acts for one request, so it stops being possible the moment that ends.
fn ensure_request(window: &WebviewWindow, request: &str) -> Result<String, SnaphubError> {
    ensure_dashboard(window)?;
    window.state::<AiControl>().client_of(request)
}

async fn off_main_thread<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, SnaphubError> + Send + 'static,
) -> Result<T, SnaphubError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(SnaphubError::ai)?
}

async fn approve(
    app: &AppHandle,
    request: &str,
    question: String,
    detail: String,
) -> Result<(), SnaphubError> {
    let approval = app.state::<Approval>();
    let _turn = approval.0.lock().await;
    let service = app.state::<AiControl>().inner().clone();
    let id = request.to_owned();
    let allowed = off_main_thread(move || {
        Ok(service.is_live(&id)
            && windows_prompt::ask(&question, &detail, ANSWER_WITHIN, &|| service.is_live(&id)))
    })
    .await?;
    // Cancelled while the dialog was open: say so instead of capturing for nobody.
    app.state::<AiControl>().client_of(request)?;
    if !allowed {
        return Err(SnaphubError::Ai(DECLINED.into()));
    }
    tokio::time::sleep(DIALOG_LEAVES).await;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The switch and the requests
// ---------------------------------------------------------------------------------------------

#[tauri::command]
pub fn ai_status(service: State<'_, AiControl>) -> AiStatusDto {
    service.status()
}

#[tauri::command]
pub async fn ai_set_enabled(
    window: WebviewWindow,
    enabled: bool,
) -> Result<AiStatusDto, SnaphubError> {
    ensure_dashboard(&window)?;
    let service = window.state::<AiControl>().inner().clone();
    service.set_enabled(enabled).await
}

#[tauri::command]
pub fn ai_ready(window: WebviewWindow, service: State<'_, AiControl>) -> Result<(), SnaphubError> {
    ensure_dashboard(&window)?;
    service.page_ready();
    Ok(())
}

#[tauri::command]
pub fn ai_respond(
    window: WebviewWindow,
    service: State<'_, AiControl>,
    request: String,
    is_error: bool,
    content: Vec<AiContent>,
) -> Result<(), SnaphubError> {
    ensure_dashboard(&window)?;
    service.respond(&request, is_error, content);
    Ok(())
}

#[tauri::command]
pub fn ai_progress(
    window: WebviewWindow,
    service: State<'_, AiControl>,
    request: String,
    fraction: f64,
    message: String,
) -> Result<(), SnaphubError> {
    ensure_dashboard(&window)?;
    service.progress(&request, fraction, message);
    Ok(())
}

/// Brings the dashboard to the front so the user can see the work.
#[tauri::command]
pub async fn ai_show_dashboard(window: WebviewWindow, request: String) -> Result<(), SnaphubError> {
    ensure_request(&window, &request)?;
    crate::show_dashboard(window.app_handle())
}

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

#[tauri::command]
pub async fn ai_open_media(
    window: WebviewWindow,
    request: String,
    path: String,
) -> Result<AiMediaDto, SnaphubError> {
    ensure_request(&window, &request)?;
    let app = window.app_handle().clone();
    off_main_thread(move || {
        let media = ai_files::describe_media(&path)?;
        app.asset_protocol_scope()
            .allow_file(&media.path)
            .map_err(SnaphubError::ai)?;
        Ok(media)
    })
    .await
}

#[tauri::command]
pub async fn ai_list_folder(
    window: WebviewWindow,
    request: String,
    folder: String,
) -> Result<AiFolderDto, SnaphubError> {
    ensure_request(&window, &request)?;
    off_main_thread(move || ai_files::list_folder(&folder)).await
}

fn export_folder(app: &AppHandle) -> Result<PathBuf, SnaphubError> {
    Ok(app
        .state::<CaptureService>()
        .save_directory()?
        .join(EXPORT_FOLDER))
}

/// Saves a finished picture. The body is the file; the page chooses a name, never a folder.
#[tauri::command]
pub async fn ai_save_image(
    window: WebviewWindow,
    request: tauri::ipc::Request<'_>,
) -> Result<PathBuf, SnaphubError> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned)
    };
    let (Some(id), Some(name), Some(extension), tauri::ipc::InvokeBody::Raw(bytes)) = (
        header("x-capkit-request"),
        // JSON with everything outside ASCII escaped, because headers cannot carry it.
        header("x-capkit-name").and_then(|name| serde_json::from_str::<String>(&name).ok()),
        header("x-capkit-type"),
        request.body(),
    ) else {
        return Err(SnaphubError::Ai("Invalid picture export".into()));
    };
    ensure_request(&window, &id)?;
    let folder = export_folder(window.app_handle())?;
    let bytes = bytes.clone();
    off_main_thread(move || ai_files::save_image(&folder, &name, &extension, &bytes)).await
}

/// Starts a video export under a free name. The page then writes and finishes it like any other.
#[tauri::command]
pub async fn ai_begin_export(
    window: WebviewWindow,
    request: String,
    name: String,
    format: String,
) -> Result<String, SnaphubError> {
    ensure_request(&window, &request)?;
    if !matches!(format.as_str(), "mp4" | "gif") {
        return Err(SnaphubError::Ai("Export as mp4 or gif".into()));
    }
    let app = window.app_handle().clone();
    off_main_thread(move || {
        let folder = export_folder(&app)?;
        std::fs::create_dir_all(&folder)
            .map_err(|error| SnaphubError::Ai(save_problem(&folder, &error)))?;
        let file = format!("{}.{format}", ai_files::safe_stem(&name));
        app.state::<StudioExport>().begin_new(folder.join(file))
    })
    .await
}

/// Downloads one of CapKit's own optional devices, if the user agrees.
#[tauri::command]
pub async fn ai_download_pack(
    window: WebviewWindow,
    request: String,
    id: String,
) -> Result<PackItemDto, SnaphubError> {
    let client = ensure_request(&window, &request)?;
    let app = window.app_handle().clone();
    let store = app.state::<PackStore>();
    let host = store.host(&id)?;
    approve(
        &app,
        &request,
        format!("Let {client} download a device for Studio?"),
        format!("CapKit will download “{id}” from {host}. You can remove it in Studio."),
    )
    .await?;
    store
        .download(&id, |percent| {
            let progress = PackProgressDto {
                id: id.clone(),
                percent,
            };
            let _ = app.emit_to("dashboard", packs::PROGRESS_EVENT, progress);
        })
        .await
}

// ---------------------------------------------------------------------------------------------
// Captures
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum CaptureTarget {
    Screen {
        /// As `ai_screens` numbers them. The main screen when left out.
        number: Option<usize>,
        /// Physical pixels from the screen's top left corner.
        area: Option<Rect>,
    },
    Window {
        title: String,
    },
}

#[derive(Debug, Clone, PartialEq)]
struct Subject {
    /// What the dialog says is captured.
    description: String,
    display_id: String,
    window: Option<(u32, String)>,
    /// Physical desktop pixels.
    bounds: Rect,
    /// Physical pixels within the screen, or `None` for all of it.
    region: Option<Rect>,
}

/// Screens are described without taking a picture of any of them.
#[tauri::command]
pub async fn ai_screens(
    window: WebviewWindow,
    request: String,
) -> Result<Vec<ScreenDto>, SnaphubError> {
    ensure_request(&window, &request)?;
    off_main_thread(xcap_backend::screens).await
}

fn find_subject(target: CaptureTarget) -> Result<Subject, SnaphubError> {
    match target {
        CaptureTarget::Screen { number, area } => {
            screen_subject(&xcap_backend::screens()?, number, area)
        }
        CaptureTarget::Window { title } => {
            let window = xcap_backend::find_window(&title)?;
            Ok(Subject {
                description: format!("the window “{}”", readable_text(&window.title, 120)),
                display_id: window.display_id,
                window: Some((window.id, window.title)),
                bounds: window.bounds,
                region: None,
            })
        }
    }
}

fn screen_subject(
    screens: &[ScreenDto],
    number: Option<usize>,
    area: Option<Rect>,
) -> Result<Subject, SnaphubError> {
    let screen = match number {
        Some(number) => screens.iter().find(|screen| screen.number == number),
        None => screens
            .iter()
            .find(|screen| screen.is_primary)
            .or_else(|| screens.first()),
    }
    .ok_or_else(|| SnaphubError::Ai("There is no such screen. capkit_status lists them.".into()))?;
    let which = if screens.len() > 1 {
        format!("screen {}", screen.number)
    } else {
        "your screen".into()
    };
    let Some(area) = area else {
        return Ok(Subject {
            description: format!("everything on {which}"),
            display_id: screen.id.clone(),
            window: None,
            bounds: screen.bounds,
            region: None,
        });
    };
    let region = Rect {
        x: area.x.round(),
        y: area.y.round(),
        width: area.width.round(),
        height: area.height.round(),
    };
    // Written so that a value that is not a number fails too.
    let inside = region.x >= 0.0
        && region.y >= 0.0
        && region.width >= SMALLEST_AREA
        && region.height >= SMALLEST_AREA
        && region.x + region.width <= screen.bounds.width
        && region.y + region.height <= screen.bounds.height;
    if !inside {
        return Err(SnaphubError::Ai(format!(
            "The area must be at least {SMALLEST_AREA} pixels each way and inside the screen, which is {} × {} pixels.",
            screen.bounds.width, screen.bounds.height
        )));
    }
    Ok(Subject {
        description: format!(
            "a {} × {} pixel area of {which}",
            region.width, region.height
        ),
        display_id: screen.id.clone(),
        window: None,
        bounds: Rect {
            x: screen.bounds.x + region.x,
            y: screen.bounds.y + region.y,
            ..region
        },
        region: Some(region),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiScreenshotDto {
    path: String,
    width: u32,
    height: u32,
}

#[tauri::command]
pub async fn ai_take_screenshot(
    window: WebviewWindow,
    request: String,
    target: CaptureTarget,
) -> Result<AiScreenshotDto, SnaphubError> {
    let client = ensure_request(&window, &request)?;
    let app = window.app_handle().clone();
    let subject = off_main_thread(move || find_subject(target)).await?;
    approve(
        &app,
        &request,
        format!("Let {client} take a screenshot?"),
        format!(
            "It will get a picture of {}. The picture is also saved with your screenshots.",
            subject.description
        ),
    )
    .await?;
    off_main_thread(move || {
        let (image, title) = match &subject.window {
            Some((id, title)) => (xcap_backend::capture_window(*id)?, Some(title.as_str())),
            None => (xcap_backend::capture_screen(&subject.display_id)?, None),
        };
        let image = match subject.region {
            // Checked against the screen above; the picture can still be smaller if the
            // resolution changed since, and cropping keeps to what is there.
            Some(area) => image::imageops::crop_imm(
                &image,
                area.x as u32,
                area.y as u32,
                area.width as u32,
                area.height as u32,
            )
            .to_image(),
            None => image,
        };
        if image.width() == 0 || image.height() == 0 {
            return Err(SnaphubError::Capture("There was nothing to capture".into()));
        }
        let path = app
            .state::<CaptureService>()
            .save_named_image(&image, title)?;
        let _ = app.asset_protocol_scope().allow_file(&path);
        let path = path.to_string_lossy().into_owned();
        emit_capture_saved(&app, &path);
        Ok(AiScreenshotDto {
            path,
            width: image.width(),
            height: image.height(),
        })
    })
    .await
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AiRecordingOptions {
    fps: u32,
    capture_cursor: bool,
    system_audio: bool,
    microphone: bool,
    microphone_device_id: Option<String>,
    system_audio_device_id: Option<String>,
}

fn recording_detail(subject: &Subject, options: &AiRecordingOptions) -> String {
    let sound = match (options.system_audio, options.microphone) {
        (true, true) => ", with this computer’s sound and your microphone",
        (true, false) => ", with this computer’s sound",
        (false, true) => ", with your microphone",
        (false, false) => ", without sound",
    };
    format!(
        "It will record {}{sound}. You can pause or stop it in the recorder at any time.",
        subject.description
    )
}

#[tauri::command]
pub async fn ai_start_recording(
    window: WebviewWindow,
    request: String,
    target: CaptureTarget,
    options: AiRecordingOptions,
) -> Result<(), SnaphubError> {
    let client = ensure_request(&window, &request)?;
    let app = window.app_handle().clone();
    let probe = app.clone();
    let subject = off_main_thread(move || {
        if probe.state::<RecordingService>().stats()?.is_some() {
            return Err(SnaphubError::Record(
                "Something is already being recorded".into(),
            ));
        }
        find_subject(target)
    })
    .await?;
    approve(
        &app,
        &request,
        format!("Let {client} record your screen?"),
        recording_detail(&subject, &options),
    )
    .await?;
    crate::start_recording(
        app.clone(),
        RecordingRequestDto {
            display_id: subject.display_id,
            window_id: subject.window.map(|(id, _)| id),
            region: subject.region,
            fps: options.fps,
            capture_cursor: options.capture_cursor,
            system_audio: options.system_audio,
            microphone: options.microphone,
            microphone_device_id: options.microphone_device_id,
            system_audio_device_id: options.system_audio_device_id,
            // What the user types is never handed to an AI app.
            capture_keystrokes: false,
        },
    )
    .await?;
    AI_RECORDING.store(true, Ordering::SeqCst);
    // The user must always see that something records and be able to stop it.
    let recorder = app.clone();
    if let Err(error) = off_main_thread(move || crate::show_recorder(&recorder)).await {
        let _ = crate::cancel_recording(app).await;
        return Err(error);
    }
    let _ =
        crate::show_recording_border(app.clone(), app.state::<RecordingService>(), subject.bounds)
            .await;
    Ok(())
}

fn ensure_ai_recording() -> Result<(), SnaphubError> {
    if AI_RECORDING.load(Ordering::SeqCst) {
        Ok(())
    } else {
        Err(SnaphubError::Record(
            "No recording started by an AI app is running. The user may have stopped it; list_media shows finished recordings.".into(),
        ))
    }
}

#[tauri::command]
pub async fn ai_stop_recording(
    window: WebviewWindow,
    request: String,
) -> Result<RecordingArtifactsDto, SnaphubError> {
    ensure_request(&window, &request)?;
    ensure_ai_recording()?;
    crate::stop_recording(window.app_handle().clone()).await
}

#[tauri::command]
pub async fn ai_pause_recording(
    window: WebviewWindow,
    request: String,
    paused: bool,
) -> Result<bool, SnaphubError> {
    ensure_request(&window, &request)?;
    ensure_ai_recording()?;
    let app = window.app_handle().clone();
    crate::set_recording_paused(app.clone(), app.state::<RecordingService>(), paused)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(number: usize, x: f64, is_primary: bool) -> ScreenDto {
        ScreenDto {
            number,
            id: format!("id-{number}"),
            name: "Screen".into(),
            bounds: Rect {
                x,
                y: 0.0,
                width: 1920.0,
                height: 1080.0,
            },
            scale: 1.5,
            is_primary,
        }
    }

    fn area(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn the_main_screen_is_used_unless_another_is_named() {
        let screens = [screen(1, -1920.0, false), screen(2, 0.0, true)];
        assert_eq!(
            screen_subject(&screens, None, None).unwrap().display_id,
            "id-2"
        );
        let left = screen_subject(&screens, Some(1), Some(area(10.0, 20.0, 300.0, 200.0))).unwrap();
        assert_eq!(left.bounds, area(-1910.0, 20.0, 300.0, 200.0));
        assert_eq!(left.region, Some(area(10.0, 20.0, 300.0, 200.0)));
        assert_eq!(left.description, "a 300 × 200 pixel area of screen 1");
        assert!(screen_subject(&screens, Some(3), None).is_err());
        assert!(screen_subject(&[], None, None).is_err());
    }

    #[test]
    fn areas_outside_the_screen_are_refused() {
        let screens = [screen(1, 0.0, true)];
        for bad in [
            area(-1.0, 0.0, 100.0, 100.0),
            area(1900.0, 0.0, 100.0, 100.0),
            area(0.0, 0.0, 4.0, 100.0),
            area(0.0, 0.0, f64::NAN, 100.0),
            area(0.0, 0.0, f64::INFINITY, 100.0),
        ] {
            assert!(
                screen_subject(&screens, None, Some(bad)).is_err(),
                "{bad:?}"
            );
        }
    }

    #[test]
    fn the_question_says_when_sound_is_recorded() {
        let subject = screen_subject(&[screen(1, 0.0, true)], None, None).unwrap();
        let options = AiRecordingOptions {
            fps: 30,
            capture_cursor: true,
            system_audio: false,
            microphone: true,
            microphone_device_id: None,
            system_audio_device_id: None,
        };
        let detail = recording_detail(&subject, &options);
        assert!(detail.contains("everything on your screen, with your microphone"));
    }
}
