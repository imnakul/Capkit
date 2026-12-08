use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayDto {
    pub id: String,
    pub name: String,
    pub bounds: Rect,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureSessionDto {
    pub id: String,
    pub phase: &'static str,
    pub display: DisplayDto,
    pub snapshot_path: String,
    pub color_space: &'static str,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnScreenSessionDto {
    pub display: DisplayDto,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedTargetDto {
    pub id: String,
    pub title: String,
    pub kind: &'static str,
    pub bounds: Rect,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotationScene {
    pub version: u8,
    pub elements: Vec<Annotation>,
}

/// Pre-computed outline of a styled (dashed, dotted, sketchy) or rounded shape. The frontend owns the
/// geometry so the canvas, Screen Draw and this exporter draw identical points.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StrokeGeometry {
    /// Polylines to stroke at the annotation's stroke width.
    #[serde(default)]
    pub strokes: Vec<Vec<Point>>,
    /// Dot centres; each is stamped as a disc as wide as the stroke.
    #[serde(default)]
    pub dots: Vec<Point>,
    /// Closed polygon to fill with the annotation's fill colour.
    #[serde(default)]
    pub fill: Option<Vec<Point>>,
    /// Hand-drawn pattern fill (hatching, zigzag) polylines, drawn under the outline at half weight.
    #[serde(default)]
    pub fill_strokes: Vec<Vec<Point>>,
    /// Dot-pattern fill centres, drawn under the outline.
    #[serde(default)]
    pub fill_dots: Vec<Point>,
}

/// Upper bound on geometry points in one scene, so a hostile or buggy request cannot exhaust memory.
pub const MAX_SCENE_GEOMETRY_POINTS: usize = 200_000;

impl StrokeGeometry {
    pub fn point_count(&self) -> usize {
        self.strokes.iter().map(Vec::len).sum::<usize>()
            + self.dots.len()
            + self.fill_strokes.iter().map(Vec::len).sum::<usize>()
            + self.fill_dots.len()
            + self.fill.as_ref().map_or(0, Vec::len)
    }

    /// Rejects non-finite coordinates and degenerate strokes.
    pub fn validate(&self) -> Result<(), String> {
        let finite = |point: &Point| point.x.is_finite() && point.y.is_finite();
        if self
            .strokes
            .iter()
            .chain(self.fill_strokes.iter())
            .any(|stroke| stroke.len() < 2)
        {
            return Err("A stroke needs at least two points".into());
        }
        let all_finite = self.strokes.iter().flatten().all(finite)
            && self.dots.iter().all(finite)
            && self.fill_strokes.iter().flatten().all(finite)
            && self.fill_dots.iter().all(finite)
            && self.fill.iter().flatten().all(finite);
        if !all_finite {
            return Err("Stroke geometry contains a non-finite coordinate".into());
        }
        Ok(())
    }
}

impl Annotation {
    pub fn stroke_geometry(&self) -> Option<&StrokeGeometry> {
        match self {
            Self::Line {
                stroke_geometry, ..
            }
            | Self::Arrow {
                stroke_geometry, ..
            }
            | Self::CurvedArrow {
                stroke_geometry, ..
            }
            | Self::Rectangle {
                stroke_geometry, ..
            }
            | Self::Ellipse {
                stroke_geometry, ..
            } => stroke_geometry.as_ref(),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
// Scene fields remain explicit for versioned IPC fidelity even when a renderer does not yet use
// every property (notably text shaping and annotation IDs).
#[allow(dead_code)]
pub enum Annotation {
    Line {
        id: String,
        opacity: f32,
        points: Vec<Point>,
        color: String,
        #[serde(rename = "strokeWidth")]
        stroke_width: f32,
        #[serde(default, rename = "strokeGeometry")]
        stroke_geometry: Option<StrokeGeometry>,
    },
    Arrow {
        id: String,
        opacity: f32,
        points: Vec<Point>,
        color: String,
        #[serde(rename = "strokeWidth")]
        stroke_width: f32,
        #[serde(default, rename = "strokeGeometry")]
        stroke_geometry: Option<StrokeGeometry>,
    },
    CurvedArrow {
        id: String,
        opacity: f32,
        points: Vec<Point>,
        color: String,
        #[serde(rename = "strokeWidth")]
        stroke_width: f32,
        #[serde(default, rename = "strokeGeometry")]
        stroke_geometry: Option<StrokeGeometry>,
    },
    Highlighter {
        id: String,
        opacity: f32,
        points: Vec<Point>,
        color: String,
        #[serde(rename = "strokeWidth")]
        stroke_width: f32,
    },
    Pencil {
        id: String,
        opacity: f32,
        points: Vec<Point>,
        color: String,
        #[serde(rename = "strokeWidth")]
        stroke_width: f32,
    },
    Rectangle {
        id: String,
        opacity: f32,
        bounds: Rect,
        color: String,
        fill: String,
        #[serde(rename = "strokeWidth")]
        stroke_width: f32,
        #[serde(default, rename = "strokeGeometry")]
        stroke_geometry: Option<StrokeGeometry>,
    },
    Ellipse {
        id: String,
        opacity: f32,
        bounds: Rect,
        color: String,
        fill: String,
        #[serde(rename = "strokeWidth")]
        stroke_width: f32,
        #[serde(default, rename = "strokeGeometry")]
        stroke_geometry: Option<StrokeGeometry>,
    },
    Spotlight {
        id: String,
        opacity: f32,
        bounds: Rect,
        color: String,
        intensity: f32,
    },
    Blur {
        id: String,
        opacity: f32,
        bounds: Rect,
        intensity: f32,
    },
    Pixelate {
        id: String,
        opacity: f32,
        bounds: Rect,
        intensity: f32,
    },
    Blackout {
        id: String,
        opacity: f32,
        bounds: Rect,
        intensity: f32,
    },
    Text {
        id: String,
        opacity: f32,
        position: Point,
        text: String,
        color: String,
        #[serde(rename = "fontFamily")]
        font_family: String,
        #[serde(rename = "fontSize")]
        font_size: f32,
    },
    Counter {
        id: String,
        opacity: f32,
        position: Point,
        value: u32,
        color: String,
        radius: f32,
    },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompletionRequest {
    pub action: CompletionAction,
    pub session_id: String,
    pub selection: Rect,
    pub scene: AnnotationScene,
    /// Required (a uuid) for `note-image`, where it names the screenshot file.
    #[serde(default)]
    pub note_id: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CompletionAction {
    Copy,
    CopyAndSave,
    Save,
    SaveAs,
    Pin,
    /// Renders the capture into the Notes library and leaves the session open.
    NoteImage,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum CompletionStatus {
    Completed,
    SavePending,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompletionResult {
    pub action: CompletionAction,
    pub output_path: Option<String>,
    pub status: CompletionStatus,
    pub diagnostic: Option<String>,
    pub cleanup_warning: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ColorFormat {
    Hex,
    Rgb,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickColorRequest {
    pub session_id: String,
    /// Display-local logical coordinates, the same space as the selection.
    pub point: Point,
    pub format: ColorFormat,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PickedColorDto {
    pub hex: String,
    pub copied: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextRecognitionRequest {
    pub session_id: String,
    pub selection: Rect,
}

/// A recognised word. `bounds` are selection-local logical coordinates, the
/// same space as annotations, so the UI can place a redaction straight on it.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecognizedWordDto {
    pub text: String,
    pub bounds: Rect,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecognizedLineDto {
    pub text: String,
    pub words: Vec<RecognizedWordDto>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecognizedTextDto {
    /// Lines joined with `\n`, in reading order.
    pub text: String,
    pub lines: Vec<RecognizedLineDto>,
    /// BCP-47 tag of the recogniser the OS picked from the user's languages.
    pub language: String,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum TextCopyStatus {
    Copied,
    Empty,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextCopyResult {
    pub status: TextCopyStatus,
    pub text: String,
    pub cleanup_warning: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollingCaptureRequest {
    pub session_id: String,
    pub selection: Rect,
    pub max_frames: u8,
    pub wheel_steps: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollingCaptureResult {
    pub output_path: String,
    pub frame_count: usize,
    pub sticky_header_height: u32,
    pub stopped_reason: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedCaptureDto {
    pub path: String,
    pub file_name: String,
    pub thumbnail_path: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: u64,
    pub modified_at: String,
}

/// An image the user imported into the Showcase studio from anywhere on disk.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaFileDto {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub modified_at: String,
}

/// A folder the user attached as a Showcase background library.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaFolderDto {
    pub path: String,
    pub name: String,
    pub images: Vec<MediaFileDto>,
}

/* -------------------------------------------------------------------------- */
/* Recording                                                                   */
/* -------------------------------------------------------------------------- */

/// A display or window the user can record.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingSourceDto {
    pub id: String,
    pub kind: &'static str,
    pub title: String,
    /// Physical pixels. Window sources report their bounds on the owning display.
    pub bounds: Rect,
    pub display_id: String,
    pub scale_factor: f64,
    pub is_primary: bool,
    /// Monitor refresh rate in Hz, rounded. Windows report their owning
    /// display's rate.
    pub refresh_rate: u32,
    /// A one-off downscaled preview, so the picker never asks the user to
    /// choose a source blind. Absent when the capture failed for that source
    /// (e.g. a protected window); the source is still selectable.
    pub thumbnail_path: Option<String>,
}

/// What the user asked to record.
///
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingRequestDto {
    pub display_id: String,
    #[serde(default)]
    pub window_id: Option<u32>,
    /// Physical-pixel crop within the display, or `None` for the whole display.
    pub region: Option<Rect>,
    pub fps: u32,
    pub capture_cursor: bool,
    #[serde(default)]
    pub system_audio: bool,
    #[serde(default)]
    pub microphone: bool,
    #[serde(default)]
    pub microphone_device_id: Option<String>,
    #[serde(default)]
    pub system_audio_device_id: Option<String>,
    /// Opt-in. Stores shortcut and named-key presses with the recording; plain
    /// typed characters are stored only as "typing happened", never by identity.
    #[serde(default)]
    pub capture_keystrokes: bool,
}

/// Live counters for the recorder dock, emitted at most once per second.
#[derive(Debug, Clone, Copy, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatsDto {
    pub paused: bool,
    pub ended: bool,
    pub elapsed_seconds: f64,
    pub encoded_frames: u64,
    pub dropped_frames: u64,
    pub bytes_written: u64,
}

/// Everything a finished recording produced, as paths for the asset protocol.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingArtifactsDto {
    pub embedded_audio: bool,
    pub id: String,
    pub directory: String,
    pub video_path: String,
    pub cursor_path: Option<String>,
    pub system_audio_path: Option<String>,
    pub microphone_path: Option<String>,
    pub camera_path: Option<String>,
    pub camera_offset_seconds: f64,
    /// The hardware pointer is drawn into the video frames, so the editor
    /// should not draw a second one from the cursor track.
    #[serde(default)]
    pub cursor_in_video: bool,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub duration_seconds: f64,
    pub stats: RecordingStatsDto,
}

/// An audio endpoint the user can record from.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceDto {
    pub id: String,
    pub name: String,
    pub kind: &'static str,
    pub is_default: bool,
}

/// One contiguous run of a single cursor shape.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorShapeSpanDto {
    pub time: f64,
    pub shape: &'static str,
}

/// A pointer button transition.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorEventDto {
    pub time: f64,
    pub kind: &'static str,
    pub button: &'static str,
    pub x: f32,
    pub y: f32,
}

/// A key press. `kind` is `"key"` for a named key or a shortcut, with `key`
/// naming it (`"C"`, `"Enter"`, `"Left"`), or `"text"` for a plain typed
/// character, whose identity is deliberately not recorded so passwords typed
/// while recording never reach the file. Modifiers are those held at the press.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct KeyEventDto {
    pub time: f64,
    pub kind: &'static str,
    pub key: &'static str,
    pub ctrl: bool,
    pub shift: bool,
    pub alt: bool,
    pub meta: bool,
}

/// Cursor positions and clicks sampled alongside the video.
///
/// Positions are parallel arrays rather than an array of objects: a ten-minute
/// recording is roughly 150k samples, which is ~2 MB and ~30 ms to parse this
/// way versus ~5 MB and ~150 ms as objects, and it drops straight into typed
/// arrays on the frontend.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorTrackDto {
    pub version: u8,
    /// Seconds since the first encoded video frame.
    pub times: Vec<f64>,
    /// Display-local physical pixels.
    pub xs: Vec<f32>,
    pub ys: Vec<f32>,
    pub events: Vec<CursorEventDto>,
    pub shapes: Vec<CursorShapeSpanDto>,
    /// False when keystrokes were not recorded, so an empty `keys` list can
    /// be told apart from "recorded, but nothing was pressed".
    pub keys_recorded: bool,
    pub keys: Vec<KeyEventDto>,
    /// The recorded area in physical desktop px: the whole display, or the
    /// crop origin with the video's size for Window and Region recordings.
    pub display_bounds: Rect,
    pub scale_factor: f64,
}

#[cfg(test)]
mod request_tests {
    use super::RecordingRequestDto;

    #[test]
    fn camera_path_serializes_in_camel_case() {
        let value = serde_json::to_value(super::RecordingArtifactsDto {
            embedded_audio: false,
            id: "rec-1".into(),
            directory: "dir".into(),
            video_path: "video.mp4".into(),
            cursor_path: None,
            system_audio_path: None,
            microphone_path: None,
            camera_path: Some("camera.mp4".into()),
            camera_offset_seconds: 0.0,
            cursor_in_video: true,
            width: 1920,
            height: 1080,
            fps: 30,
            duration_seconds: 1.0,
            stats: super::RecordingStatsDto::default(),
        })
        .expect("artifacts serialize");
        assert_eq!(value["cameraPath"], "camera.mp4");
        assert_eq!(value["cursorInVideo"], true);
    }

    #[test]
    fn system_audio_device_id_defaults_to_none() {
        let request = serde_json::from_value::<RecordingRequestDto>(serde_json::json!({
            "displayId": "1",
            "region": null,
            "fps": 30,
            "captureCursor": false,
            "systemAudio": true,
            "microphone": false,
            "microphoneDeviceId": null
        }))
        .expect("a request without systemAudioDeviceId deserializes");
        assert_eq!(request.system_audio_device_id, None);
    }
}

/// Whether CapKit opens when the user signs in, and who decides.
///
/// The policy and user variants come from the MSIX startup task: once a user
/// turns CapKit off in Windows Settings or Task Manager, or a policy pins the
/// state, the app cannot change it and the UI must say so.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum StartupStatus {
    Enabled,
    Disabled,
    DisabledByUser,
    DisabledByPolicy,
    EnabledByPolicy,
}

impl StartupStatus {
    /// Maps a `Windows.ApplicationModel.StartupTaskState` value. Unknown
    /// future values read as disabled rather than failing the settings page.
    pub fn from_task_state(state: i32) -> Self {
        match state {
            1 => Self::DisabledByUser,
            2 => Self::Enabled,
            3 => Self::DisabledByPolicy,
            4 => Self::EnabledByPolicy,
            _ => Self::Disabled,
        }
    }
}

/// `package` is the MSIX startup task (Store build); `app` is the per-user
/// sign-in entry CapKit writes itself in the unpackaged installer and dev builds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum StartupManager {
    Package,
    App,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupStateDto {
    pub status: StartupStatus,
    pub managed_by: StartupManager,
}

#[cfg(test)]
mod startup_tests {
    use super::{StartupManager, StartupStateDto, StartupStatus};

    #[test]
    fn maps_every_documented_task_state() {
        assert_eq!(StartupStatus::from_task_state(0), StartupStatus::Disabled);
        assert_eq!(
            StartupStatus::from_task_state(1),
            StartupStatus::DisabledByUser
        );
        assert_eq!(StartupStatus::from_task_state(2), StartupStatus::Enabled);
        assert_eq!(
            StartupStatus::from_task_state(3),
            StartupStatus::DisabledByPolicy
        );
        assert_eq!(
            StartupStatus::from_task_state(4),
            StartupStatus::EnabledByPolicy
        );
    }

    #[test]
    fn unknown_task_state_reads_as_disabled() {
        assert_eq!(StartupStatus::from_task_state(99), StartupStatus::Disabled);
        assert_eq!(StartupStatus::from_task_state(-1), StartupStatus::Disabled);
    }

    #[test]
    fn startup_state_serializes_for_the_settings_schema() {
        let value = serde_json::to_value(StartupStateDto {
            status: StartupStatus::DisabledByUser,
            managed_by: StartupManager::Package,
        })
        .expect("startup state serializes");
        assert_eq!(
            value,
            serde_json::json!({ "status": "disabled-by-user", "managedBy": "package" })
        );
    }
}
