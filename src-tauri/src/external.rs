//! Opens addresses outside the app.

use crate::error::CommandError;
use crate::ffmpeg::locate::{find_in_path, hidden_command};
use crate::journal;
use crate::stream_url::{StreamUrl, VlcUrl};
use std::path::PathBuf;
use std::process::Stdio;

fn find_vlc() -> Option<PathBuf> {
    #[cfg(windows)]
    for variable in ["ProgramFiles", "ProgramFiles(x86)"] {
        let program = std::env::var_os(variable)
            .map(|folder| PathBuf::from(folder).join(r"VideoLAN\VLC\vlc.exe"))
            .filter(|path| path.is_file());
        if program.is_some() {
            return program;
        }
    }
    find_in_path("vlc")
}

fn vlc_arguments(url: &VlcUrl, start_at: f64) -> Vec<String> {
    let mut arguments = Vec::with_capacity(2);
    if start_at.is_finite() && start_at >= 1.0 {
        arguments.push(format!("--start-time={start_at:.0}"));
    }
    // Cannot be read as an option: it starts with a known scheme.
    arguments.push(url.as_str().to_owned());
    arguments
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
    let mut command = hidden_command(program);
    command.args(vlc_arguments(&url, start_at));
    launch(command).map_err(|error| {
        journal::write("vlc", &format!("cannot start: {error}"));
        CommandError::new("vlc_failed")
    })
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

    #[test]
    fn vlc_receives_one_address_and_a_start_time() {
        let url = VlcUrl::parse("http://a.test/a.mp4?x=1&calc.exe&y=2").unwrap();
        assert_eq!(
            vlc_arguments(&url, 754.6),
            ["--start-time=755", "http://a.test/a.mp4?x=1&calc.exe&y=2"]
        );
        for start in [0.0, -5.0, f64::NAN, f64::INFINITY] {
            assert_eq!(vlc_arguments(&url, start).len(), 1, "{start}");
        }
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
