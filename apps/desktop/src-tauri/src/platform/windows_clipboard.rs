//! Notices pictures other apps put on the clipboard.
//!
//! Windows posts a message for every clipboard change (clipboard format
//! listener), so nothing polls. A message-only window on its own thread
//! receives them and exists only while the returned watch is alive.

use std::sync::{Mutex, PoisonError, mpsc};

use windows::{
    Win32::{
        Foundation::{CloseHandle, LPARAM, WPARAM},
        System::{
            DataExchange::{
                AddClipboardFormatListener, GetClipboardOwner, GetClipboardSequenceNumber,
                IsClipboardFormatAvailable, RegisterClipboardFormatW,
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

use crate::{error::SnaphubError, platform::ClipboardWatch};

const CF_DIB: u32 = 8;
const CF_UNICODETEXT: u32 = 13;
const CF_HDROP: u32 = 15;
const CF_DIBV5: u32 = 17;

/// The clipboard's sequence number after CapKit's own last copy.
static OWN_COPY: Mutex<u32> = Mutex::new(0);

/// Runs `copy` and remembers its result as CapKit's own, so the watch skips it.
/// The lock is held throughout: a change message that arrives early waits here.
pub(crate) fn as_own_copy<T>(copy: impl FnOnce() -> T) -> T {
    let mut own = OWN_COPY.lock().unwrap_or_else(PoisonError::into_inner);
    let result = copy();
    // SAFETY: reads a counter; no arguments.
    *own = unsafe { GetClipboardSequenceNumber() };
    result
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
    // SAFETY: queries window owners; the process handle is closed below, and the
    // buffer outlives the call with its length passed.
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
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, owner_process)
        else {
            return false;
        };
        let mut buffer = [0_u16; 512];
        let mut length = 512;
        let named = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(buffer.as_mut_ptr()),
            &raw mut length,
        );
        let _ = CloseHandle(process);
        named.is_ok()
            && buffer
                .get(..length as usize)
                .map(String::from_utf16_lossy)
                .is_some_and(|name| name.to_ascii_lowercase().ends_with("msedgewebview2.exe"))
    }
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
    // SAFETY: the window is created, used and destroyed on this thread. STATIC is a
    // predefined class, and `message` outlives each call.
    unsafe {
        let window = CreateWindowExW(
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
        );
        let window = match window {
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
    fn a_watch_starts_and_stops() {
        let watch = watch_pictures(Box::new(|| {})).expect("watch starts");
        drop(watch);
    }
}
