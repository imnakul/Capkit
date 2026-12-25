//! Asks the user to allow something, in a Windows dialog the web page cannot draw or press.

use std::{
    ffi::c_void,
    time::{Duration, Instant},
};

use windows::{
    Win32::{
        Foundation::{HWND, LPARAM, S_OK, WPARAM},
        System::LibraryLoader::{GetProcAddress, LoadLibraryW},
        UI::{
            Controls::{
                TASKDIALOG_BUTTON, TASKDIALOG_NOTIFICATIONS, TASKDIALOGCONFIG,
                TDF_ALLOW_DIALOG_CANCELLATION, TDF_CALLBACK_TIMER, TDF_NO_SET_FOREGROUND,
                TDM_CLICK_BUTTON, TDN_CREATED, TDN_TIMER,
            },
            WindowsAndMessaging::{
                HWND_TOPMOST, IDYES, MB_DEFBUTTON2, MB_ICONINFORMATION, MB_TOPMOST, MB_YESNO,
                MessageBoxW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SendMessageW, SetWindowPos,
            },
        },
    },
    core::{BOOL, HRESULT, HSTRING, PCWSTR, s, w},
};

const ALLOW: i32 = 101;
const DENY: i32 = 102;

/// The task dialog is only in version 6 of the common controls, which the app manifest asks for.
/// Looking it up at run time keeps programs without that manifest (the tests) able to start.
type TaskDialogIndirect =
    unsafe extern "system" fn(*const TASKDIALOGCONFIG, *mut i32, *mut i32, *mut BOOL) -> HRESULT;

struct Watch<'a> {
    deadline: Instant,
    wanted: &'a dyn Fn() -> bool,
}

/// Shows the question above other windows without taking the keyboard, and returns whether the
/// user pressed Allow. It closes as "Don't allow" after `patience`, or once `wanted` turns false.
///
/// Blocks: never call it on the main thread.
pub(crate) fn ask(
    question: &str,
    detail: &str,
    patience: Duration,
    wanted: &dyn Fn() -> bool,
) -> bool {
    let question = HSTRING::from(question);
    let detail = HSTRING::from(detail);
    // SAFETY: the library name is a constant, and the export has had this signature since it was
    // introduced in Windows Vista.
    let dialog = unsafe {
        LoadLibraryW(w!("comctl32.dll"))
            .ok()
            .and_then(|library| GetProcAddress(library, s!("TaskDialogIndirect")))
            .map(|entry| {
                std::mem::transmute::<unsafe extern "system" fn() -> isize, TaskDialogIndirect>(
                    entry,
                )
            })
    };
    let Some(dialog) = dialog else {
        let text = HSTRING::from(format!("{question}\n\n{detail}\n\nAllow this?"));
        // SAFETY: both strings outlive the call.
        let answer = unsafe {
            MessageBoxW(
                None,
                &text,
                w!("CapKit"),
                MB_YESNO | MB_ICONINFORMATION | MB_DEFBUTTON2 | MB_TOPMOST,
            )
        };
        return answer == IDYES;
    };

    let watch = Watch {
        deadline: Instant::now() + patience,
        wanted,
    };
    let buttons = [
        TASKDIALOG_BUTTON {
            nButtonID: ALLOW,
            pszButtonText: w!("Allow"),
        },
        TASKDIALOG_BUTTON {
            nButtonID: DENY,
            pszButtonText: w!("Don't allow"),
        },
    ];
    let config = TASKDIALOGCONFIG {
        cbSize: std::mem::size_of::<TASKDIALOGCONFIG>() as u32,
        // Without the keyboard focus, a key the user is typing elsewhere cannot answer.
        dwFlags: TDF_ALLOW_DIALOG_CANCELLATION | TDF_CALLBACK_TIMER | TDF_NO_SET_FOREGROUND,
        pszWindowTitle: w!("CapKit"),
        pszMainInstruction: PCWSTR(question.as_ptr()),
        pszContent: PCWSTR(detail.as_ptr()),
        cButtons: buttons.len() as u32,
        pButtons: buttons.as_ptr(),
        nDefaultButton: DENY,
        pfCallback: Some(watch_dialog),
        lpCallbackData: (&raw const watch) as isize,
        ..Default::default()
    };
    let mut pressed = DENY;
    // SAFETY: the config points at strings, buttons and `watch`, which all outlive this blocking
    // call; the unused outputs may be null.
    let shown = unsafe {
        dialog(
            &config,
            &mut pressed,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    shown.is_ok() && pressed == ALLOW && wanted()
}

unsafe extern "system" fn watch_dialog(
    window: HWND,
    message: TASKDIALOG_NOTIFICATIONS,
    _wparam: WPARAM,
    _lparam: LPARAM,
    data: isize,
) -> HRESULT {
    if message == TDN_CREATED {
        // SAFETY: `window` is the live dialog that sent this message.
        unsafe {
            let _ = SetWindowPos(
                window,
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
            );
        }
    }
    if message == TDN_TIMER {
        // SAFETY: `data` is the `Watch` that `ask` keeps alive while the dialog is open.
        let watch = unsafe { &*(data as *const c_void).cast::<Watch>() };
        if Instant::now() >= watch.deadline || !(watch.wanted)() {
            // SAFETY: as above, the dialog is alive while it sends messages.
            unsafe {
                SendMessageW(
                    window,
                    TDM_CLICK_BUTTON.0 as u32,
                    Some(WPARAM(DENY as usize)),
                    Some(LPARAM(0)),
                );
            }
        }
    }
    S_OK
}
