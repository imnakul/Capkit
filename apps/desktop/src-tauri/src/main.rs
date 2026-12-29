#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // An AI app starts CapKit this way to talk to the one that is already open.
    if std::env::args_os()
        .nth(1)
        .is_some_and(|argument| argument == "--mcp")
    {
        capkit_desktop_lib::run_mcp();
    }
    capkit_desktop_lib::run();
}
