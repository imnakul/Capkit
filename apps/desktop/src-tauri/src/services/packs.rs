//! Optional downloads for Studio: mockup photos and 3D device models.
//!
//! The list of files is fixed in code, so the webview can only name one of
//! them; it can never pass a URL. Nothing is fetched until the user asks.

use std::{
    collections::HashMap,
    fs,
    io::Cursor,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};

use futures_util::future::{AbortHandle, Abortable};
use image::{ImageFormat, ImageReader, codecs::jpeg::JpegEncoder, imageops::FilterType};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::error::SnaphubError;

/// Sent while a file downloads.
pub const PROGRESS_EVENT: &str = "capkit://pack-progress";

/// Photos are saved no larger than this on their long side.
const PHOTO_EDGE: u32 = 2400;
const PHOTO_QUALITY: u8 = 90;
const MAX_PHOTO_BYTES: u64 = 12 * 1024 * 1024;
/// Says nothing about the user or this computer.
const USER_AGENT: &str = "studio-pack-downloader";

enum Check {
    /// The file never changes at its source, so it must match exactly.
    Model { bytes: u64, sha256: &'static str },
    /// The photo host may compress a photo again at any time, so its bytes
    /// can't be pinned. It must still be a JPEG of this size, and only a newly
    /// encoded copy of the `crop` (x, y, width, height) is kept.
    Photo { size: (u32, u32), crop: [u32; 4] },
}

struct PackItem {
    id: &'static str,
    url: &'static str,
    check: Check,
}

macro_rules! photo {
    ($id:literal, $slug:literal, $size:expr, $crop:expr) => {
        PackItem {
            id: $id,
            url: concat!(
                "https://burst.shopifycdn.com/photos/",
                $slug,
                ".jpg?width=4000&format=pjpg&exif=0&iptc=0"
            ),
            check: Check::Photo {
                size: $size,
                crop: $crop,
            },
        }
    };
}

macro_rules! model {
    ($id:literal, $file:literal, $bytes:expr, $sha256:literal) => {
        PackItem {
            id: $id,
            url: concat!(
                "https://raw.githubusercontent.com/nsgo-dev/nsgo-scenra/",
                "4b050bbad7494f00bc17f05b9f2fc56b587744bf/cmd/scenra/models/devices/",
                $file
            ),
            check: Check::Model {
                bytes: $bytes,
                sha256: $sha256,
            },
        }
    };
}

/// The names, credits and screen corners shown in Studio live in
/// `src/domain/mockupPacks.ts`; a test there checks that both lists agree.
const ITEMS: [PackItem; 11] = [
    photo!(
        "photo-pink",
        "floating-mobile-phone-on-pink-surface",
        (4000, 2946),
        [875, 750, 2250, 1500]
    ),
    photo!(
        "photo-yellow",
        "yellow-background-with-a-mobile-floating",
        (4000, 2956),
        [900, 680, 2250, 1500]
    ),
    photo!(
        "photo-marble",
        "flatlay-of-a-cell-phone-floating-with-laptop-and-tablet",
        (3648, 5472),
        [300, 1250, 3200, 2560]
    ),
    photo!(
        "photo-walnut",
        "black-smartphone-displays-the-word-hello",
        (4000, 3000),
        [1100, 850, 1800, 1400]
    ),
    photo!(
        "photo-coffee",
        "black-coffee-and-phone-flatlay",
        (4000, 6000),
        [200, 500, 3200, 4000]
    ),
    photo!(
        "photo-cafe",
        "laptop-computer-on-wooden-table",
        (4000, 2667),
        [200, 500, 2700, 1800]
    ),
    photo!(
        "photo-desk",
        "front-facing-view-of-minimal-desk-setup",
        (4000, 2667),
        [800, 950, 2400, 1600]
    ),
    model!(
        "model-phone",
        "phone.glb",
        389_916,
        "2f2962fa7694f33a000f9fa349db37b27ac7c1f368fdc9d7a52e8d5d472d7ac6"
    ),
    model!(
        "model-tablet",
        "tablet.glb",
        202_840,
        "fce401ffd13eb85b70b4697c58c60daea6a0dde5ab32876edf5cc45a7f405acd"
    ),
    model!(
        "model-laptop",
        "laptop.glb",
        1_572_512,
        "eae2b90a2fe50e061d799422c33f5e4d8302aecf44ed40c16a6ee79c91c7c508"
    ),
    model!(
        "model-monitor",
        "monitor.glb",
        1_492_148,
        "80d46621508873318f23b3358e2036f21a990d713a52683caa56a0181ec34846"
    ),
];

impl PackItem {
    fn find(id: &str) -> Result<&'static Self, SnaphubError> {
        ITEMS
            .iter()
            .find(|item| item.id == id)
            .ok_or_else(|| SnaphubError::Pack("This download is not part of CapKit".into()))
    }

    fn file_name(&self) -> String {
        match self.check {
            Check::Model { .. } => format!("{}.glb", self.id),
            Check::Photo { .. } => format!("{}.jpg", self.id),
        }
    }

    fn max_bytes(&self) -> u64 {
        match self.check {
            Check::Model { bytes, .. } => bytes,
            Check::Photo { .. } => MAX_PHOTO_BYTES,
        }
    }

    /// Turns the downloaded bytes into the file to keep, or refuses them.
    fn accept(&self, bytes: Vec<u8>) -> Result<Vec<u8>, SnaphubError> {
        match self.check {
            Check::Model {
                bytes: expected,
                sha256,
            } => {
                let hash = Sha256::digest(&bytes)
                    .iter()
                    .map(|byte| format!("{byte:02x}"))
                    .collect::<String>();
                if bytes.len() as u64 == expected && hash == sha256 {
                    Ok(bytes)
                } else {
                    Err(changed_at_source())
                }
            }
            Check::Photo { size, crop } => crop_photo(&bytes, size, crop),
        }
    }
}

fn changed_at_source() -> SnaphubError {
    SnaphubError::Pack("The file has changed at its source, so CapKit didn’t keep it".into())
}

fn crop_photo(bytes: &[u8], size: (u32, u32), crop: [u32; 4]) -> Result<Vec<u8>, SnaphubError> {
    let reader = || {
        ImageReader::with_format(
            std::io::BufReader::new(Cursor::new(bytes)),
            ImageFormat::Jpeg,
        )
    };
    // Read from the header alone, before any pixels are unpacked.
    if reader()
        .into_dimensions()
        .map_err(|_| changed_at_source())?
        != size
    {
        return Err(changed_at_source());
    }
    let [x, y, width, height] = crop;
    let mut photo = reader()
        .decode()
        .map_err(|_| changed_at_source())?
        .crop_imm(x, y, width, height);
    if width.max(height) > PHOTO_EDGE {
        photo = photo.resize(PHOTO_EDGE, PHOTO_EDGE, FilterType::Lanczos3);
    }
    let mut output = Vec::new();
    JpegEncoder::new_with_quality(&mut output, PHOTO_QUALITY)
        .encode_image(&photo.into_rgb8())
        .map_err(SnaphubError::pack)?;
    Ok(output)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackItemDto {
    pub id: String,
    /// Where the file is, or `None` until it is downloaded.
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackProgressDto {
    pub id: String,
    pub percent: u8,
}

pub struct PackStore {
    directory: PathBuf,
    active: Mutex<HashMap<&'static str, AbortHandle>>,
}

/// Takes a download off the active list however it ends.
struct ActiveDownload<'a> {
    store: &'a PackStore,
    id: &'static str,
}

impl Drop for ActiveDownload<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.store.active.lock() {
            active.remove(self.id);
        }
    }
}

impl PackStore {
    pub fn new(directory: PathBuf) -> Self {
        Self {
            directory,
            active: Mutex::new(HashMap::new()),
        }
    }

    fn path(&self, item: &PackItem) -> PathBuf {
        self.directory.join(item.file_name())
    }

    fn describe(&self, item: &PackItem) -> PackItemDto {
        let path = self.path(item);
        PackItemDto {
            id: item.id.into(),
            path: path.is_file().then(|| path.to_string_lossy().into_owned()),
        }
    }

    pub fn list(&self) -> Vec<PackItemDto> {
        ITEMS.iter().map(|item| self.describe(item)).collect()
    }

    /// The site a download comes from, to name it before anything is fetched.
    pub fn host(&self, id: &str) -> Result<&'static str, SnaphubError> {
        let url = PackItem::find(id)?.url;
        Ok(url.split('/').nth(2).unwrap_or(url))
    }

    /// Downloads one file, checks it and only then puts it in place.
    pub async fn download(
        &self,
        id: &str,
        on_progress: impl FnMut(u8),
    ) -> Result<PackItemDto, SnaphubError> {
        let item = PackItem::find(id)?;
        let current = self.describe(item);
        if current.path.is_some() {
            return Ok(current);
        }
        let (handle, registration) = AbortHandle::new_pair();
        {
            let mut active = self
                .active
                .lock()
                .map_err(|_| SnaphubError::Pack("Downloads are unavailable".into()))?;
            if active.contains_key(item.id) {
                return Err(SnaphubError::Pack("This is already downloading".into()));
            }
            active.insert(item.id, handle);
        }
        let _running = ActiveDownload {
            store: self,
            id: item.id,
        };
        let bytes = Abortable::new(fetch(item, on_progress), registration)
            .await
            .map_err(|_| SnaphubError::Pack("The download was cancelled".into()))??;
        let target = self.path(item);
        tauri::async_runtime::spawn_blocking(move || {
            item.accept(bytes).and_then(|bytes| place(&target, &bytes))
        })
        .await
        .map_err(SnaphubError::pack)??;
        Ok(self.describe(item))
    }

    /// Stops a running download. Nothing is left behind.
    pub fn cancel(&self, id: &str) {
        if let Ok(active) = self.active.lock()
            && let Some(handle) = active.get(id)
        {
            handle.abort();
        }
    }

    /// Deletes one downloaded file. It can be downloaded again.
    pub fn remove(&self, id: &str) -> Result<PackItemDto, SnaphubError> {
        let item = PackItem::find(id)?;
        match fs::remove_file(self.path(item)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                Err(SnaphubError::pack(error))
            }
            _ => Ok(self.describe(item)),
        }
    }
}

/// Writes beside the target first, so a half-written file is never used.
fn place(target: &Path, bytes: &[u8]) -> Result<(), SnaphubError> {
    let directory = target
        .parent()
        .ok_or_else(|| SnaphubError::Pack("The download folder is missing".into()))?;
    fs::create_dir_all(directory).map_err(SnaphubError::pack)?;
    let temporary = target.with_extension("part");
    fs::write(&temporary, bytes)
        .and_then(|()| fs::rename(&temporary, target))
        .map_err(|error| {
            let _ = fs::remove_file(&temporary);
            SnaphubError::pack(error)
        })
}

fn unreachable_source(error: &reqwest::Error) -> SnaphubError {
    eprintln!("SH-PACK-001: {error}");
    SnaphubError::Pack(
        "The download didn’t finish. Check your internet connection and try again".into(),
    )
}

async fn fetch(item: &PackItem, mut on_progress: impl FnMut(u8)) -> Result<Vec<u8>, SnaphubError> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // Fails only when the updater installed the same one a moment earlier.
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| unreachable_source(&error))?;
    let mut response = client
        .get(item.url)
        .send()
        .await
        .map_err(|error| unreachable_source(&error))?;
    if !response.status().is_success() {
        return Err(SnaphubError::Pack(
            "The source no longer offers this file".into(),
        ));
    }
    let limit = item.max_bytes();
    let total = response.content_length();
    if total.is_some_and(|total| total > limit) {
        return Err(changed_at_source());
    }
    let mut bytes = Vec::new();
    let mut published = 0;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| unreachable_source(&error))?
    {
        if (bytes.len() + chunk.len()) as u64 > limit {
            return Err(changed_at_source());
        }
        bytes.extend_from_slice(&chunk);
        if let Some(percent) = super::updates::download_percent(bytes.len() as u64, total) {
            let step = percent / 5 * 5;
            if step > published {
                published = step;
                on_progress(step);
            }
        }
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temporary_store() -> PackStore {
        PackStore::new(std::env::temp_dir().join(format!("capkit-packs-{}", uuid::Uuid::new_v4())))
    }

    fn jpeg(width: u32, height: u32) -> Vec<u8> {
        let mut bytes = Vec::new();
        let picture = image::RgbImage::from_fn(width, height, |x, _| {
            image::Rgb([if x < width / 2 { 255 } else { 0 }, 0, 0])
        });
        JpegEncoder::new_with_quality(&mut bytes, 95)
            .encode_image(&picture)
            .unwrap();
        bytes
    }

    #[test]
    fn every_item_is_https_from_a_known_host_and_its_crop_fits() {
        for item in &ITEMS {
            let host = item.url.strip_prefix("https://").unwrap();
            match item.check {
                Check::Photo {
                    size,
                    crop: [x, y, width, height],
                } => {
                    assert!(host.starts_with("burst.shopifycdn.com/photos/"));
                    assert!(x + width <= size.0 && y + height <= size.1, "{}", item.id);
                }
                Check::Model { sha256, .. } => {
                    assert!(host.starts_with("raw.githubusercontent.com/nsgo-dev/nsgo-scenra/"));
                    assert_eq!(sha256.len(), 64);
                }
            }
            assert_eq!(ITEMS.iter().filter(|other| other.id == item.id).count(), 1);
        }
    }

    #[test]
    fn an_unknown_name_is_refused() {
        let store = temporary_store();
        assert!(store.remove("../../notes").is_err());
        assert!(tauri::async_runtime::block_on(store.download("other", |_| ())).is_err());
        assert!(!store.directory.exists());
    }

    #[test]
    fn a_photo_is_cropped_and_encoded_again() {
        let bytes = crop_photo(&jpeg(80, 40), (80, 40), [40, 0, 40, 40]).unwrap();
        let photo = image::load_from_memory(&bytes).unwrap().into_rgb8();
        assert_eq!(photo.dimensions(), (40, 40));
        assert!(photo.get_pixel(30, 20)[0] < 30);
    }

    #[test]
    fn a_large_photo_is_made_smaller() {
        let bytes = crop_photo(&jpeg(3000, 300), (3000, 300), [0, 0, 3000, 300]).unwrap();
        let photo = image::load_from_memory(&bytes).unwrap();
        assert_eq!((photo.width(), photo.height()), (2400, 240));
    }

    #[test]
    fn a_photo_of_another_size_or_format_is_refused() {
        assert!(crop_photo(&jpeg(80, 41), (80, 40), [0, 0, 40, 40]).is_err());
        assert!(crop_photo(b"<html>", (80, 40), [0, 0, 40, 40]).is_err());
    }

    #[test]
    fn a_model_must_match_its_checksum() {
        let item = PackItem::find("model-tablet").unwrap();
        assert!(item.accept(vec![0; 202_840]).is_err());
        assert!(item.accept(Vec::new()).is_err());
        let known = PackItem {
            id: "test",
            url: "",
            check: Check::Model {
                bytes: 3,
                sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            },
        };
        assert_eq!(known.accept(b"abc".to_vec()).unwrap(), b"abc");
    }

    #[test]
    fn a_file_is_listed_once_in_place_and_can_be_removed() {
        let store = temporary_store();
        let item = PackItem::find("model-phone").unwrap();
        assert!(store.list().iter().all(|entry| entry.path.is_none()));
        place(&store.path(item), b"model").unwrap();
        assert!(!store.path(item).with_extension("part").exists());
        assert!(store.describe(item).path.is_some());
        assert_eq!(store.remove("model-phone").unwrap().path, None);
        // Removing twice is not an error.
        assert_eq!(store.remove("model-phone").unwrap().path, None);
        fs::remove_dir_all(&store.directory).unwrap();
    }

    #[test]
    fn a_file_already_here_is_not_downloaded_again() {
        let store = temporary_store();
        let item = PackItem::find("photo-pink").unwrap();
        place(&store.path(item), b"photo").unwrap();
        let kept = tauri::async_runtime::block_on(store.download("photo-pink", |_| ())).unwrap();
        assert!(kept.path.is_some());
        assert!(store.active.lock().unwrap().is_empty());
        fs::remove_dir_all(&store.directory).unwrap();
    }

    /// Downloads every file for real. Run by hand after changing the list:
    /// `cargo test packs -- --ignored`.
    #[test]
    #[ignore = "needs the internet"]
    fn every_source_still_offers_its_file() {
        let store = temporary_store();
        for item in &ITEMS {
            tauri::async_runtime::block_on(store.download(item.id, |_| ()))
                .unwrap_or_else(|error| panic!("{}: {error}", item.id));
        }
        println!("{}", store.directory.display());
    }
}
