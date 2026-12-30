//! Copies to the clipboard, and notices pictures other apps put on it.
//!
//! Only one app at a time can have the clipboard open, and every other copy and
//! paste fails meanwhile. So pictures are prepared before it is opened and
//! decoded after it is closed, and a busy clipboard is tried again for a moment.
//!
//! Windows posts a message for every clipboard change (clipboard format
//! listener), so nothing polls. A message-only window on its own thread
//! receives them and exists only while the returned watch is alive.

use std::{
    path::Path,
    sync::{Mutex, PoisonError, mpsc},
    time::{Duration, Instant},
};

use clipboard_win::{Clipboard, ErrorCode, raw};
use image::RgbaImage;
use windows::{
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM, WPARAM},
        System::{
            DataExchange::{
                AddClipboardFormatListener, GetClipboardOwner, GetClipboardSequenceNumber,
                GetOpenClipboardWindow, IsClipboardFormatAvailable, RegisterClipboardFormatW,
                RemoveClipboardFormatListener,
            },
            Threading::{
                GetCurrentProcessId, GetCurrentThreadId, OpenProcess, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
            },
        },
        UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, GetForegroundWindow, GetMessageW,
            GetWindowThreadProcessId, HWND_MESSAGE, MSG, PostThreadMessageW, WINDOW_EX_STYLE,
            WINDOW_STYLE, WM_CLIPBOARDUPDATE, WM_QUIT,
        },
    },
    core::{PWSTR, w},
};

use super::windows_clipboard_picture::{RawPicture, bitmap, png};
use crate::{
    error::SnaphubError,
    platform::{ClipboardWatch, CopiedPictures},
};

const CF_DIB: u32 = 8;
const CF_UNICODETEXT: u32 = 13;
const CF_HDROP: u32 = 15;
const CF_DIBV5: u32 = 17;

/// How long a copy waits for another app to let go of the clipboard.
const BUSY_LIMIT: Duration = Duration::from_secs(1);
const BUSY_PAUSE: Duration = Duration::from_millis(20);

/// The clipboard's sequence number after CapKit's own last copy.
static OWN_COPY: Mutex<u32> = Mutex::new(0);

/// An invisible window to open the clipboard with. Without one, Windows lets any
/// other app that also has none take the clipboard over halfway through a copy.
struct ClipboardWindow(HWND);

impl ClipboardWindow {
    fn new() -> Result<Self, SnaphubError> {
        message_window().map(Self).map_err(SnaphubError::clipboard)
    }
}

impl Drop for ClipboardWindow {
    fn drop(&mut self) {
        // SAFETY: created on this thread; the raw handle keeps the value from moving to another.
        let _ = unsafe { DestroyWindow(self.0) };
    }
}

/// The open clipboard. It closes first, then its window goes.
struct OpenClipboard {
    _clipboard: Clipboard,
    _window: ClipboardWindow,
}

fn message_window() -> windows::core::Result<HWND> {
    // SAFETY: STATIC is a predefined class, and no pointers are passed on.
    unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            w!("STATIC"),
            w!("CapKit clipboard"),
            WINDOW_STYLE::default(),
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            None,
            None,
        )
    }
}

/// Opens the clipboard, trying again for `limit` while another app has it open.
/// It closes when the returned value is dropped. Blocks, so never call it on the main thread.
fn open(limit: Duration) -> Result<OpenClipboard, SnaphubError> {
    let window = ClipboardWindow::new()?;
    let started = Instant::now();
    let mut holder = None;
    loop {
        if let Ok(clipboard) = Clipboard::new_for(window.0.0) {
            return Ok(OpenClipboard {
                _clipboard: clipboard,
                _window: window,
            });
        }
        holder = clipboard_holder().or(holder);
        if started.elapsed() >= limit {
            return Err(SnaphubError::Clipboard(busy_message(holder.as_deref())));
        }
        std::thread::sleep(BUSY_PAUSE);
    }
}

fn busy_message(holder: Option<&str>) -> String {
    match holder {
        Some(name) => format!("{name} is using the clipboard. Close it if this keeps happening."),
        None => "Another app is using the clipboard. If this keeps happening, close apps that read it, such as clipboard managers.".into(),
    }
}

/// The app that has the clipboard open. Windows only knows it when that app
/// opened the clipboard with a window.
fn clipboard_holder() -> Option<String> {
    let mut process = 0;
    // SAFETY: queries a window and its owner; `process` outlives the call.
    unsafe { GetWindowThreadProcessId(GetOpenClipboardWindow().ok()?, Some(&raw mut process)) };
    let path = process_path(process)?;
    Some(Path::new(&path).file_stem()?.to_string_lossy().into_owned())
}

/// Every copy CapKit makes goes through here, so the pile never collects one.
/// `write` runs with the clipboard open, so it must only hand over finished data.
fn own_copy(write: impl FnOnce() -> Result<(), ErrorCode>) -> Result<(), SnaphubError> {
    let clipboard = open(BUSY_LIMIT)?;
    // Held until the copy is counted: a change message that arrives early waits here.
    let mut own = OWN_COPY.lock().unwrap_or_else(PoisonError::into_inner);
    let result = raw::empty().and_then(|()| write());
    drop(clipboard);
    // SAFETY: reads a counter; no arguments.
    *own = unsafe { GetClipboardSequenceNumber() };
    result.map_err(SnaphubError::clipboard)
}

fn png_format() -> Result<u32, SnaphubError> {
    clipboard_win::register_format("PNG")
        .map(u32::from)
        .ok_or_else(|| SnaphubError::Clipboard("Windows has no room for the PNG format".into()))
}

pub(crate) fn copy_picture(image: &RgbaImage) -> Result<(), SnaphubError> {
    let format = png_format()?;
    let png = png(image)?;
    let bitmap = bitmap(image)?;
    own_copy(|| {
        // PNG first: some apps take the first form they find, and it pastes best.
        raw::set_without_clear(format, &png)?;
        raw::set_without_clear(CF_DIBV5, &bitmap)
    })
}

pub(crate) fn copy_text(text: &str) -> Result<(), SnaphubError> {
    own_copy(|| raw::set_string(text))
}

/// Puts the files themselves on the clipboard, in this order.
pub(crate) fn copy_files<P: AsRef<Path>>(paths: &[P]) -> Result<(), SnaphubError> {
    let paths = paths
        .iter()
        .map(|path| {
            let path = dunce::canonicalize(path).map_err(SnaphubError::clipboard)?;
            path.to_str().map(str::to_owned).ok_or_else(|| {
                SnaphubError::Clipboard(format!("{} can't be copied", path.display()))
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    own_copy(|| raw::set_file_list(&paths))
}

pub(crate) fn read_pictures() -> Result<CopiedPictures, SnaphubError> {
    let format = png_format()?;
    let clipboard = open(BUSY_LIMIT)?;
    // Files first: Explorer's list names every image, a picture beside it only one.
    let mut files = Vec::new();
    if raw::is_format_avail(CF_HDROP)
        && raw::get_file_list_path(&mut files).is_ok()
        && !files.is_empty()
    {
        return Ok(CopiedPictures::Files(files));
    }
    let mut bytes = Vec::new();
    let picture = if raw::is_format_avail(format) {
        raw::get_vec(format, &mut bytes).map(|_| RawPicture::Png(bytes))
    } else {
        raw::get_vec(CF_DIBV5, &mut bytes).map(|_| RawPicture::Bitmap(bytes))
    };
    drop(clipboard);
    picture
        .map_err(SnaphubError::clipboard)?
        .decode()
        .map(CopiedPictures::Picture)
}

/// What the clipboard holds, as far as deciding about it needs.
#[derive(Debug, Clone, Copy, Default)]
struct ClipboardFacts {
    picture: bool,
    /// Files copied in File Explorer. Whether they are images is checked when they are read.
    files: bool,
    text: bool,
    private: bool,
    own: bool,
}

impl ClipboardFacts {
    /// Text beside a picture means the picture is only a rendering, like spreadsheet cells.
    fn may_be_copied_picture(self) -> bool {
        ((self.picture && !self.text) || self.files) && !self.private && !self.own
    }

    fn read() -> Self {
        let own_sequence = *OWN_COPY.lock().unwrap_or_else(PoisonError::into_inner);
        // SAFETY: these calls only query clipboard state and don't open it.
        unsafe {
            let has = |format: u32| IsClipboardFormatAvailable(format).is_ok();
            let private =
                RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing"));
            Self {
                picture: has(CF_DIB) || has(CF_DIBV5),
                files: has(CF_HDROP),
                text: has(CF_UNICODETEXT),
                private: private != 0 && has(private),
                own: GetClipboardSequenceNumber() == own_sequence || copied_by_own_page(),
            }
        }
    }
}

/// Studio copies through the page, so the clipboard's owner is the WebView's
/// process. It only counts as CapKit's when a CapKit window is in front.
fn copied_by_own_page() -> bool {
    // SAFETY: queries window owners; both process ids outlive their calls.
    unsafe {
        let mut front = 0;
        GetWindowThreadProcessId(GetForegroundWindow(), Some(&raw mut front));
        if front != GetCurrentProcessId() {
            return false;
        }
        let Ok(owner) = GetClipboardOwner() else {
            return false;
        };
        let mut owner_process = 0;
        GetWindowThreadProcessId(owner, Some(&raw mut owner_process));
        process_path(owner_process)
            .is_some_and(|path| path.to_ascii_lowercase().ends_with("msedgewebview2.exe"))
    }
}

fn process_path(id: u32) -> Option<String> {
    let mut buffer = [0_u16; 512];
    let mut length = 512;
    // SAFETY: the handle is closed below, and the buffer outlives the call with its length passed.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id).ok()?;
        let named = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &raw mut length,
        );
        let _ = CloseHandle(process);
        named.ok()?;
    }
    buffer.get(..length as usize).map(String::from_utf16_lossy)
}

struct WindowsClipboardWatch {
    thread_id: u32,
    worker: Option<std::thread::JoinHandle<()>>,
}

impl ClipboardWatch for WindowsClipboardWatch {}

impl Drop for WindowsClipboardWatch {
    fn drop(&mut self) {
        // SAFETY: posts to the watch's own thread, which is alive until joined below.
        let posted =
            unsafe { PostThreadMessageW(self.thread_id, WM_QUIT, WPARAM(0), LPARAM(0)) }.is_ok();
        if posted && let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

/// Calls `on_picture` for each picture, or list of files, another app copies, until the watch is dropped.
pub(crate) fn watch_pictures(
    on_picture: Box<dyn Fn() + Send>,
) -> Result<Box<dyn ClipboardWatch>, SnaphubError> {
    let (started, start) = mpsc::channel::<Result<u32, String>>();
    let worker = std::thread::Builder::new()
        .name("capkit-clipboard".into())
        .spawn(move || listen(&started, &on_picture))
        .map_err(SnaphubError::clipboard)?;
    let thread_id = start
        .recv()
        .map_err(SnaphubError::clipboard)?
        .map_err(SnaphubError::Clipboard)?;
    Ok(Box::new(WindowsClipboardWatch {
        thread_id,
        worker: Some(worker),
    }))
}

fn listen(started: &mpsc::Sender<Result<u32, String>>, on_picture: &(dyn Fn() + Send)) {
    // SAFETY: the window is created, used and destroyed on this thread,
    // and `message` outlives each call.
    unsafe {
        let window = match message_window() {
            Ok(window) => window,
            Err(error) => {
                let _ = started.send(Err(error.to_string()));
                return;
            }
        };
        if let Err(error) = AddClipboardFormatListener(window) {
            let _ = started.send(Err(error.to_string()));
            let _ = DestroyWindow(window);
            return;
        }
        let _ = started.send(Ok(GetCurrentThreadId()));
        let mut message = MSG::default();
        // 0 is WM_QUIT and -1 an error; both end the watch.
        while GetMessageW(&raw mut message, None, 0, 0).0 > 0 {
            if message.message == WM_CLIPBOARDUPDATE
                && ClipboardFacts::read().may_be_copied_picture()
            {
                on_picture();
            }
        }
        let _ = RemoveClipboardFormatListener(window);
        let _ = DestroyWindow(window);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PICTURE: ClipboardFacts = ClipboardFacts {
        picture: true,
        files: false,
        text: false,
        private: false,
        own: false,
    };

    #[test]
    fn a_picture_from_another_app_counts() {
        assert!(PICTURE.may_be_copied_picture());
        assert!(!ClipboardFacts::default().may_be_copied_picture());
    }

    #[test]
    fn copied_files_count_unless_capkit_copied_them() {
        let files = ClipboardFacts {
            files: true,
            ..ClipboardFacts::default()
        };
        assert!(files.may_be_copied_picture());
        assert!(!ClipboardFacts { own: true, ..files }.may_be_copied_picture());
    }

    #[test]
    fn cells_private_content_and_own_copies_do_not_count() {
        for facts in [
            ClipboardFacts {
                text: true,
                ..PICTURE
            },
            ClipboardFacts {
                private: true,
                ..PICTURE
            },
            ClipboardFacts {
                own: true,
                ..PICTURE
            },
        ] {
            assert!(!facts.may_be_copied_picture(), "{facts:?}");
        }
    }

    #[test]
    fn a_busy_clipboard_names_the_app_when_windows_knows_it() {
        assert!(busy_message(Some("Notes")).starts_with("Notes is using the clipboard."));
        assert!(busy_message(None).starts_with("Another app is using the clipboard."));
    }

    #[test]
    fn a_process_is_known_by_its_file() {
        let path = process_path(std::process::id()).expect("own path");
        assert!(path.to_ascii_lowercase().ends_with(".exe"), "{path}");
        assert_eq!(process_path(0), None);
    }

    /// The tests below replace what is on the clipboard, so they are ignored and take turns.
    static REAL_CLIPBOARD: Mutex<()> = Mutex::new(());

    /// A screenshot-sized picture: flat areas with some detail.
    fn screenshot() -> RgbaImage {
        RgbaImage::from_fn(2560, 1440, |x, y| {
            let detail = if y % 24 < 12 {
                ((x * 7) ^ (y * 13)) as u8
            } else {
                240
            };
            image::Rgba([detail, 240, (x / 10) as u8, 255])
        })
    }

    #[test]
    #[ignore = "replaces what is on the clipboard"]
    fn copies_can_be_read_back_from_several_threads() {
        let _real = REAL_CLIPBOARD
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let image = screenshot();
        copy_picture(&image).expect("picture copies");
        assert!(ClipboardFacts::read().own);
        // Not assert_eq, which would print millions of pixels.
        assert!(matches!(read_pictures(), Ok(CopiedPictures::Picture(copied)) if copied == image));
        std::thread::scope(|threads| {
            for _ in 0..2 {
                threads.spawn(|| {
                    for _ in 0..2 {
                        copy_picture(&image).expect("picture copies");
                        read_pictures().expect("picture reads");
                    }
                });
            }
        });

        copy_text("CapKit").expect("text copies");
        let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        copy_files(&[&file]).expect("file copies");
        let facts = ClipboardFacts::read();
        assert!(facts.files && !facts.text && !facts.picture, "{facts:?}");
        assert!(matches!(
            read_pictures(),
            Ok(CopiedPictures::Files(files)) if files.len() == 1 && files[0].ends_with("Cargo.toml")
        ));
    }

    /// Another app that has the clipboard open for `time`. Returns once it is open.
    fn busy_app(time: Duration) -> std::process::Child {
        use std::io::{BufRead, BufReader};

        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; \
             $u = Add-Type -PassThru -Name U -Namespace T -MemberDefinition \
             '[DllImport(\"user32.dll\")] public static extern bool OpenClipboard(IntPtr h);'; \
             $f = New-Object Windows.Forms.Form; $u::OpenClipboard($f.Handle); \
             Start-Sleep -Milliseconds {}",
            time.as_millis()
        );
        let mut app = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", &script])
            .stdout(std::process::Stdio::piped())
            .spawn()
            .expect("app starts");
        let mut line = String::new();
        BufReader::new(app.stdout.take().expect("output"))
            .read_line(&mut line)
            .expect("app reports");
        assert_eq!(line.trim(), "True");
        app
    }

    #[test]
    #[ignore = "replaces what is on the clipboard"]
    fn a_busy_clipboard_is_waited_for_then_reported() {
        let _real = REAL_CLIPBOARD
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let mut app = busy_app(Duration::from_millis(400));
        copy_text("waited").expect("copies once the clipboard is free");
        app.wait().expect("app ends");

        let mut app = busy_app(Duration::from_secs(5));
        let started = Instant::now();
        let error = copy_text("refused").expect_err("clipboard is busy");
        let waited = started.elapsed();
        app.kill().expect("app ends");
        app.wait().expect("app ends");
        assert!(
            error
                .to_string()
                .contains("powershell is using the clipboard"),
            "{error}"
        );
        assert!((1000..1500).contains(&waited.as_millis()), "{waited:?}");
    }

    #[test]
    fn a_watch_starts_and_stops() {
        let watch = watch_pictures(Box::new(|| {})).expect("watch starts");
        drop(watch);
    }
}
