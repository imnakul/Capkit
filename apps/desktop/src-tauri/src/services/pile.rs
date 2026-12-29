//! The pile: images collected for later, and their files.
//!
//! Knows nothing about windows or the clipboard. Each image lives in its own
//! folder, so it can be pasted or dropped elsewhere under a readable name.

use std::{
    fs,
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
};

use image::{DynamicImage, RgbaImage};
use serde::Serialize;

use crate::{error::SnaphubError, services::capture::file_stem};

pub const PILE_LIMIT: usize = 30;
/// Large enough for the tray's cards at 200% scaling.
const PREVIEW_SIZE: (u32, u32) = (440, 320);

#[derive(Debug, Clone)]
pub struct PileItem {
    pub id: String,
    pub path: PathBuf,
    pub preview: PathBuf,
    pub title: Option<String>,
    /// Set once saved, so trying again after a failure doesn't save it twice.
    pub saved: Option<PathBuf>,
    width: u32,
    height: u32,
    /// Another app may still read the file, so it stays until the next start.
    shared: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PileItemDto {
    id: String,
    preview_path: String,
    width: u32,
    height: u32,
}

/// What the tray shows. `revision` lets it ignore an update that arrives late.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PileDto {
    revision: u64,
    /// Oldest first.
    items: Vec<PileItemDto>,
    can_undo: bool,
}

#[derive(Default)]
struct PileState {
    revision: u64,
    items: Vec<PileItem>,
    /// The images of a pile that was just closed, until Undo expires.
    closed: Vec<PileItem>,
    last_copied: Option<u64>,
}

pub struct PileService {
    directory: PathBuf,
    state: Mutex<PileState>,
    busy: AtomicBool,
}

/// Held while Copy or Save runs, so two can't overlap.
pub struct PileRun<'a>(&'a AtomicBool);

impl Drop for PileRun<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl PileService {
    pub fn new(directory: PathBuf) -> Self {
        Self {
            directory,
            state: Mutex::new(PileState::default()),
            busy: AtomicBool::new(false),
        }
    }

    /// Deletes files left by the previous run.
    pub fn clear_files(&self) {
        let _ = fs::remove_dir_all(&self.directory);
    }

    pub fn snapshot(&self) -> Result<PileDto, SnaphubError> {
        let state = self.state()?;
        Ok(PileDto {
            revision: state.revision,
            items: state
                .items
                .iter()
                .map(|item| PileItemDto {
                    id: item.id.clone(),
                    preview_path: item.preview.to_string_lossy().into_owned(),
                    width: item.width,
                    height: item.height,
                })
                .collect(),
            can_undo: !state.closed.is_empty(),
        })
    }

    pub fn items(&self) -> Result<Vec<PileItem>, SnaphubError> {
        Ok(self.state()?.items.clone())
    }

    pub fn is_open(&self) -> bool {
        self.state().is_ok_and(|state| !state.items.is_empty())
    }

    pub fn ensure_room(&self) -> Result<(), SnaphubError> {
        let state = self.state()?;
        ensure_room(&state)
    }

    /// Adds a shot whose file is already in the pile's folder.
    pub fn add_shot(&self, path: &Path, title: Option<String>) -> Result<(), SnaphubError> {
        let image = image::open(path)
            .map_err(SnaphubError::export)?
            .into_rgba8();
        let item = new_item(path.to_path_buf(), image, title);
        let mut state = self.state()?;
        ensure_room(&state)?;
        discard(&mut state.closed);
        state.items.push(item);
        state.revision += 1;
        Ok(())
    }

    /// Adds a picture copied in another app. `false` when it doesn't belong:
    /// no pile is open, or it is the same picture as last time.
    pub fn add_copied(&self, image: RgbaImage) -> Result<bool, SnaphubError> {
        let fingerprint = fingerprint(&image);
        {
            let state = self.state()?;
            if state.items.is_empty() || state.last_copied == Some(fingerprint) {
                return Ok(false);
            }
            ensure_room(&state)?;
        }
        let directory = self.directory.join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(&directory).map_err(SnaphubError::export)?;
        let path = directory.join(format!("{}.png", file_stem(None)));
        let written = image
            .save_with_format(&path, image::ImageFormat::Png)
            .map_err(SnaphubError::export);
        if let Err(error) = written {
            let _ = fs::remove_dir_all(directory);
            return Err(error);
        }
        let item = new_item(path, image, None);
        let mut state = self.state()?;
        // The pile may have closed, or filled up, while the file was written.
        if state.items.is_empty() || state.items.len() >= PILE_LIMIT {
            discard(&mut vec![item]);
            return Ok(false);
        }
        state.last_copied = Some(fingerprint);
        state.items.push(item);
        state.revision += 1;
        Ok(true)
    }

    /// Removes one image. Removing the last one closes the pile, so it can be undone.
    pub fn remove(&self, id: &str) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        let Some(index) = state.items.iter().position(|item| item.id == id) else {
            return Ok(());
        };
        let removed = state.items.remove(index);
        if state.items.is_empty() {
            discard(&mut state.closed);
            state.closed.push(removed);
        } else {
            discard(&mut vec![removed]);
        }
        state.revision += 1;
        Ok(())
    }

    pub fn close(&self) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        if !state.items.is_empty() {
            discard(&mut state.closed);
            state.closed = std::mem::take(&mut state.items);
            state.revision += 1;
        }
        Ok(())
    }

    pub fn undo_close(&self) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        if state.items.is_empty() && !state.closed.is_empty() {
            state.items = std::mem::take(&mut state.closed);
            state.revision += 1;
        }
        Ok(())
    }

    /// Ends the time to undo.
    pub fn forget_closed(&self) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        discard(&mut state.closed);
        state.last_copied = None;
        state.revision += 1;
        Ok(())
    }

    pub fn begin(&self) -> Result<PileRun<'_>, SnaphubError> {
        if self.busy.swap(true, Ordering::SeqCst) {
            return Err(SnaphubError::Pile("The pile is still being saved".into()));
        }
        Ok(PileRun(&self.busy))
    }

    pub fn mark_saved(&self, id: &str, path: &Path) -> Result<(), SnaphubError> {
        if let Some(item) = self.state()?.items.iter_mut().find(|item| item.id == id) {
            item.saved = Some(path.to_path_buf());
        }
        Ok(())
    }

    /// Keeps the image's file until the next start and returns the image.
    pub fn share(&self, id: &str) -> Result<PileItem, SnaphubError> {
        let mut state = self.state()?;
        let item = state
            .items
            .iter_mut()
            .find(|item| item.id == id)
            .ok_or_else(|| SnaphubError::Pile("That image is no longer in the pile".into()))?;
        item.shared = true;
        Ok(item.clone())
    }

    /// Takes the finished images out. Ones that joined meanwhile stay.
    pub fn finish(&self, finished: &[PileItem]) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        let (mut done, rest) = std::mem::take(&mut state.items)
            .into_iter()
            .partition(|item| finished.iter().any(|other| other.id == item.id));
        discard(&mut done);
        state.items = rest;
        state.revision += 1;
        Ok(())
    }

    fn state(&self) -> Result<MutexGuard<'_, PileState>, SnaphubError> {
        self.state
            .lock()
            .map_err(|_| SnaphubError::Pile("The pile is unavailable".into()))
    }
}

fn ensure_room(state: &PileState) -> Result<(), SnaphubError> {
    if state.items.len() < PILE_LIMIT {
        return Ok(());
    }
    Err(SnaphubError::Pile(format!(
        "The pile is full ({PILE_LIMIT} images). Copy or save it first"
    )))
}

fn new_item(path: PathBuf, image: RgbaImage, title: Option<String>) -> PileItem {
    let (width, height) = image.dimensions();
    let preview = write_preview(&path, image).unwrap_or_else(|| path.clone());
    PileItem {
        id: uuid::Uuid::new_v4().to_string(),
        path,
        preview,
        title,
        saved: None,
        width,
        height,
        shared: false,
    }
}

/// A small copy for the tray, so thirty large screenshots stay cheap to show.
fn write_preview(path: &Path, image: RgbaImage) -> Option<PathBuf> {
    if image.width() <= PREVIEW_SIZE.0 && image.height() <= PREVIEW_SIZE.1 {
        return None;
    }
    let preview = path.with_file_name("preview.png");
    DynamicImage::ImageRgba8(image)
        .thumbnail(PREVIEW_SIZE.0, PREVIEW_SIZE.1)
        .save_with_format(&preview, image::ImageFormat::Png)
        .ok()?;
    Some(preview)
}

fn fingerprint(image: &RgbaImage) -> u64 {
    let mut hasher = DefaultHasher::new();
    image.dimensions().hash(&mut hasher);
    image.as_raw().hash(&mut hasher);
    hasher.finish()
}

/// Drops the images and deletes the files no other app may be using.
fn discard(items: &mut Vec<PileItem>) {
    for item in items.drain(..).filter(|item| !item.shared) {
        if let Some(directory) = item.path.parent() {
            let _ = fs::remove_dir_all(directory);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestPile(PileService);

    impl TestPile {
        fn new() -> Self {
            Self(PileService::new(
                std::env::temp_dir().join(format!("capkit-pile-{}", uuid::Uuid::new_v4())),
            ))
        }

        fn shot(&self) -> PathBuf {
            let directory = self.0.directory.join(uuid::Uuid::new_v4().to_string());
            fs::create_dir_all(&directory).unwrap();
            let path = directory.join("shot.png");
            picture(1).save(&path).unwrap();
            self.0.add_shot(&path, Some("Page".into())).unwrap();
            path
        }

        fn ids(&self) -> Vec<String> {
            let items = self.0.items().unwrap();
            items.into_iter().map(|item| item.id).collect()
        }
    }

    impl Drop for TestPile {
        fn drop(&mut self) {
            self.0.clear_files();
        }
    }

    fn picture(shade: u8) -> RgbaImage {
        RgbaImage::from_pixel(8, 6, image::Rgba([shade, 0, 0, 255]))
    }

    #[test]
    fn a_large_shot_gets_a_small_preview() {
        let pile = TestPile::new();
        let directory = pile.0.directory.join("large");
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("shot.png");
        RgbaImage::new(1760, 640).save(&path).unwrap();
        pile.0.add_shot(&path, None).unwrap();
        let item = pile.0.items().unwrap().remove(0);
        assert_eq!((item.width, item.height), (1760, 640));
        assert_eq!(image::image_dimensions(item.preview).unwrap(), (440, 160));
    }

    #[test]
    fn copied_pictures_join_only_an_open_pile_and_only_once() {
        let pile = TestPile::new();
        assert!(!pile.0.add_copied(picture(1)).unwrap());
        pile.shot();
        assert!(pile.0.add_copied(picture(1)).unwrap());
        assert!(!pile.0.add_copied(picture(1)).unwrap());
        assert!(pile.0.add_copied(picture(2)).unwrap());
        assert_eq!(pile.ids().len(), 3);
    }

    #[test]
    fn closing_can_be_undone_until_it_is_forgotten() {
        let pile = TestPile::new();
        let path = pile.shot();
        let ids = pile.ids();
        pile.0.close().unwrap();
        assert!(!pile.0.is_open());
        assert!(pile.0.snapshot().unwrap().can_undo);
        assert!(!pile.0.add_copied(picture(3)).unwrap());
        pile.0.undo_close().unwrap();
        assert_eq!(pile.ids(), ids);
        assert!(path.exists());

        pile.0.close().unwrap();
        pile.0.forget_closed().unwrap();
        pile.0.undo_close().unwrap();
        assert!(!pile.0.is_open());
        assert!(!path.exists());
    }

    #[test]
    fn a_new_shot_replaces_the_closed_pile() {
        let pile = TestPile::new();
        let old = pile.shot();
        pile.0.close().unwrap();
        pile.shot();
        assert!(!pile.0.snapshot().unwrap().can_undo);
        assert!(!old.exists());
        assert_eq!(pile.ids().len(), 1);
    }

    #[test]
    fn removing_the_last_image_can_be_undone() {
        let pile = TestPile::new();
        let first = pile.shot();
        pile.shot();
        let ids = pile.ids();
        pile.0.remove(&ids[0]).unwrap();
        assert!(!first.exists());
        assert!(!pile.0.snapshot().unwrap().can_undo);
        pile.0.remove(&ids[1]).unwrap();
        pile.0.undo_close().unwrap();
        assert_eq!(pile.ids(), ids[1..]);
        pile.0.remove("unknown").unwrap();
    }

    #[test]
    fn finishing_keeps_images_that_joined_meanwhile_and_files_in_use() {
        let pile = TestPile::new();
        let copied = pile.shot();
        let saved = pile.shot();
        let ids = pile.ids();
        pile.0.share(&ids[0]).unwrap();
        let taken = pile.0.items().unwrap();
        pile.shot();
        pile.0.finish(&taken).unwrap();
        assert_eq!(pile.ids().len(), 1);
        assert!(copied.exists());
        assert!(!saved.exists());
    }

    #[test]
    fn a_saved_image_is_remembered() {
        let pile = TestPile::new();
        pile.shot();
        pile.0
            .mark_saved(&pile.ids()[0], Path::new("saved.png"))
            .unwrap();
        assert_eq!(
            pile.0.items().unwrap()[0].saved.as_deref(),
            Some(Path::new("saved.png"))
        );
    }

    #[test]
    fn a_full_pile_refuses_more() {
        let pile = TestPile::new();
        for _ in 0..PILE_LIMIT {
            assert!(pile.0.ensure_room().is_ok());
            pile.shot();
        }
        assert!(pile.0.ensure_room().is_err());
        assert!(pile.0.add_copied(picture(9)).is_err());
        assert_eq!(pile.ids().len(), PILE_LIMIT);
    }

    #[test]
    fn only_one_action_runs_at_a_time() {
        let pile = TestPile::new();
        let run = pile.0.begin().unwrap();
        assert!(pile.0.begin().is_err());
        drop(run);
        assert!(pile.0.begin().is_ok());
    }

    #[test]
    fn the_snapshot_uses_the_names_the_tray_reads() {
        let pile = TestPile::new();
        pile.shot();
        let value = serde_json::to_value(pile.0.snapshot().unwrap()).unwrap();
        assert_eq!(value["revision"], 1);
        assert_eq!(value["canUndo"], false);
        assert_eq!(value["items"][0]["width"], 8);
        assert!(value["items"][0]["previewPath"].is_string());
    }
}
