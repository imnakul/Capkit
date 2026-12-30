//! The clipboard on platforms without a CapKit-specific implementation.

use std::{
    borrow::Cow,
    path::{Path, PathBuf},
};

use arboard::{Clipboard, ImageData};
use image::RgbaImage;

use crate::{
    error::SnaphubError,
    platform::{ClipboardWatch, CopiedPictures},
};

fn open() -> Result<Clipboard, SnaphubError> {
    Clipboard::new().map_err(SnaphubError::clipboard)
}

pub(crate) fn copy_picture(image: &RgbaImage) -> Result<(), SnaphubError> {
    open()?
        .set_image(ImageData {
            width: image.width() as usize,
            height: image.height() as usize,
            bytes: Cow::Borrowed(image.as_raw()),
        })
        .map_err(SnaphubError::clipboard)
}

pub(crate) fn copy_text(text: &str) -> Result<(), SnaphubError> {
    open()?.set_text(text).map_err(SnaphubError::clipboard)
}

pub(crate) fn copy_files<P: AsRef<Path>>(paths: &[P]) -> Result<(), SnaphubError> {
    open()?
        .set()
        .file_list(paths)
        .map_err(SnaphubError::clipboard)
}

pub(crate) fn watch_pictures(
    _on_picture: Box<dyn Fn() + Send>,
) -> Result<Box<dyn ClipboardWatch>, SnaphubError> {
    Err(SnaphubError::Clipboard(
        "Copied images can't be noticed on this platform".into(),
    ))
}

pub(crate) fn read_pictures() -> Result<CopiedPictures, SnaphubError> {
    let mut clipboard = open()?;
    let files: Vec<PathBuf> = clipboard.get().file_list().unwrap_or_default();
    if !files.is_empty() {
        return Ok(CopiedPictures::Files(files));
    }
    let picture = clipboard.get_image().map_err(SnaphubError::clipboard)?;
    let width = u32::try_from(picture.width).map_err(SnaphubError::clipboard)?;
    let height = u32::try_from(picture.height).map_err(SnaphubError::clipboard)?;
    RgbaImage::from_raw(width, height, picture.bytes.into_owned())
        .filter(|image| image.width() > 0 && image.height() > 0)
        .map(CopiedPictures::Picture)
        .ok_or_else(|| SnaphubError::Clipboard("The copied image is damaged".into()))
}
