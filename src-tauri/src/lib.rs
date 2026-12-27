mod error;
mod external;
mod ffmpeg;
mod hls;
mod http_client;
mod journal;
mod provider;
mod proxy;
mod session;
mod stream_url;
#[cfg(test)]
mod test_support;
mod window;

use ffmpeg::install::FfmpegManager;
use session::Player;
use std::time::Duration;
use tauri::{Manager, RunEvent};

/// Origin of the pages shown in the window, as sent in the `Origin` header.
fn window_origin(config: &tauri::Config, development: bool) -> String {
    let server = config.build.dev_url.as_ref().filter(|_| development);
    match server {
        Some(url) => url.origin().ascii_serialization(),
        None if cfg!(windows) => {
            let secure = config
                .app
                .windows
                .first()
                .is_some_and(|window| window.use_https_scheme);
            let scheme = if secure { "https" } else { "http" };
            format!("{scheme}://tauri.localhost")
        }
        None => "tauri://localhost".to_owned(),
    }
}

pub fn run() {
    let context = tauri::generate_context!();
    let player = Player::new(window_origin(context.config(), tauri::is_dev()));
    let app = tauri::Builder::default()
        // First, so that a second launch stops before doing anything else.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            window::show(app);
        }))
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(player)
        .manage(FfmpegManager::new())
        .setup(|app| {
            journal::start(&app.path().app_log_dir()?);
            external::remove_playlists();
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                handle.state::<FfmpegManager>().replace_outdated().await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            session::open_stream,
            session::stream_status,
            session::close_stream,
            provider::fetch_provider,
            external::open_in_vlc,
            external::open_external_url,
            ffmpeg::install::get_ffmpeg_status,
            ffmpeg::install::ensure_ffmpeg,
            window::window_minimize,
            window::window_toggle_maximize,
            window::window_close,
            window::window_set_fullscreen,
            window::window_is_fullscreen,
        ])
        .build(context)
        .expect("error while building tauri application");
    app.run(|app, event| {
        if matches!(event, RunEvent::Exit) {
            // Otherwise FFmpeg would outlive the window for a few seconds.
            let player = app.state::<Player>();
            tauri::async_runtime::block_on(async {
                let _ = tokio::time::timeout(Duration::from_secs(2), player.close_current()).await;
            });
            // The app can be opened again during the wait.
            tauri_plugin_single_instance::destroy(app);
            external::wait_for_vlc();
            external::remove_playlists();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::window_origin;

    #[test]
    fn window_origin_follows_the_configuration() {
        let config: tauri::Config = serde_json::from_str(
            r#"{"identifier":"a.b","build":{"devUrl":"http://localhost:1420/x"},"app":{"windows":[{}]}}"#,
        )
        .unwrap();
        assert_eq!(window_origin(&config, true), "http://localhost:1420");
        let packaged = if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        };
        assert_eq!(window_origin(&config, false), packaged);
    }
}
