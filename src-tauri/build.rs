/// Declaring the commands makes Tauri refuse those a capability does not allow.
const COMMANDS: &[&str] = &[
    "open_stream",
    "stream_status",
    "close_stream",
    "fetch_provider",
    "open_in_vlc",
    "open_external_url",
    "get_ffmpeg_status",
    "ensure_ffmpeg",
    "window_minimize",
    "window_toggle_maximize",
    "window_close",
    "window_set_fullscreen",
    "window_is_fullscreen",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    let attributes = tauri_build::Attributes::new().app_manifest(manifest);
    if let Err(error) = tauri_build::try_build(attributes) {
        panic!("{error:#}");
    }
}
