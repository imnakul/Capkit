//! Placing and moving a small floating window without giving it focus.

use std::ffi::c_void;

use windows::Win32::{
    Foundation::{HWND, RECT},
    Graphics::Dwm::{
        DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmFlush, DwmSetWindowAttribute,
    },
    UI::WindowsAndMessaging::{
        GetWindowRect, HWND_TOPMOST, SPI_GETCLIENTAREAANIMATION, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
        SetWindowPos, SystemParametersInfoW,
    },
};

/// Asks Windows 11 to round the window, which also clips the blur behind it.
/// Windows 10 ignores it and keeps square corners.
pub(crate) fn round_corners(hwnd: *mut c_void) {
    let preference = DWMWCP_ROUND;
    // SAFETY: `preference` outlives the call and its exact size is passed.
    let _ = unsafe {
        DwmSetWindowAttribute(
            HWND(hwnd),
            DWMWA_WINDOW_CORNER_PREFERENCE,
            (&raw const preference).cast::<c_void>(),
            size_of_val(&preference) as u32,
        )
    };
}

/// Shows the window above other windows; the app being used keeps focus.
pub(crate) fn show_without_focus(hwnd: isize) -> bool {
    // SAFETY: only changes the state of a live window owned by this process.
    unsafe {
        SetWindowPos(
            HWND(hwnd as *mut c_void),
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        )
    }
    .is_ok()
}

pub(crate) fn move_to(hwnd: isize, x: i32, y: i32) -> bool {
    // SAFETY: as above. A destroyed window makes the call fail, which ends the movement.
    unsafe {
        SetWindowPos(
            HWND(hwnd as *mut c_void),
            None,
            x,
            y,
            0,
            0,
            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
        )
    }
    .is_ok()
}

pub(crate) fn position(hwnd: isize) -> Option<(i32, i32)> {
    let mut rect = RECT::default();
    // SAFETY: `rect` outlives the call.
    unsafe { GetWindowRect(HWND(hwnd as *mut c_void), &raw mut rect) }.ok()?;
    Some((rect.left, rect.top))
}

/// The same Windows setting ("Animation effects") that pages see as reduced motion.
pub(crate) fn animations_enabled() -> bool {
    let mut enabled = windows::core::BOOL(1);
    // SAFETY: this query writes one BOOL, and `enabled` outlives the call.
    let _ = unsafe {
        SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            Some((&raw mut enabled).cast::<c_void>()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
    };
    enabled.as_bool()
}

/// Waits until the screen has drawn the current frame.
pub(crate) fn wait_for_frame() {
    // SAFETY: no arguments; blocks this thread for at most one frame.
    if unsafe { DwmFlush() }.is_err() {
        std::thread::sleep(std::time::Duration::from_millis(8));
    }
}
