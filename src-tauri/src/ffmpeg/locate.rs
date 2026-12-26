//! Finds a usable FFmpeg. Every function here blocks: call them off the async threads.

use super::install::VERSION;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Stdio;

/// `-reconnect_on_network_error` appeared in 4.4. An older FFmpeg refuses to start.
const OLDEST_SUPPORTED: (u32, u32) = (4, 4);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ffmpeg {
    pub path: PathBuf,
    pub version: String,
    /// Installed by a previous release of the app, waiting to be replaced.
    pub outdated: bool,
}

pub fn executable_name(base: &str) -> String {
    format!("{base}{}", std::env::consts::EXE_SUFFIX)
}

/// Starts programs without flashing a console window.
pub fn hidden_command(program: impl AsRef<OsStr>) -> std::process::Command {
    #[allow(unused_mut)]
    let mut command = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

/// Looks a program up in the `PATH`. Relative entries are skipped: they would
/// run whatever sits in the current folder.
pub fn find_in_path(program: &str) -> Option<PathBuf> {
    let name = executable_name(program);
    std::env::split_paths(&std::env::var_os("PATH")?)
        .filter(|folder| folder.is_absolute())
        .map(|folder| folder.join(&name))
        .find(|path| path.is_file())
}

/// Looks for FFmpeg where archives and package managers put it.
fn find_in_folder(folder: &Path) -> Option<PathBuf> {
    let name = executable_name("ffmpeg");
    let direct = |folder: &Path| {
        [folder.join(&name), folder.join("bin").join(&name)]
            .into_iter()
            .find(|path| path.is_file())
    };
    direct(folder).or_else(|| {
        std::fs::read_dir(folder)
            .ok()?
            .flatten()
            .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
            .find_map(|entry| direct(&entry.path()))
    })
}

/// `C:\ffmpeg` is left out on purpose: any Windows account can create it.
#[cfg(windows)]
fn system_folders() -> Vec<PathBuf> {
    let mut folders: Vec<PathBuf> = std::env::var_os("ProgramFiles")
        .map(|folder| Path::new(&folder).join("ffmpeg"))
        .into_iter()
        .collect();
    let packages = dirs::data_local_dir().map(|folder| folder.join("Microsoft/WinGet/Packages"));
    if let Some(entries) = packages.and_then(|folder| std::fs::read_dir(folder).ok()) {
        folders.extend(
            entries
                .flatten()
                .filter(|entry| {
                    let name = entry.file_name().to_string_lossy().to_lowercase();
                    name.contains("ffmpeg")
                })
                .map(|entry| entry.path()),
        );
    }
    folders
}

#[cfg(not(windows))]
fn system_folders() -> Vec<PathBuf> {
    vec![PathBuf::from("/usr"), PathBuf::from("/usr/local")]
}

/// `ffmpeg version 9.1-essentials_build-www.gyan.dev Copyright…` gives `9.1`.
/// Nightly builds have no number and are returned as printed.
fn parse_version(output: &str) -> Option<String> {
    let full = output
        .lines()
        .next()?
        .strip_prefix("ffmpeg version ")?
        .split(' ')
        .next()?;
    let number = full
        .trim_start_matches('n')
        .split(|c: char| !c.is_ascii_digit() && c != '.')
        .next()
        .filter(|number| number.contains('.'));
    Some(number.unwrap_or(full).to_owned())
}

fn is_supported(version: &str) -> bool {
    let mut numbers = version.split('.').map(|part| part.parse::<u32>().ok());
    match (numbers.next().flatten(), numbers.next().flatten()) {
        (Some(major), Some(minor)) => (major, minor) >= OLDEST_SUPPORTED,
        _ => true,
    }
}

/// Runs the program to make sure it works and to read its version.
pub fn check(path: &Path) -> Option<Ffmpeg> {
    let output = hidden_command(path)
        .arg("-version")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let version = parse_version(&String::from_utf8_lossy(&output.stdout))?;
    is_supported(&version).then(|| Ffmpeg {
        path: path.to_owned(),
        version,
        outdated: false,
    })
}

/// Our pinned copy first, then the user's own, then a copy left by an older release.
pub fn find(app_folder: Option<&Path>) -> Option<Ffmpeg> {
    let pinned = app_folder.map(|folder| folder.join(VERSION).join(executable_name("ffmpeg")));
    pinned
        .filter(|path| path.is_file())
        .and_then(|path| check(&path))
        .or_else(|| find_in_path("ffmpeg").and_then(|path| check(&path)))
        .or_else(|| {
            system_folders()
                .iter()
                .filter_map(|folder| find_in_folder(folder))
                .find_map(|path| check(&path))
        })
        .or_else(|| {
            let old = check(&find_in_folder(app_folder?)?)?;
            Some(Ffmpeg {
                outdated: true,
                ..old
            })
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_versions() {
        for (line, version) in [
            (
                "ffmpeg version 9.1-essentials_build-www.gyan.dev Copyright (c)",
                "9.1",
            ),
            (
                "ffmpeg version 4.4.2-0ubuntu0.22.04.1 Copyright (c)",
                "4.4.2",
            ),
            (
                "ffmpeg version n9.1-7-gb19b76de55-20261130 Copyright (c)",
                "9.1",
            ),
            (
                "ffmpeg version N-121000-gabc Copyright (c)",
                "N-121000-gabc",
            ),
        ] {
            assert_eq!(parse_version(line).as_deref(), Some(version), "{line}");
        }
        assert_eq!(parse_version("something else"), None);
    }

    #[test]
    fn refuses_versions_without_the_options_we_use() {
        assert!(is_supported("9.1"));
        assert!(is_supported("4.4.2"));
        assert!(!is_supported("4.2.7"));
        assert!(is_supported("N-121000-gabc"));
    }

    #[test]
    fn finds_the_program_in_usual_layouts() {
        let folder = crate::test_support::temp_folder("locate");
        assert_eq!(find_in_folder(&folder), None);
        let nested = folder.join("ffmpeg-9.1-full_build").join("bin");
        std::fs::create_dir_all(&nested).unwrap();
        let program = nested.join(executable_name("ffmpeg"));
        std::fs::write(&program, "").unwrap();
        assert_eq!(find_in_folder(&folder), Some(program));
    }

    #[cfg(windows)]
    #[test]
    fn never_looks_in_a_folder_any_account_can_create() {
        let root = Path::new(r"C:\ffmpeg");
        assert!(system_folders()
            .iter()
            .all(|folder| !folder.starts_with(root)));
    }
}
