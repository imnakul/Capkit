//! The pile: images collected for later, and their files.
//!
//! Knows nothing about windows or the clipboard. Each image lives in its own
//! folder, so it can be pasted or dropped elsewhere under a readable name.

use std::{
    fs,
    hash::{DefaultHasher, Hash, Hasher},
    io::{BufRead, Cursor, Seek},
    path::{Path, PathBuf},
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
};

use image::{DynamicImage, ImageDecoder, ImageReader, RgbaImage};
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
    /// Ticked by the user. Copy and Save act on the ticked images, or on all without any.
    selected: bool,
    /// Parts of it are see-through.
    clear: bool,
    width: u32,
    height: u32,
    /// Another app may still read the file, so it stays until the next start.
    shared: bool,
}

impl PileItem {
    /// Where the image was saved, unless that file is gone since.
    pub fn saved_file(&self) -> Option<&Path> {
        self.saved.as_deref().filter(|path| path.is_file())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PileItemDto {
    id: String,
    path: String,
    preview_path: String,
    width: u32,
    height: u32,
    selected: bool,
    /// See-through, so the page puts it on a background it stands out from.
    clear: bool,
}

/// How many copied files joined, and whether the limit kept others out.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AddedFiles {
    pub count: usize,
    pub full: bool,
    /// SVG files. The tray's page has to draw them before they can join.
    pub drawings: Vec<PathBuf>,
}

/// What the tray shows. `revision` lets it ignore an update that arrives late.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PileDto {
    revision: u64,
    /// An open pile can be empty, waiting for its first image.
    open: bool,
    /// Put away with its images; nothing copied joins until it is back.
    hidden: bool,
    /// Oldest first.
    items: Vec<PileItemDto>,
    can_undo: bool,
}

#[derive(Default)]
struct PileState {
    revision: u64,
    open: bool,
    hidden: bool,
    items: Vec<PileItem>,
    /// What Undo brings back: a pile that was just closed, or its last image.
    closed: Vec<PileItem>,
    /// The last copy that joined, so the same one twice in a row counts once.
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
            open: state.open,
            hidden: state.hidden,
            items: state
                .items
                .iter()
                .map(|item| PileItemDto {
                    id: item.id.clone(),
                    path: item.path.to_string_lossy().into_owned(),
                    preview_path: item.preview.to_string_lossy().into_owned(),
                    width: item.width,
                    height: item.height,
                    selected: item.selected,
                    clear: item.clear,
                })
                .collect(),
            can_undo: !state.closed.is_empty(),
        })
    }

    pub fn items(&self) -> Result<Vec<PileItem>, SnaphubError> {
        Ok(self.state()?.items.clone())
    }

    /// The images Copy and Save act on: the ticked ones, or all of them.
    pub fn chosen(&self) -> Result<Vec<PileItem>, SnaphubError> {
        let mut items = self.items()?;
        if items.iter().any(|item| item.selected) {
            items.retain(|item| item.selected);
        }
        Ok(items)
    }

    pub fn is_open(&self) -> bool {
        self.state().is_ok_and(|state| state.open)
    }

    /// Open and not put away, so copied images join.
    pub fn is_collecting(&self) -> bool {
        self.state().is_ok_and(|state| state.open && !state.hidden)
    }

    /// Puts an open pile away with its images. `false` when there is nothing to keep.
    pub fn hide(&self) -> Result<bool, SnaphubError> {
        let mut state = self.state()?;
        if !state.open || state.items.is_empty() {
            return Ok(false);
        }
        if !state.hidden {
            state.hidden = true;
            state.revision += 1;
        }
        Ok(true)
    }

    pub fn unhide(&self) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        if state.hidden {
            state.hidden = false;
            state.revision += 1;
        }
        Ok(())
    }

    /// Ticks or unticks images.
    pub fn select(&self, ids: &[String], selected: bool) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        for item in state.items.iter_mut().filter(|item| ids.contains(&item.id)) {
            item.selected = selected;
        }
        state.revision += 1;
        Ok(())
    }

    pub fn contains(&self, id: &str) -> bool {
        self.state()
            .is_ok_and(|state| state.items.iter().any(|item| item.id == id))
    }

    /// Opens an empty pile, or the one that was just closed while Undo still works.
    pub fn open(&self) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        if !state.open {
            state.open = true;
            state.items = std::mem::take(&mut state.closed);
            state.last_copied = None;
            state.revision += 1;
        }
        Ok(())
    }

    pub fn ensure_room(&self) -> Result<(), SnaphubError> {
        let state = self.state()?;
        ensure_room(&state)
    }

    /// Adds a shot whose file is already in the pile's folder, opening a pile if needed.
    pub fn add_shot(&self, path: &Path, title: Option<String>) -> Result<(), SnaphubError> {
        let image = image::open(path)
            .map_err(SnaphubError::export)?
            .into_rgba8();
        self.join(new_item(path.to_path_buf(), image, title))
    }

    /// Adds an image file dropped on the tray, opening the pile again if it was just closed.
    pub fn add_dropped(&self, name: &str, bytes: &[u8]) -> Result<(), SnaphubError> {
        self.ensure_room()?;
        let (image, title) = read_named(name, bytes)?;
        let item = self.write_item(image, title)?;
        let directory = item.path.parent().map(Path::to_path_buf);
        self.join(item).inspect_err(|_| {
            if let Some(directory) = directory {
                let _ = fs::remove_dir_all(directory);
            }
        })
    }

    fn join(&self, item: PileItem) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        ensure_room(&state)?;
        discard(&mut state.closed);
        state.items.push(item);
        state.open = true;
        state.hidden = false;
        state.revision += 1;
        Ok(())
    }

    /// Adds a picture copied in another app. `false` when it doesn't belong:
    /// no pile is open, or it is the same picture as last time.
    pub fn add_copied(&self, image: RgbaImage) -> Result<bool, SnaphubError> {
        if !self.claim_copy(fingerprint(&image))? {
            return Ok(false);
        }
        self.store_copy(image, None).inspect_err(|_| {
            self.release_copy();
        })
    }

    /// Adds the images among files copied in another app, up to the limit, and
    /// tells how many joined. Files that aren't readable images are skipped.
    pub fn add_copied_files(&self, paths: &[PathBuf]) -> Result<AddedFiles, SnaphubError> {
        let known: Vec<&PathBuf> = paths
            .iter()
            .filter(|path| is_image_file(path) || is_drawing(path))
            .collect();
        if known.is_empty() || !self.claim_copy(files_fingerprint(&known))? {
            return Ok(AddedFiles::default());
        }
        let (drawings, images): (Vec<&PathBuf>, Vec<&PathBuf>) =
            known.into_iter().partition(|path| is_drawing(path));
        let mut count = 0;
        for path in images {
            let Ok(image) = read_image_file(path) else {
                continue;
            };
            let title = path
                .file_stem()
                .map(|stem| stem.to_string_lossy().into_owned());
            match self.store_copy(image, title) {
                Ok(true) => count += 1,
                Ok(false) => {
                    let full = self.ensure_room().is_err();
                    return Ok(AddedFiles {
                        count,
                        full,
                        ..AddedFiles::default()
                    });
                }
                Err(error) => {
                    self.release_copy();
                    return Err(error);
                }
            }
        }
        Ok(AddedFiles {
            count,
            full: false,
            // One more than fits, so the user still hears that the pile is full.
            drawings: drawings.into_iter().take(PILE_LIMIT + 1).cloned().collect(),
        })
    }

    /// Adds a copied SVG after the page drew it. `false` when the pile closed meanwhile.
    pub fn add_copied_drawing(&self, name: &str, png: &[u8]) -> Result<bool, SnaphubError> {
        self.ensure_room()?;
        let (image, title) = read_named(name, png)?;
        self.store_copy(image, title)
    }

    /// `true` when this copy should join. Claimed before the slow work, because
    /// one copy can be announced more than once.
    fn claim_copy(&self, fingerprint: u64) -> Result<bool, SnaphubError> {
        let mut state = self.state()?;
        if !state.open || state.hidden || state.last_copied == Some(fingerprint) {
            return Ok(false);
        }
        ensure_room(&state)?;
        state.last_copied = Some(fingerprint);
        Ok(true)
    }

    /// Lets the same copy be tried again after a failure.
    fn release_copy(&self) {
        if let Ok(mut state) = self.state() {
            state.last_copied = None;
        }
    }

    /// Writes the image into a folder of its own.
    fn write_item(
        &self,
        image: RgbaImage,
        title: Option<String>,
    ) -> Result<PileItem, SnaphubError> {
        let directory = self.directory.join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(&directory).map_err(SnaphubError::export)?;
        let path = directory.join(format!("{}.png", file_stem(title.as_deref())));
        let written = image
            .save_with_format(&path, image::ImageFormat::Png)
            .map_err(SnaphubError::export);
        if let Err(error) = written {
            let _ = fs::remove_dir_all(directory);
            return Err(error);
        }
        Ok(new_item(path, image, title))
    }

    /// `false` when the pile closed or filled up meanwhile.
    fn store_copy(&self, image: RgbaImage, title: Option<String>) -> Result<bool, SnaphubError> {
        let item = self.write_item(image, title)?;
        let mut state = self.state()?;
        // The pile may have closed, or filled up, while the file was written.
        if !state.open || state.items.len() >= PILE_LIMIT {
            discard(&mut vec![item]);
            return Ok(false);
        }
        discard(&mut state.closed);
        state.items.push(item);
        state.revision += 1;
        Ok(true)
    }

    /// Removes one image. The pile stays open without its last one, which can be undone.
    pub fn remove(&self, id: &str) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        let Some(index) = state.items.iter().position(|item| item.id == id) else {
            return Ok(());
        };
        let removed = state.items.remove(index);
        if state.items.is_empty() {
            discard(&mut state.closed);
            state.closed.push(removed);
            state.last_copied = None;
        } else {
            discard(&mut vec![removed]);
        }
        state.revision += 1;
        Ok(())
    }

    /// Closes the pile. Undo brings its images back; an empty one is simply gone.
    pub fn close(&self) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        if state.open {
            state.open = false;
            state.hidden = false;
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
            state.open = true;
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

    /// Ends an action. With `keep_open` only the ticks go. Otherwise the finished images
    /// leave; the others stay, and keep the pile open.
    pub fn finish(&self, finished: &[PileItem], keep_open: bool) -> Result<(), SnaphubError> {
        let mut state = self.state()?;
        state.revision += 1;
        if keep_open {
            for item in &mut state.items {
                item.selected = false;
            }
            return Ok(());
        }
        let (mut done, rest) = std::mem::take(&mut state.items)
            .into_iter()
            .partition(|item| finished.iter().any(|other| other.id == item.id));
        discard(&mut done);
        state.items = rest;
        state.open = !state.items.is_empty();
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
        "The pile is full ({PILE_LIMIT} images). Remove some to add more"
    )))
}

fn new_item(path: PathBuf, image: RgbaImage, title: Option<String>) -> PileItem {
    let (width, height) = image.dimensions();
    let clear = is_clear(&image);
    let preview = write_preview(&path, image).unwrap_or_else(|| path.clone());
    PileItem {
        id: uuid::Uuid::new_v4().to_string(),
        path,
        preview,
        title,
        saved: None,
        selected: false,
        clear,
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

/// More than a rounded corner or a soft edge.
fn is_clear(image: &RgbaImage) -> bool {
    let clear = image.pixels().filter(|pixel| pixel.0[3] < 255).count();
    clear > image.pixels().len() / 20
}

/// The image in a file's bytes, and its title from the file's name.
fn read_named(name: &str, bytes: &[u8]) -> Result<(RgbaImage, Option<String>), SnaphubError> {
    let image = decode_image(ImageReader::new(Cursor::new(bytes)))
        .map_err(|_| SnaphubError::Pile(format!("CapKit can't open {name} as an image")))?;
    let title = Path::new(name)
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned());
    Ok((image, title))
}

fn is_drawing(path: &Path) -> bool {
    path.extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("svg"))
}

/// The formats this build can decode.
fn is_image_file(path: &Path) -> bool {
    path.extension()
        .map(|extension| extension.to_string_lossy().to_ascii_lowercase())
        .is_some_and(|extension| {
            ["png", "jpg", "jpeg", "bmp", "webp", "gif"].contains(&extension.as_str())
        })
}

fn read_image_file(path: &Path) -> Result<RgbaImage, SnaphubError> {
    decode_image(ImageReader::open(path).map_err(SnaphubError::export)?)
}

/// Turns the image the way up it was taken: phones store photos sideways with a note.
fn decode_image<R: BufRead + Seek>(reader: ImageReader<R>) -> Result<RgbaImage, SnaphubError> {
    let mut decoder = reader
        .with_guessed_format()
        .map_err(SnaphubError::export)?
        .into_decoder()
        .map_err(SnaphubError::export)?;
    let orientation = decoder.orientation().map_err(SnaphubError::export)?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(SnaphubError::export)?;
    image.apply_orientation(orientation);
    Ok(image.into_rgba8())
}

fn files_fingerprint(paths: &[&PathBuf]) -> u64 {
    let mut hasher = DefaultHasher::new();
    for path in paths {
        path.hash(&mut hasher);
        fs::metadata(path)
            .and_then(|metadata| metadata.modified())
            .ok()
            .hash(&mut hasher);
    }
    hasher.finish()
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
        pile.0.open().unwrap();
        assert!(pile.0.add_copied(picture(1)).unwrap());
        assert!(!pile.0.add_copied(picture(1)).unwrap());
        assert!(pile.0.add_copied(picture(2)).unwrap());
        assert_eq!(pile.ids().len(), 2);
    }

    #[test]
    fn copied_image_files_join_and_other_files_do_not() {
        let pile = TestPile::new();
        let source = pile.0.directory.join("source");
        fs::create_dir_all(&source).unwrap();
        let file = |name: &str| source.join(name);
        picture(1).save(file("first.png")).unwrap();
        picture(2).save(file("second.BMP")).unwrap();
        fs::write(file("notes.txt"), "text").unwrap();
        fs::write(file("broken.png"), "not an image").unwrap();
        let paths = ["first.png", "notes.txt", "broken.png", "second.BMP"].map(file);

        assert_eq!(
            pile.0.add_copied_files(&paths).unwrap(),
            AddedFiles {
                count: 0,
                full: false,
                ..AddedFiles::default()
            }
        );
        pile.0.open().unwrap();
        assert_eq!(
            pile.0.add_copied_files(&paths[1..2]).unwrap(),
            AddedFiles {
                count: 0,
                full: false,
                ..AddedFiles::default()
            }
        );
        assert_eq!(
            pile.0.add_copied_files(&paths).unwrap(),
            AddedFiles {
                count: 2,
                full: false,
                ..AddedFiles::default()
            }
        );
        assert_eq!(
            pile.0.add_copied_files(&paths).unwrap(),
            AddedFiles {
                count: 0,
                full: false,
                ..AddedFiles::default()
            }
        );
        let items = pile.0.items().unwrap();
        assert_eq!(items[0].title.as_deref(), Some("first"));
        pile.0.close().unwrap();
        pile.0.forget_closed().unwrap();
        assert!(file("first.png").exists());
    }

    #[test]
    fn copied_svg_files_wait_until_they_are_drawn() {
        let pile = TestPile::new();
        pile.0.open().unwrap();
        let paths = ["logo.SVG", "notes.txt"].map(PathBuf::from);
        let added = pile.0.add_copied_files(&paths).unwrap();
        assert_eq!((added.count, added.full), (0, false));
        assert_eq!(added.drawings, paths[..1]);
        assert_eq!(
            pile.0.add_copied_files(&paths).unwrap(),
            AddedFiles::default()
        );

        let mut png = Cursor::new(Vec::new());
        picture(1)
            .write_to(&mut png, image::ImageFormat::Png)
            .unwrap();
        assert!(
            pile.0
                .add_copied_drawing("logo.SVG", png.get_ref())
                .unwrap()
        );
        assert_eq!(pile.0.items().unwrap()[0].title.as_deref(), Some("logo"));
        pile.0.close().unwrap();
        // Closing wins over a drawing that finishes late, and Undo still works.
        assert!(
            !pile
                .0
                .add_copied_drawing("logo.SVG", png.get_ref())
                .unwrap()
        );
        assert!(pile.0.snapshot().unwrap().can_undo);
    }

    #[test]
    fn only_clearly_see_through_images_are_marked() {
        let mut image = RgbaImage::from_pixel(10, 10, image::Rgba([0, 0, 0, 255]));
        for x in 0..5 {
            image.put_pixel(x, 0, image::Rgba([0, 0, 0, 0]));
        }
        assert!(!is_clear(&image));
        image.put_pixel(5, 0, image::Rgba([0, 0, 0, 0]));
        assert!(is_clear(&image));
    }

    #[test]
    fn copied_files_stop_at_the_limit() {
        let pile = TestPile::new();
        for _ in 0..PILE_LIMIT - 1 {
            pile.shot();
        }
        let source = pile.0.directory.join("source");
        fs::create_dir_all(&source).unwrap();
        let paths = ["a.png", "b.png"].map(|name| source.join(name));
        for path in &paths {
            picture(4).save(path).unwrap();
        }
        assert_eq!(
            pile.0.add_copied_files(&paths).unwrap(),
            AddedFiles {
                count: 1,
                full: true,
                ..AddedFiles::default()
            }
        );
        assert_eq!(pile.ids().len(), PILE_LIMIT);
    }

    #[test]
    fn an_empty_pile_opens_and_closes_without_anything_to_undo() {
        let pile = TestPile::new();
        pile.0.open().unwrap();
        assert!(pile.0.is_open());
        assert!(pile.ids().is_empty());
        pile.0.close().unwrap();
        assert!(!pile.0.is_open());
        assert!(!pile.0.snapshot().unwrap().can_undo);
    }

    #[test]
    fn opening_again_brings_back_a_pile_that_was_just_closed() {
        let pile = TestPile::new();
        pile.shot();
        let ids = pile.ids();
        pile.0.close().unwrap();
        pile.0.open().unwrap();
        assert_eq!(pile.ids(), ids);
        assert!(!pile.0.snapshot().unwrap().can_undo);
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
        assert!(pile.0.is_open());
        assert!(pile.0.snapshot().unwrap().can_undo);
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
        pile.0.finish(&taken, false).unwrap();
        assert_eq!(pile.ids().len(), 1);
        assert!(pile.0.is_open());
        assert!(copied.exists());
        assert!(!saved.exists());

        pile.0.finish(&pile.0.items().unwrap(), false).unwrap();
        assert!(!pile.0.is_open());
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
    fn a_saved_file_that_is_gone_counts_as_unsaved() {
        let pile = TestPile::new();
        let kept = pile.shot();
        pile.shot();
        let ids = pile.ids();
        pile.0.mark_saved(&ids[0], &kept).unwrap();
        pile.0.mark_saved(&ids[1], Path::new("gone.png")).unwrap();
        let items = pile.0.items().unwrap();
        assert_eq!(items[0].saved_file(), Some(kept.as_path()));
        assert_eq!(items[1].saved_file(), None);
    }

    #[test]
    fn actions_take_the_ticked_images_or_all_without_any() {
        let pile = TestPile::new();
        for _ in 0..3 {
            pile.shot();
        }
        let ids = pile.ids();
        assert_eq!(pile.0.chosen().unwrap().len(), 3);
        pile.0.select(&ids[1..], true).unwrap();
        pile.0.select(&ids[2..], false).unwrap();
        let chosen = pile.0.chosen().unwrap();
        assert_eq!(chosen.len(), 1);
        assert_eq!(chosen[0].id, ids[1]);
        // A pile that closes gives up only what was handled.
        pile.0.finish(&chosen, false).unwrap();
        assert_eq!(pile.ids(), [ids[0].clone(), ids[2].clone()]);
        assert!(pile.0.is_open());
    }

    #[test]
    fn a_kept_pile_loses_only_its_ticks() {
        let pile = TestPile::new();
        let path = pile.shot();
        let ids = pile.ids();
        pile.0.select(&ids, true).unwrap();
        pile.0.finish(&pile.0.chosen().unwrap(), true).unwrap();
        assert_eq!(pile.ids(), ids);
        assert!(!pile.0.items().unwrap()[0].selected);
        assert!(pile.0.is_open() && path.exists());
    }

    #[test]
    fn a_hidden_pile_keeps_its_images_and_collects_nothing() {
        let pile = TestPile::new();
        pile.0.open().unwrap();
        assert!(!pile.0.hide().unwrap(), "an empty pile has nothing to keep");
        pile.shot();
        assert!(pile.0.hide().unwrap());
        assert!(pile.0.is_open() && !pile.0.is_collecting());
        assert!(!pile.0.add_copied(picture(5)).unwrap());
        pile.0.unhide().unwrap();
        assert!(pile.0.add_copied(picture(5)).unwrap());
        assert_eq!(pile.ids().len(), 2);
        pile.0.hide().unwrap();
        pile.shot();
        assert!(pile.0.is_collecting(), "a new shot brings it back");
    }

    #[test]
    fn dropped_images_join_and_other_files_say_why_not() {
        let pile = TestPile::new();
        let mut bytes = Cursor::new(Vec::new());
        picture(7)
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        pile.0.add_dropped("cat.png", bytes.get_ref()).unwrap();
        // Dropping the same image again is a choice, unlike a repeated copy.
        pile.0.add_dropped("cat.png", bytes.get_ref()).unwrap();
        assert_eq!(pile.ids().len(), 2);
        assert_eq!(pile.0.items().unwrap()[0].title.as_deref(), Some("cat"));
        let error = pile.0.add_dropped("notes.txt", b"text").unwrap_err();
        assert!(error.to_string().contains("notes.txt"));
        assert_eq!(pile.ids().len(), 2);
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
        assert_eq!(value["open"], true);
        assert_eq!(value["hidden"], false);
        assert_eq!(value["canUndo"], false);
        assert_eq!(value["items"][0]["selected"], false);
        assert_eq!(value["items"][0]["width"], 8);
        assert!(value["items"][0]["path"].is_string());
        assert!(value["items"][0]["previewPath"].is_string());
    }
}
