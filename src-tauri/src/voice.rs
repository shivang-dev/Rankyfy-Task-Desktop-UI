//! Reads alerts out loud on Linux, whose web view has no voice. It asks the
//! system's speech service, which Ubuntu and Fedora desktops have. The page
//! speaks by itself on Windows and macOS.

use std::process::{Command, Stdio};

const PROGRAM: &str = "spd-say";

/// Runs the program without waiting for the words to be spoken.
fn run(args: &[&str]) -> bool {
    let quiet = Command::new(PROGRAM).args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
    quiet.is_ok_and(|status| status.success())
}

#[tauri::command]
pub async fn can_speak() -> bool {
    cfg!(target_os = "linux") && run(&["--version"])
}

#[tauri::command]
pub async fn speak(text: String) {
    if cfg!(target_os = "linux") {
        run(&["--cancel"]);
        // After `--`, a title that starts with a dash is still only text.
        run(&["--", &text]);
    }
}
