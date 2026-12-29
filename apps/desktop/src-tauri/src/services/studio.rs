use std::fs::{self, File};
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
};

use serde::Serialize;

use crate::{error::SnaphubError, services::ai_files::reserve};

pub const MAX_EXPORT_CHUNK: usize = 2 * 1024 * 1024;

#[derive(Default)]
pub struct StudioExport {
    file: Mutex<Option<ExportFile>>,
    active: Mutex<Option<ActiveExport>>,
}

struct ActiveExport {
    id: String,
    cancelled: Arc<AtomicBool>,
}

struct ExportFile {
    id: String,
    destination: PathBuf,
    /// Never replace a file: when `destination` is taken by then, use the next free name.
    keep_existing: bool,
    temporary: PathBuf,
    file: Option<File>,
    previous: Option<PathBuf>,
}

impl Drop for ExportFile {
    fn drop(&mut self) {
        self.file.take();
        let _ = fs::remove_file(&self.temporary);
        if let Some(previous) = self.previous.take() {
            let _ = fs::remove_file(previous);
        }
    }
}

/// A finished export.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedFile {
    pub path: PathBuf,
    pub size: u64,
}

impl StudioExport {
    /// Starts an export to the file the user chose, which it replaces when it is done.
    pub fn begin(&self, destination: PathBuf) -> Result<String, SnaphubError> {
        self.start(destination, false)
    }

    /// Starts an export that never replaces a file.
    pub fn begin_new(&self, destination: PathBuf) -> Result<String, SnaphubError> {
        self.start(destination, true)
    }

    fn start(&self, destination: PathBuf, keep_existing: bool) -> Result<String, SnaphubError> {
        let suffix = destination.extension().and_then(|value| value.to_str());
        let Some(suffix @ ("mp4" | "gif")) = suffix else {
            return Err(SnaphubError::Export(
                "Choose an MP4 or GIF destination".into(),
            ));
        };
        let Some(parent) = destination.parent().filter(|_| destination.is_absolute()) else {
            return Err(SnaphubError::Export(
                "Choose an absolute export destination".into(),
            ));
        };
        let mut slot = self.file.lock().map_err(SnaphubError::encode)?;
        let mut active = self.active.lock().map_err(SnaphubError::encode)?;
        if active.is_some() {
            return Err(SnaphubError::Export("An export is already running".into()));
        }
        let id = uuid::Uuid::new_v4().to_string();
        let temporary = parent.join(format!(".capkit-{id}.{suffix}"));
        let file = File::create_new(&temporary).map_err(SnaphubError::encode)?;
        *active = Some(ActiveExport {
            id: id.clone(),
            cancelled: Arc::new(AtomicBool::new(false)),
        });
        *slot = Some(ExportFile {
            id: id.clone(),
            destination,
            keep_existing,
            temporary,
            file: Some(file),
            previous: None,
        });
        Ok(id)
    }

    pub fn write(&self, id: &str, position: u64, bytes: &[u8]) -> Result<(), SnaphubError> {
        if bytes.len() > MAX_EXPORT_CHUNK {
            return Err(SnaphubError::Export(
                "Export write exceeds the chunk limit".into(),
            ));
        }
        let mut slot = self.file.lock().map_err(SnaphubError::encode)?;
        let file = slot
            .as_mut()
            .filter(|job| job.id == id)
            .and_then(|job| job.file.as_mut())
            .ok_or_else(|| SnaphubError::Export("Studio export is no longer active".into()))?;
        if position > file.metadata().map_err(SnaphubError::encode)?.len() {
            return Err(SnaphubError::Export(
                "Export write would leave a gap in the file".into(),
            ));
        }
        file.seek(SeekFrom::Start(position))
            .map_err(SnaphubError::encode)?;
        file.write_all(bytes).map_err(SnaphubError::encode)
    }

    pub fn size(&self, id: &str) -> Result<u64, SnaphubError> {
        let slot = self.file.lock().map_err(SnaphubError::encode)?;
        let job = slot
            .as_ref()
            .filter(|job| job.id == id)
            .ok_or_else(|| SnaphubError::Export("Studio export is no longer active".into()))?;
        fs::metadata(&job.temporary)
            .map(|value| value.len())
            .map_err(SnaphubError::encode)
    }

    pub fn restart(&self, id: &str) -> Result<(), SnaphubError> {
        let mut slot = self.file.lock().map_err(SnaphubError::encode)?;
        let job = slot
            .as_mut()
            .filter(|job| job.id == id && job.previous.is_none())
            .ok_or_else(|| SnaphubError::Export("Studio export cannot be restarted".into()))?;
        if let Some(file) = job.file.take() {
            file.sync_all().map_err(SnaphubError::encode)?;
        }
        let previous = job
            .temporary
            .with_file_name(format!(".capkit-first-{id}.mp4"));
        fs::rename(&job.temporary, &previous).map_err(SnaphubError::encode)?;
        job.previous = Some(previous);
        job.file = Some(File::create_new(&job.temporary).map_err(SnaphubError::encode)?);
        Ok(())
    }

    pub fn finish(
        &self,
        id: &str,
        finalize: impl FnOnce(&Path, &AtomicBool) -> Result<(), SnaphubError>,
    ) -> Result<ExportedFile, SnaphubError> {
        let mut job = {
            let mut slot = self.file.lock().map_err(SnaphubError::encode)?;
            if slot.as_ref().is_none_or(|job| job.id != id) {
                return Err(SnaphubError::Export(
                    "Studio export is no longer active".into(),
                ));
            }
            slot.take().expect("export id was checked while locked")
        };
        let cancelled = {
            let active = self.active.lock().map_err(SnaphubError::encode)?;
            active
                .as_ref()
                .filter(|job| job.id == id)
                .map(|job| Arc::clone(&job.cancelled))
                .ok_or_else(|| SnaphubError::Export("Studio export was cancelled".into()))?
        };
        let result = (|| {
            if let Some(file) = job.file.take() {
                file.sync_all().map_err(SnaphubError::encode)?;
            }
            let mut source = &job.temporary;
            if let Some(previous) = &job.previous
                && fs::metadata(previous).map_err(SnaphubError::encode)?.len()
                    < fs::metadata(source).map_err(SnaphubError::encode)?.len()
            {
                source = previous;
            }
            finalize(source, &cancelled)?;
            let size = fs::metadata(source).map_err(SnaphubError::encode)?.len();
            let _active = self.active.lock().map_err(SnaphubError::encode)?;
            if cancelled.load(Ordering::Acquire) {
                return Err(SnaphubError::Export("Studio export was cancelled".into()));
            }
            let path = if job.keep_existing {
                publish_new(source, &job.destination)?
            } else {
                fs::rename(source, &job.destination).map_err(SnaphubError::encode)?;
                job.destination.clone()
            };
            Ok(ExportedFile { path, size })
        })();
        self.clear_active(id);
        result
    }

    fn clear_active(&self, id: &str) {
        if let Ok(mut active) = self.active.lock()
            && active.as_ref().is_some_and(|job| job.id == id)
        {
            active.take();
        }
    }

    pub fn cancel(&self, id: &str) {
        if let Ok(active) = self.active.lock()
            && let Some(job) = active.as_ref().filter(|job| job.id == id)
        {
            job.cancelled.store(true, Ordering::Release);
        }
        if let Ok(mut slot) = self.file.lock()
            && slot.as_ref().is_some_and(|job| job.id == id)
        {
            slot.take();
            self.clear_active(id);
        }
    }
}

/// Moves a finished file to the first free name like `wanted`.
fn publish_new(source: &Path, wanted: &Path) -> Result<PathBuf, SnaphubError> {
    let (Some(folder), Some(stem), Some(suffix)) = (
        wanted.parent(),
        wanted.file_stem().and_then(|value| value.to_str()),
        wanted.extension().and_then(|value| value.to_str()),
    ) else {
        return Err(SnaphubError::Export("Choose a file name".into()));
    };
    // The empty file made here holds the name, and is the only thing the move replaces.
    let (placeholder, path) = reserve(folder, stem, suffix)?;
    drop(placeholder);
    if let Err(error) = fs::rename(source, &path) {
        let _ = fs::remove_file(&path);
        return Err(SnaphubError::encode(error));
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_new_export_never_replaces_a_file() {
        let directory = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&directory).unwrap();
        let destination = directory.join("video.mp4");
        let service = StudioExport::default();
        let id = service.begin_new(destination.clone()).unwrap();
        service.write(&id, 0, b"exported").unwrap();
        // Taken while the export was running.
        fs::write(&destination, b"mine").unwrap();
        let finished = service.finish(&id, |_, _| Ok(())).unwrap();
        assert_eq!(finished.path, directory.join("video (2).mp4"));
        assert_eq!(fs::read(&finished.path).unwrap(), b"exported");
        assert_eq!(fs::read(&destination).unwrap(), b"mine");
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 2);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn publishes_smaller_retry_and_drops_temporary_files() {
        let directory = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&directory).unwrap();
        let destination = directory.join("video.mp4");
        let service = StudioExport::default();
        let id = service.begin(destination.clone()).unwrap();
        service.write(&id, 0, b"first attempt").unwrap();
        service.restart(&id).unwrap();
        service.write(&id, 0, b"smaller").unwrap();
        assert_eq!(service.finish(&id, |_, _| Ok(())).unwrap().size, 7);
        assert_eq!(fs::read(&destination).unwrap(), b"smaller");
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 1);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn cancellation_during_finalize_keeps_the_destination() {
        let directory = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&directory).unwrap();
        let destination = directory.join("video.mp4");
        fs::write(&destination, b"original").unwrap();
        let service = StudioExport::default();
        let id = service.begin(destination.clone()).unwrap();
        service.write(&id, 0, b"temporary").unwrap();
        let finished = service.finish(&id, |_, cancelled| {
            service.cancel(&id);
            assert!(cancelled.load(Ordering::Acquire));
            Ok(())
        });
        assert!(finished.is_err());
        assert_eq!(fs::read(&destination).unwrap(), b"original");
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 1);
        fs::remove_dir_all(directory).unwrap();
    }
}
