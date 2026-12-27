//! Opens addresses outside the app.

use crate::error::CommandError;
use crate::ffmpeg::locate::{find_in_path, hidden_command};
use crate::journal;
use crate::stream_url::{StreamUrl, VlcUrl};
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};

/// Time left to VLC to read its playlist, even when an antivirus slows it down.
const PLAYLIST_LIFETIME: Duration = Duration::from_secs(30);
/// How long VLC may take to start and read its file.
const READING_TIME: Duration = Duration::from_secs(8);
static LAST_LAUNCH: Mutex<Option<Instant>> = Mutex::new(None);

/// Text of a value for the whole computer, in the 64-bit view, then in the 32-bit one.
#[cfg(windows)]
fn registry_texts(key: &'static str, name: &'static str) -> impl Iterator<Item = String> {
    [64, 32].into_iter().filter_map(move |view| {
        let mut options = windows_registry::LOCAL_MACHINE.options();
        options.read();
        match view {
            64 => options.wow64_64(),
            _ => options.wow64_32(),
        };
        options.open(key).ok()?.get_string(name).ok()
    })
}

fn find_vlc() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        let registered = registry_texts(r"SOFTWARE\VideoLAN\VLC", "InstallDir").map(PathBuf::from);
        let usual = ["ProgramFiles", "ProgramFiles(x86)"]
            .into_iter()
            .filter_map(std::env::var_os)
            .map(|root| Path::new(&root).join(r"VideoLAN\VLC"));
        let program = registered
            .chain(usual)
            .filter(|folder| folder.is_absolute())
            .map(|folder| folder.join("vlc.exe"))
            .find(|path| path.is_file());
        if program.is_some() {
            return program;
        }
    }
    find_in_path("vlc")
}

fn playlist_folder() -> Option<PathBuf> {
    dirs::data_local_dir().map(|root| root.join("com.zkplayer.desktop").join("vlc"))
}

/// For the start and the end of the app, when a file did not reach the end of its lifetime.
/// The most recent ones stay: another window of the app may have just given them to VLC.
pub fn remove_playlists() {
    let files = playlist_folder().and_then(|folder| fs::read_dir(folder).ok());
    for file in files.into_iter().flatten().flatten() {
        let age = file.metadata().and_then(|data| data.modified()).ok();
        let is_recent = age
            .and_then(|at| at.elapsed().ok())
            .is_some_and(|age| age < READING_TIME);
        if !is_recent {
            let _ = fs::remove_file(file.path());
        }
    }
}

/// The app is closing: what was just opened in VLC still has to be read.
pub fn wait_for_vlc() {
    let launched = LAST_LAUNCH.lock().ok().and_then(|last| *last);
    if let Some(launched) = launched {
        std::thread::sleep(READING_TIME.saturating_sub(launched.elapsed()));
    }
}

/// The address holds the password of the account, and any program of the session
/// can read a command line: VLC receives it in a file.
fn write_playlist(folder: &Path, url: &VlcUrl, start_at: f64) -> io::Result<PathBuf> {
    let mut text = String::from("#EXTM3U\n");
    if start_at.is_finite() && start_at >= 1.0 {
        text.push_str(&format!("#EXTVLCOPT:start-time={}\n", start_at.floor()));
    }
    text.push_str(url.as_str());
    text.push('\n');

    fs::create_dir_all(folder)?;
    let name = UNIX_EPOCH.elapsed().map_err(io::Error::other)?.as_nanos();
    let path = folder.join(format!("{name}.m3u"));
    let mut options = File::options();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(&path)?.write_all(text.as_bytes())?;
    Ok(path)
}

/// Starts a program and forgets it.
fn launch(mut command: std::process::Command) -> std::io::Result<()> {
    let child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    // Elsewhere than on Windows, a program nobody waits for stays as a zombie.
    #[cfg(unix)]
    {
        let mut child = child;
        std::thread::spawn(move || child.wait());
    }
    #[cfg(not(unix))]
    drop(child);
    Ok(())
}

#[tauri::command]
pub async fn open_in_vlc(url: String, start_at: f64) -> Result<(), CommandError> {
    let url = VlcUrl::parse(&url)?;
    let program = find_vlc().ok_or(CommandError::new("vlc_not_found"))?;
    let folder = playlist_folder().ok_or(CommandError::new("vlc_failed"))?;
    let failed = |error: io::Error| {
        journal::write("vlc", &format!("cannot start: {error}"));
        CommandError::new("vlc_failed")
    };
    let playlist = write_playlist(&folder, &url, start_at).map_err(failed)?;
    let mut command = hidden_command(program);
    command.arg(&playlist);
    let result = launch(command).map_err(failed);
    if let (Ok(()), Ok(mut last)) = (&result, LAST_LAUNCH.lock()) {
        *last = Some(Instant::now());
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PLAYLIST_LIFETIME).await;
        let _ = tokio::fs::remove_file(playlist).await;
    });
    result
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), CommandError> {
    let url = StreamUrl::parse(&url)?;
    #[cfg(windows)]
    let mut command = {
        let mut command = hidden_command("rundll32.exe");
        command.arg("url.dll,FileProtocolHandler");
        command
    };
    #[cfg(not(windows))]
    let mut command = hidden_command("xdg-open");
    command.arg(url.as_url().as_str());
    launch(command).map_err(|error| {
        journal::write("browser", &format!("cannot start: {error}"));
        CommandError::new("unknown")
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::temp_folder;

    #[test]
    fn vlc_receives_one_address_and_a_start_time() {
        let folder = temp_folder("playlist");
        let read = |start| {
            let url = VlcUrl::parse("http://a.test/a.mp4?x=1&calc.exe&y=2").unwrap();
            let path = write_playlist(&folder.join("vlc"), &url, start).unwrap();
            assert_eq!(path.extension(), Some("m3u".as_ref()));
            fs::read_to_string(path).unwrap()
        };
        assert_eq!(
            read(754.6),
            "#EXTM3U\n#EXTVLCOPT:start-time=754\nhttp://a.test/a.mp4?x=1&calc.exe&y=2\n"
        );
        for start in [0.0, -5.0, f64::NAN, f64::INFINITY] {
            assert_eq!(
                read(start),
                "#EXTM3U\nhttp://a.test/a.mp4?x=1&calc.exe&y=2\n"
            );
        }
    }

    /// The names of the Japanese eras are in the registry of every Windows.
    #[cfg(windows)]
    #[test]
    fn reads_both_views_of_the_registry_in_any_alphabet() {
        let eras = r"SYSTEM\CurrentControlSet\Control\Nls\Calendars\Japanese\Eras";
        let found: Vec<_> = registry_texts(eras, "1868 01 01").collect();
        assert_eq!(found, ["明治_明_Meiji_M"; 2]);
        assert_eq!(registry_texts(r"SOFTWARE\ZkPlayer\Missing", "x").count(), 0);
    }

    #[tokio::test]
    async fn dangerous_addresses_never_reach_a_program() {
        for url in [
            r"\\hote\x.exe",
            r"C:\x.exe",
            "file:///C:/x.exe",
            "--extraintf=http",
        ] {
            let refused = Err(CommandError::new("invalid_url"));
            assert_eq!(open_in_vlc(url.to_owned(), 0.0).await, refused, "{url}");
            assert_eq!(open_external_url(url.to_owned()).await, refused, "{url}");
        }
    }
}
