use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
};

use crate::domain::{
    AudioDeviceDto, RecordingArtifactsDto, RecordingRequestDto, RecordingSourceDto,
    RecordingStatsDto,
};
use crate::error::{SnaphubError, save_problem};
use crate::platform::{
    AudioDeviceBackend, PauseListener, RecordingSession, ScreenRecordingBackend,
    WindowCaptureExclusionBackend,
};
use crate::services::capture::{
    default_recording_directory, load_recording_directory, persist_recording_directory,
};
use crate::services::paths::display_path;

/// Owns the one recording that can be in flight at a time.
///
/// Registered separately from `CaptureService` so the screenshot path and its
/// tests stay unaware of recording.
/// A camera sidecar being appended from the camera webview.
struct CameraTrack {
    path: PathBuf,
    file: Option<File>,
    offset_seconds: f64,
}

pub struct RecordingService {
    recorder: Arc<dyn ScreenRecordingBackend>,
    audio: Arc<dyn AudioDeviceBackend>,
    exclusion: Arc<dyn WindowCaptureExclusionBackend>,
    active: Mutex<Option<Box<dyn RecordingSession>>>,
    camera: Mutex<Option<CameraTrack>>,
    pending_save: Mutex<Option<RecordingArtifactsDto>>,
    notified_pause: AtomicBool,
    camera_dir: Mutex<Option<PathBuf>>,
    root: Mutex<PathBuf>,
    /// Every recordings folder used this run. Changing the folder in Settings
    /// must not orphan recordings already open in Studio, so their audio
    /// stays exportable from the folder it was recorded in.
    approved_roots: Mutex<Vec<PathBuf>>,
}

impl RecordingService {
    pub fn new(
        recorder: Arc<dyn ScreenRecordingBackend>,
        audio: Arc<dyn AudioDeviceBackend>,
        exclusion: Arc<dyn WindowCaptureExclusionBackend>,
    ) -> Self {
        let root = load_recording_directory();
        let _ = std::fs::create_dir_all(&root);
        Self {
            recorder,
            audio,
            exclusion,
            active: Mutex::new(None),
            camera: Mutex::new(None),
            pending_save: Mutex::new(None),
            notified_pause: AtomicBool::new(false),
            camera_dir: Mutex::new(None),
            approved_roots: Mutex::new(vec![root.clone()]),
            root: Mutex::new(root),
        }
    }

    pub fn is_supported(&self) -> bool {
        self.recorder.is_supported()
    }

    pub fn sources(&self) -> Result<Vec<RecordingSourceDto>, SnaphubError> {
        self.recorder.sources()
    }

    pub fn audio_devices(&self) -> Result<Vec<AudioDeviceDto>, SnaphubError> {
        self.audio.capture_devices()
    }

    pub fn set_capture_exclusion(&self, hwnd: isize, excluded: bool) -> Result<(), SnaphubError> {
        self.exclusion.set_excluded(hwnd, excluded)
    }

    /// Starts a recording. The returned names (`"system"` or `"microphone"`)
    /// are requested audio kinds that could not be opened; the video still
    /// records, and the caller reports them.
    pub fn start(
        &self,
        request: &RecordingRequestDto,
        on_pause: PauseListener,
    ) -> Result<Vec<&'static str>, SnaphubError> {
        let mut active = self.lock()?;
        if active.is_some()
            || self
                .pending_save
                .lock()
                .map_err(SnaphubError::record)?
                .is_some()
        {
            return Err(SnaphubError::Record(
                "A recording is already in progress".into(),
            ));
        }
        let root =
            self.root.lock().map(|root| root.clone()).map_err(|_| {
                SnaphubError::Record("The recording location is unavailable".into())
            })?;
        let directory = root.join(format!(
            "{}-{}",
            session_stamp(),
            uuid::Uuid::new_v4().simple()
        ));
        let (session, audio_failures) = self.recorder.start(request, &directory, on_pause)?;
        *active = Some(session);
        self.notified_pause.store(false, Ordering::Release);
        if let Ok(mut camera_dir) = self.camera_dir.lock() {
            *camera_dir = Some(directory);
        }
        Ok(audio_failures)
    }

    pub fn pause_notification_changed(&self, paused: bool) -> bool {
        self.notified_pause.swap(paused, Ordering::AcqRel) != paused
    }

    /// Live counters, or `None` when nothing is recording.
    pub fn stats(&self) -> Result<Option<RecordingStatsDto>, SnaphubError> {
        Ok(self.lock()?.as_ref().map(|session| session.stats()))
    }

    pub fn stop(&self) -> Result<RecordingArtifactsDto, SnaphubError> {
        let mut active = self.lock()?;
        let mut pending = self.pending_save.lock().map_err(SnaphubError::record)?;
        if pending.is_none() {
            let session = active
                .take()
                .ok_or_else(|| SnaphubError::Record("No recording is in progress".into()))?;
            let result = session.stop();
            let camera = self.finish_camera_track();
            if let Ok(mut camera_dir) = self.camera_dir.lock() {
                *camera_dir = None;
            }
            let mut artifacts = result?;
            if let Some((path, offset)) = camera {
                artifacts.camera_path = Some(path);
                artifacts.camera_offset_seconds = offset;
            }
            *pending = Some(artifacts);
        }

        #[cfg(target_os = "windows")]
        if let Some(artifacts) = pending.as_mut() {
            use crate::platform::windows_recorder::mux::{
                AudioClip, AudioInput, AudioPlan, mux_audio_in_place,
            };
            let tracks: Vec<_> = [&artifacts.system_audio_path, &artifacts.microphone_path]
                .into_iter()
                .flatten()
                .map(|path| AudioInput {
                    path: PathBuf::from(path),
                    gain: 1.0,
                })
                .collect();
            if !tracks.is_empty() && !artifacts.embedded_audio {
                let duration = artifacts.duration_seconds;
                let plan = AudioPlan {
                    duration,
                    fade_in: 0.0,
                    fade_out: 0.0,
                    clips: vec![AudioClip {
                        at: 0.0,
                        start: 0.0,
                        length: duration,
                        fade_in: 0.0,
                        fade_out: 0.0,
                        tracks,
                    }],
                };
                mux_audio_in_place(Path::new(&artifacts.video_path), plan, None)
                    .map_err(|error| SnaphubError::Record(format!("Audio could not be added. Your footage is saved. Retry save to finish the MP4. {error}")))?;
                artifacts.embedded_audio = true;
            }
        }
        if let Some(artifacts) = pending.as_mut() {
            let destination = Path::new(&artifacts.directory).join("video.mp4");
            std::fs::rename(&artifacts.video_path, &destination).map_err(SnaphubError::record)?;
            artifacts.video_path = destination.to_string_lossy().into_owned();
            if let Ok(metadata) = std::fs::metadata(destination) {
                artifacts.stats.bytes_written = metadata.len();
            }
        }
        pending
            .take()
            .ok_or_else(|| SnaphubError::Record("No recording is in progress".into()))
    }

    #[cfg(target_os = "windows")]
    pub fn import_studio_video(
        &self,
        source: &Path,
    ) -> Result<RecordingArtifactsDto, SnaphubError> {
        let source = source.canonicalize().map_err(SnaphubError::record)?;
        let extension = source.extension().and_then(|value| value.to_str());
        if !source.is_file() || !extension.is_some_and(|value| value.eq_ignore_ascii_case("mp4")) {
            return Err(SnaphubError::Record("Choose an MP4 file".into()));
        }
        let (width, height, fps, duration_seconds, embedded_audio) =
            crate::platform::windows_recorder::mux::inspect_import(&display_path(&source))?;
        let id = uuid::Uuid::new_v4().to_string();
        let root = self.recording_directory()?;
        let directory = root.join(format!("import-{id}"));
        std::fs::create_dir(&directory)
            .map_err(|error| SnaphubError::Record(save_problem(&root, &error)))?;
        let video_path = directory.join("video.mp4");
        let bytes_written = match std::fs::copy(source, &video_path) {
            Ok(bytes) => bytes,
            Err(error) => {
                let _ = std::fs::remove_dir_all(&directory);
                return Err(SnaphubError::record(error));
            }
        };
        Ok(RecordingArtifactsDto {
            id,
            embedded_audio,
            width,
            height,
            fps,
            duration_seconds,
            directory: directory.to_string_lossy().into_owned(),
            video_path: video_path.to_string_lossy().into_owned(),
            cursor_path: None,
            system_audio_path: None,
            microphone_path: None,
            camera_path: None,
            camera_offset_seconds: 0.0,
            cursor_in_video: true,
            stats: RecordingStatsDto {
                elapsed_seconds: duration_seconds,
                bytes_written,
                ..Default::default()
            },
        })
    }

    #[cfg(target_os = "windows")]
    pub fn validate_studio_audio(
        &self,
        plan: &mut crate::platform::windows_recorder::mux::AudioPlan,
    ) -> Result<(), SnaphubError> {
        let roots = self
            .approved_roots
            .lock()
            .map_err(|_| SnaphubError::Audio("The recording location is unavailable".into()))?
            .clone();
        if !plan.duration.is_finite()
            || plan.duration <= 0.0
            || [plan.fade_in, plan.fade_out]
                .into_iter()
                .any(|value| !(0.0..=1.0).contains(&value))
        {
            return Err(SnaphubError::Audio("Invalid Studio audio timeline".into()));
        }
        for clip in &mut plan.clips {
            if clip.length <= 0.0
                || clip.at + clip.length > plan.duration + 0.001
                || [
                    clip.at,
                    clip.start,
                    clip.length,
                    clip.fade_in,
                    clip.fade_out,
                ]
                .into_iter()
                .any(|value| !value.is_finite() || value < 0.0)
                || clip.tracks.len() > 2
            {
                return Err(SnaphubError::Audio("Invalid Studio audio clip".into()));
            }
            for input in &mut clip.tracks {
                if !(0.0..=1.5).contains(&input.gain) {
                    return Err(SnaphubError::Audio("Invalid Studio audio source".into()));
                }
                input.path = display_path(&validated_audio(&roots, &input.path)?);
            }
        }
        Ok(())
    }

    /// Starts the camera sidecar for the recording in flight. Only `"mp4"`
    /// and `"webm"` are accepted; a second begin for the same session is an
    /// error.
    pub fn begin_camera_track(&self, extension: &str) -> Result<(), SnaphubError> {
        if extension != "mp4" && extension != "webm" {
            return Err(SnaphubError::Record(format!(
                "Unsupported camera container: {extension}"
            )));
        }
        let active = self.lock()?;
        let session = active
            .as_ref()
            .ok_or_else(|| SnaphubError::Record("No recording is in progress".into()))?;
        let mut camera = self
            .camera
            .lock()
            .map_err(|_| SnaphubError::Record("The camera registry was poisoned".into()))?;
        if camera.is_some() {
            return Err(SnaphubError::Record(
                "A camera track is already started".into(),
            ));
        }
        let directory = self
            .camera_dir
            .lock()
            .map_err(|_| SnaphubError::Record("The camera registry was poisoned".into()))?
            .clone()
            .ok_or_else(|| SnaphubError::Record("No recording is in progress".into()))?;
        let path = directory.join(format!("camera.{extension}"));
        let file = File::create(&path).map_err(|error| SnaphubError::Record(error.to_string()))?;
        *camera = Some(CameraTrack {
            path,
            file: Some(file),
            offset_seconds: session.stats().elapsed_seconds,
        });
        Ok(())
    }

    /// Appends one recorder chunk. Without an active track it errors, and the
    /// frontend ignores it.
    pub fn append_camera_chunk(&self, bytes: &[u8]) -> Result<(), SnaphubError> {
        if bytes.len() > 1024 * 1024 {
            return Err(SnaphubError::Record(
                "Camera chunk exceeds the write limit".into(),
            ));
        }
        let mut camera = self
            .camera
            .lock()
            .map_err(|_| SnaphubError::Record("The camera registry was poisoned".into()))?;
        let Some(track) = camera.as_mut() else {
            return Err(SnaphubError::Record("No camera track is active".into()));
        };
        let Some(file) = track.file.as_mut() else {
            return Err(SnaphubError::Record("No camera track is active".into()));
        };
        if let Err(error) = file.write_all(bytes) {
            track.file.take();
            return Err(SnaphubError::Record(format!(
                "Camera chunk failed: {error}"
            )));
        }
        Ok(())
    }

    /// Drops the file handle and returns the path when it exists and is not
    /// empty.
    fn finish_camera_track(&self) -> Option<(String, f64)> {
        let track = self.camera.lock().ok()?.take()?;
        drop(track.file);
        std::fs::metadata(&track.path)
            .ok()
            .filter(|meta| meta.len() > 0)?;
        Some((
            track.path.to_string_lossy().into_owned(),
            track.offset_seconds,
        ))
    }

    /// Pauses or resumes the recording in flight.
    pub fn set_paused(&self, paused: bool) -> Result<bool, SnaphubError> {
        let active = self.lock()?;
        let session = active
            .as_ref()
            .ok_or_else(|| SnaphubError::Record("No recording is in progress".into()))?;
        session.set_paused(paused);
        Ok(session.is_paused())
    }

    /// The folder new recordings are saved in. It starts as the Videos
    /// default and follows whatever the user picks in Settings.
    pub fn recording_directory(&self) -> Result<PathBuf, SnaphubError> {
        self.root
            .lock()
            .map(|root| root.clone())
            .map_err(|_| SnaphubError::Record("The recording location is unavailable".into()))
    }

    pub fn set_recording_directory(&self, directory: PathBuf) -> Result<PathBuf, SnaphubError> {
        if !directory.is_absolute() {
            return Err(SnaphubError::Record(
                "Choose an absolute folder for recordings".into(),
            ));
        }
        std::fs::create_dir_all(&directory)
            .map_err(|error| SnaphubError::Record(error.to_string()))?;
        let directory = display_path(
            &directory
                .canonicalize()
                .map_err(|error| SnaphubError::Record(error.to_string()))?,
        );
        persist_recording_directory(&directory)?;
        if let Ok(mut roots) = self.approved_roots.lock()
            && !roots.contains(&directory)
        {
            roots.push(directory.clone());
        }
        *self
            .root
            .lock()
            .map_err(|_| SnaphubError::Record("The recording location is unavailable".into()))? =
            directory.clone();
        Ok(directory)
    }

    /// A recorded video the user asked to open, only if it sits inside the
    /// recordings folder and is an MP4.
    pub fn validated_recording_video(&self, path: &Path) -> Result<PathBuf, SnaphubError> {
        validated_video(&self.recording_directory()?, path)
    }

    pub fn reset_recording_directory(&self) -> Result<PathBuf, SnaphubError> {
        self.set_recording_directory(default_recording_directory())
    }

    pub fn cancel(&self) -> Result<(), SnaphubError> {
        let mut active = self.lock()?;
        if let Some(session) = active.take() {
            session.cancel();
        }
        self.pending_save
            .lock()
            .map_err(SnaphubError::record)?
            .take();
        if let Ok(mut camera) = self.camera.lock() {
            camera.take();
        }
        if let Ok(mut camera_dir) = self.camera_dir.lock() {
            *camera_dir = None;
        }
        Ok(())
    }

    fn lock(
        &self,
    ) -> Result<std::sync::MutexGuard<'_, Option<Box<dyn RecordingSession>>>, SnaphubError> {
        self.active
            .lock()
            .map_err(|_| SnaphubError::Record("The recording registry was poisoned".into()))
    }
}

fn session_stamp() -> String {
    chrono::Local::now().format("%Y-%m-%d-%H%M%S").to_string()
}

/// Canonical path of `path` when it is an existing MP4 or M4A audio source
/// inside any of `roots`, the recordings folders approved this run.
fn validated_audio(roots: &[PathBuf], path: &Path) -> Result<PathBuf, SnaphubError> {
    let invalid = || SnaphubError::Audio("Invalid Studio audio source".into());
    let candidate = path.canonicalize().map_err(SnaphubError::audio)?;
    let inside = roots
        .iter()
        .filter_map(|root| root.canonicalize().ok())
        .any(|root| candidate.starts_with(root));
    let audio = matches!(
        candidate.extension().and_then(|value| value.to_str()),
        Some("mp4" | "m4a")
    );
    if inside && audio && candidate.is_file() {
        Ok(candidate)
    } else {
        Err(invalid())
    }
}

/// Canonical path of `path` when it is an existing MP4 inside `root`.
fn validated_video(root: &Path, path: &Path) -> Result<PathBuf, SnaphubError> {
    let missing = |_| SnaphubError::Record("This recording file no longer exists".into());
    let root = root.canonicalize().map_err(missing)?;
    let candidate = path.canonicalize().map_err(missing)?;
    if !candidate.starts_with(&root) || !candidate.is_file() {
        return Err(SnaphubError::Record(
            "This recording is outside the recordings folder".into(),
        ));
    }
    let is_mp4 = candidate
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("mp4"));
    if !is_mp4 {
        return Err(SnaphubError::Record("This file is not a recording".into()));
    }
    Ok(candidate)
}

#[cfg(test)]
mod audio_path_tests {
    use super::validated_audio;
    use std::fs;

    #[test]
    fn accepts_audio_from_any_approved_folder_after_the_folder_changes() {
        let dir = std::env::temp_dir().join(format!("capkit-audio-{}", uuid::Uuid::new_v4()));
        let earlier = dir.join("earlier");
        let current = dir.join("current");
        fs::create_dir_all(earlier.join("session")).expect("earlier");
        fs::create_dir_all(&current).expect("current");
        let audio = earlier.join("session").join("microphone.m4a");
        fs::write(&audio, b"x").expect("audio");

        assert!(validated_audio(std::slice::from_ref(&current), &audio).is_err());
        assert!(validated_audio(&[earlier.clone(), current.clone()], &audio).is_ok());

        let outside = dir.join("loose.m4a");
        fs::write(&outside, b"x").expect("outside");
        let script = earlier.join("session").join("run.bat");
        fs::write(&script, b"x").expect("script");
        assert!(validated_audio(&[earlier.clone(), current.clone()], &outside).is_err());
        assert!(validated_audio(&[earlier, current], &script).is_err());
        let _ = fs::remove_dir_all(dir);
    }
}

#[cfg(test)]
mod video_path_tests {
    use super::validated_video;
    use std::fs;
    use std::path::PathBuf;

    fn scratch() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("capkit-open-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(dir.join("recordings").join("one")).expect("scratch dir");
        dir
    }

    #[test]
    fn accepts_an_mp4_inside_the_recordings_folder() {
        let dir = scratch();
        let video = dir.join("recordings").join("one").join("video.MP4");
        fs::write(&video, b"x").expect("video");
        let opened = validated_video(&dir.join("recordings"), &video).expect("valid");
        assert!(opened.ends_with("video.MP4"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_files_outside_the_folder_other_types_and_missing_files() {
        let dir = scratch();
        let root = dir.join("recordings");
        let outside = dir.join("video.mp4");
        fs::write(&outside, b"x").expect("outside");
        let script = root.join("one").join("run.bat");
        fs::write(&script, b"x").expect("script");
        assert!(validated_video(&root, &outside).is_err());
        assert!(validated_video(&root, &script).is_err());
        assert!(validated_video(&root, &root.join("one").join("gone.mp4")).is_err());
        assert!(
            validated_video(
                &root,
                &root.join("one").join("..").join("..").join("video.mp4")
            )
            .is_err()
        );
        let _ = fs::remove_dir_all(dir);
    }
}
