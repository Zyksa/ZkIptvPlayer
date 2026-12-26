//! Window controls. Asynchronous, so that they never wait on the main thread.

use crate::error::CommandError;
use crate::journal;
use tauri::{Manager, Runtime, Window};

fn failed(error: tauri::Error) -> CommandError {
    journal::write("window", &error.to_string());
    CommandError::new("unknown")
}

#[tauri::command]
pub async fn window_minimize(window: Window) -> Result<(), CommandError> {
    window.minimize().map_err(failed)
}

#[tauri::command]
pub async fn window_toggle_maximize(window: Window) -> Result<(), CommandError> {
    if window.is_maximized().map_err(failed)? {
        window.unmaximize().map_err(failed)
    } else {
        window.maximize().map_err(failed)
    }
}

/// Sends the usual close request, so that the interface can save its state first.
#[tauri::command]
pub async fn window_close(window: Window) -> Result<(), CommandError> {
    window.close().map_err(failed)
}

#[tauri::command]
pub async fn window_set_fullscreen(window: Window, value: bool) -> Result<(), CommandError> {
    window.set_fullscreen(value).map_err(failed)
}

#[tauri::command]
pub async fn window_is_fullscreen(window: Window) -> Result<bool, CommandError> {
    window.is_fullscreen().map_err(failed)
}

/// Called when the user starts the app a second time.
pub fn show<R: Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let shown = window
            .unminimize()
            .and_then(|()| window.show())
            .and_then(|()| window.set_focus());
        if let Err(error) = shown {
            failed(error);
        }
    }
}
