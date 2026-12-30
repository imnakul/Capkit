//! What AI control may read from and write to this computer.
//!
//! Reading: any picture or MP4 on a local drive, by its full path. Writing: only new files in one
//! folder, always under a free name, so nothing the user has can be replaced.

use std::{
    cmp::Reverse,
    fs::{self, File},
    io::{ErrorKind, Write},
    path::{Component, Path, PathBuf, Prefix},
};

use chrono::{DateTime, Utc};
use serde::Serialize;

use crate::{
    error::{SnaphubError, save_problem},
    services::media::is_supported_image,
};

pub const EXPORT_FOLDER: &str = "AI exports";
const MAX_LISTED: usize = 200;
const MAX_IMAGE_BYTES: usize = 256 * 1024 * 1024;
const MAX_STEM_CHARS: usize = 80;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Image,
    Video,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiMediaDto {
    pub path: String,
    pub name: String,
    pub kind: MediaKind,
    pub size_bytes: u64,
    pub modified_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiFolderDto {
    pub path: String,
    pub media: Vec<AiMediaDto>,
    pub folders: Vec<String>,
    /// True when the folder holds more than was listed.
    pub truncated: bool,
}

/// A full path on a drive letter. Network and device paths are refused: merely opening
/// `\\server\share` signs in to that server with the user's Windows account.
fn local_path(raw: &str) -> Result<PathBuf, SnaphubError> {
    let path = PathBuf::from(raw);
    let mut parts = path.components();
    let on_drive = matches!(
        parts.next(),
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_))
    ) && matches!(parts.next(), Some(Component::RootDir));
    // A colon after the drive letter names a hidden stream inside another file.
    let plain = parts.all(
        |part| matches!(part, Component::Normal(name) if !name.to_string_lossy().contains(':')),
    );
    if on_drive && plain {
        Ok(path)
    } else {
        Err(SnaphubError::Ai(format!(
            "Use a full path on this computer, such as C:\\Pictures\\shot.png. This cannot be used: {raw}"
        )))
    }
}

fn media_kind(path: &Path) -> Option<MediaKind> {
    if is_supported_image(path) {
        Some(MediaKind::Image)
    } else {
        path.extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("mp4"))
            .then_some(MediaKind::Video)
    }
}

fn describe(path: &Path, kind: MediaKind) -> Option<(AiMediaDto, std::time::SystemTime)> {
    let metadata = fs::metadata(path).ok().filter(fs::Metadata::is_file)?;
    let modified = metadata.modified().ok()?;
    Some((
        AiMediaDto {
            path: path.to_string_lossy().into_owned(),
            name: path.file_name()?.to_string_lossy().into_owned(),
            kind,
            size_bytes: metadata.len(),
            modified_at: DateTime::<Utc>::from(modified).to_rfc3339(),
        },
        modified,
    ))
}

/// Checks a file an AI app named. Nothing is opened to the page here.
pub fn describe_media(raw: &str) -> Result<AiMediaDto, SnaphubError> {
    let path = local_path(raw)?;
    let kind = media_kind(&path).ok_or_else(|| {
        SnaphubError::Ai(format!(
            "Only pictures (PNG, JPG, WebP, GIF, BMP, AVIF, SVG) and MP4 videos can be opened, not {raw}"
        ))
    })?;
    describe(&path, kind)
        .map(|(media, _)| media)
        .ok_or_else(|| {
            SnaphubError::Ai(format!(
                "There is no such file, or it cannot be read: {raw}"
            ))
        })
}

/// The pictures and videos directly inside a folder, newest first, and its subfolders.
pub fn list_folder(raw: &str) -> Result<AiFolderDto, SnaphubError> {
    let folder = local_path(raw)?;
    let entries = fs::read_dir(&folder)
        .map_err(|_| SnaphubError::Ai(format!("This folder cannot be read: {raw}")))?;
    let mut media = Vec::new();
    let mut folders = Vec::new();
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if let Some(kind) = media_kind(&path) {
            media.extend(describe(&path, kind));
        } else if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
            folders.push(entry.file_name().to_string_lossy().into_owned());
        }
    }
    media.sort_by_key(|(_, modified)| Reverse(*modified));
    folders.sort_by_key(|name| name.to_lowercase());
    let truncated = media.len() > MAX_LISTED || folders.len() > MAX_LISTED;
    media.truncate(MAX_LISTED);
    folders.truncate(MAX_LISTED);
    Ok(AiFolderDto {
        path: folder.to_string_lossy().into_owned(),
        media: media.into_iter().map(|(media, _)| media).collect(),
        folders,
        truncated,
    })
}

/// A file name without its extension, made of `wanted`, that Windows accepts anywhere.
pub fn safe_stem(wanted: &str) -> String {
    let cleaned: String = wanted
        .chars()
        .map(|character| {
            if character.is_control() || "<>:\"/\\|?*".contains(character) {
                ' '
            } else {
                character
            }
        })
        .collect();
    let joined = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = joined.chars().take(MAX_STEM_CHARS).collect();
    let stem = short.trim_matches(|character: char| character == '.' || character == ' ');
    // `NUL` and `NUL.anything` both name a device on older Windows versions.
    let device = stem.split('.').next().unwrap_or_default().trim_end();
    let reserved = ["con", "prn", "aux", "nul"]
        .iter()
        .any(|name| device.eq_ignore_ascii_case(name))
        || (device.chars().count() == 4
            && device.chars().nth(3).is_some_and(|last| last.is_numeric())
            && ["com", "lpt"]
                .iter()
                .any(|name| device.to_lowercase().starts_with(name)));
    if stem.is_empty() {
        "CapKit".into()
    } else if reserved {
        format!("CapKit {stem}")
    } else {
        stem.into()
    }
}

/// Creates a new, empty file called `stem.extension`, or `stem (2).extension` and so on when
/// that is taken. Two callers can never get the same file.
pub fn reserve(
    folder: &Path,
    stem: &str,
    extension: &str,
) -> Result<(File, PathBuf), SnaphubError> {
    let blocked = |error: &std::io::Error| SnaphubError::Ai(save_problem(folder, error));
    fs::create_dir_all(folder).map_err(|error| blocked(&error))?;
    for number in 1..10_000_u32 {
        let name = if number == 1 {
            format!("{stem}.{extension}")
        } else {
            format!("{stem} ({number}).{extension}")
        };
        let path = folder.join(name);
        match File::create_new(&path) {
            Ok(file) => return Ok((file, path)),
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            // An existing folder of that name reports "access denied".
            Err(_) if path.exists() => {}
            Err(error) => return Err(blocked(&error)),
        }
    }
    Err(SnaphubError::Ai("Every name like this is taken".into()))
}

/// Saves a finished picture under a free name.
pub fn save_image(
    folder: &Path,
    name: &str,
    extension: &str,
    bytes: &[u8],
) -> Result<PathBuf, SnaphubError> {
    let genuine = match extension {
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpg" => bytes.starts_with(b"\xff\xd8\xff"),
        _ => false,
    };
    if !genuine || bytes.len() > MAX_IMAGE_BYTES {
        return Err(SnaphubError::Ai("That is not a PNG or JPG picture".into()));
    }
    let (mut file, path) = reserve(folder, &safe_stem(name), extension)?;
    if let Err(error) = file.write_all(bytes).and_then(|()| file.sync_all()) {
        drop(file);
        // The file is the empty one reserved above, so nothing of the user's is removed.
        let _ = fs::remove_file(&path);
        return Err(SnaphubError::ai(error));
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);

    impl Folder {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("capkit-ai-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_blocked_save_says_where_and_why() {
        let folder = Path::new(r"C:\Pictures\CapKit");
        let blocked = save_problem(folder, &ErrorKind::NotFound.into());
        assert!(blocked.contains(r"C:\Pictures\CapKit"));
        assert!(blocked.contains("Ransomware protection"));
        let full = save_problem(folder, &ErrorKind::StorageFull.into());
        assert!(!full.contains("Ransomware"));
    }

    #[test]
    fn only_full_paths_on_a_drive_are_used() {
        assert!(local_path(r"C:\Users\me\shot.png").is_ok());
        assert!(local_path("D:/clips/a.mp4").is_ok());
        for refused in [
            r"\\server\share\shot.png",
            "//server/share/shot.png",
            r"\\?\C:\shot.png",
            r"\\.\pipe\x.png",
            r"C:shot.png",
            r"\shot.png",
            "shot.png",
            r"C:\a\..\b.png",
            r"C:\notes.txt:hidden.png",
            "",
        ] {
            assert!(local_path(refused).is_err(), "{refused}");
        }
    }

    #[test]
    fn describes_media_and_refuses_the_rest() {
        let folder = Folder::new();
        let video = folder.0.join("clip.MP4");
        let text = folder.0.join("secret.txt");
        fs::write(&video, b"video").unwrap();
        fs::write(&text, b"text").unwrap();
        fs::create_dir(folder.0.join("folder.png")).unwrap();
        let media = describe_media(&video.to_string_lossy()).unwrap();
        assert_eq!((media.kind, media.size_bytes), (MediaKind::Video, 5));
        let drawing = folder.0.join("Logo.SVG");
        fs::write(&drawing, b"<svg/>").unwrap();
        let media = describe_media(&drawing.to_string_lossy()).unwrap();
        assert_eq!(media.kind, MediaKind::Image);
        assert!(describe_media(&text.to_string_lossy()).is_err());
        assert!(describe_media(&folder.0.join("folder.png").to_string_lossy()).is_err());
        assert!(describe_media(&folder.0.join("gone.png").to_string_lossy()).is_err());
    }

    #[test]
    fn lists_media_newest_first_without_other_files() {
        let folder = Folder::new();
        fs::create_dir(folder.0.join("Sub")).unwrap();
        fs::write(folder.0.join("private.docx"), b"x").unwrap();
        for (name, age) in [("old.png", 60), ("new.mp4", 0)] {
            let file = File::create(folder.0.join(name)).unwrap();
            file.set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(age))
                .unwrap();
        }
        let listing = list_folder(&folder.0.to_string_lossy()).unwrap();
        let names: Vec<&str> = listing
            .media
            .iter()
            .map(|item| item.name.as_str())
            .collect();
        assert_eq!(names, ["new.mp4", "old.png"]);
        assert_eq!(listing.folders, ["Sub"]);
        assert!(!listing.truncated);
    }

    #[test]
    fn names_are_cleaned() {
        assert_eq!(safe_stem(r"..\..\evil: name?"), "evil name");
        assert_eq!(safe_stem("  "), "CapKit");
        assert_eq!(safe_stem("nul"), "CapKit nul");
        assert_eq!(safe_stem("COM1.tar"), "CapKit COM1.tar");
        assert_eq!(safe_stem("Common"), "Common");
        assert_eq!(safe_stem("Größe 图片"), "Größe 图片");
        assert!(safe_stem(&"a".repeat(400)).len() <= MAX_STEM_CHARS);
    }

    #[test]
    fn a_taken_name_gets_a_number_and_the_old_file_stays() {
        let folder = Folder::new();
        let exports = folder.0.join(EXPORT_FOLDER);
        let png = b"\x89PNG\r\n\x1a\nnew";
        let first = save_image(&exports, "Hero", "png", png).unwrap();
        fs::write(&first, b"mine").unwrap();
        let second = save_image(&exports, "Hero", "png", png).unwrap();
        assert_eq!(second.file_name().unwrap(), "Hero (2).png");
        assert_eq!(fs::read(&first).unwrap(), b"mine");
        assert_eq!(fs::read(&second).unwrap(), png);
        assert!(save_image(&exports, "Hero", "png", b"MZ").is_err());
        assert!(save_image(&exports, "Hero", "exe", png).is_err());
        assert_eq!(fs::read_dir(&exports).unwrap().count(), 2);
    }
}
