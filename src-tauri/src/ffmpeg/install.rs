//! Downloads the FFmpeg build this release was tested with.
//!
//! The archive is checked against a SHA-256 written here before anything reads
//! it, so a compromised download site cannot run code on the user's machine.

use super::locate::{self, executable_name, Ffmpeg};
use crate::error::CommandError;
use crate::http_client::FetchError;
use crate::journal;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tokio::io::AsyncWriteExt;

/// Also the name of the folder that holds the program.
pub const VERSION: &str = "9.1";

const MAX_FAILURES: u32 = 5;
const MAX_PROGRAM_BYTES: u64 = 400 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct Archive {
    pub url: String,
    pub sha256: &'static str,
    pub size: u64,
}

/// `None` when no build is pinned for this machine.
fn pinned_archive() -> Option<Archive> {
    #[cfg(all(windows, any(target_arch = "x86_64", target_arch = "aarch64")))]
    return Some(Archive {
        url: "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip"
            .to_owned(),
        sha256: "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd",
        size: 119_467_219,
    });
    // End-of-month build: the project keeps those for two years.
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    return Some(Archive {
        url: "https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-n9.1-7-gb19b76de55-linux64-gpl-9.1.tar.xz"
            .to_owned(),
        sha256: "1baa4ab43583a6c9882e7c7e61ed3bf16f8f09254c9a4265d616c30fe1fdf173",
        size: 64_532_092,
    });
    #[allow(unreachable_code)]
    None
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    #[default]
    Idle,
    Preparing,
    Downloading,
    Verifying,
    Extracting,
    Installing,
    Done,
    Error,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegStatus {
    pub available: bool,
    pub version: Option<String>,
    pub phase: Phase,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub error: Option<String>,
}

/// `message` is shown to the user; `code` tells the interface what happened.
#[derive(Debug, PartialEq)]
struct InstallError {
    code: CommandError,
    message: &'static str,
}

impl InstallError {
    fn new(code: &'static str, message: &'static str) -> Self {
        Self {
            code: CommandError::new(code),
            message,
        }
    }
}

impl From<FetchError> for InstallError {
    fn from(error: FetchError) -> Self {
        let message = match error {
            FetchError::Status(_) => "Le site de téléchargement a refusé la demande.",
            FetchError::Timeout => "Le téléchargement ne répond plus.",
            _ => "Le téléchargement a été interrompu.",
        };
        Self {
            code: error.into(),
            message,
        }
    }
}

impl From<io::Error> for InstallError {
    fn from(error: io::Error) -> Self {
        journal::write("ffmpeg", &format!("installation: {error}"));
        Self::new("unknown", "Impossible d'écrire les fichiers sur le disque.")
    }
}

pub struct FfmpegManager {
    folder: Option<PathBuf>,
    archive: Option<Archive>,
    status: Mutex<FfmpegStatus>,
    found: Mutex<Option<Ffmpeg>>,
    installing: tokio::sync::Mutex<()>,
}

impl FfmpegManager {
    pub fn new() -> Self {
        let folder =
            dirs::data_local_dir().map(|root| root.join("com.zkplayer.desktop").join("ffmpeg"));
        Self::with(folder, pinned_archive())
    }

    pub(crate) fn with(folder: Option<PathBuf>, archive: Option<Archive>) -> Self {
        Self {
            folder,
            archive,
            status: Mutex::default(),
            found: Mutex::default(),
            installing: tokio::sync::Mutex::default(),
        }
    }

    fn update(&self, change: impl FnOnce(&mut FfmpegStatus)) {
        change(
            &mut self
                .status
                .lock()
                .unwrap_or_else(|error| error.into_inner()),
        );
    }

    fn enter(&self, phase: Phase) {
        self.update(|status| status.phase = phase);
    }

    /// The path is checked every time: an antivirus may have removed the program.
    pub async fn find(&self) -> Option<Ffmpeg> {
        let known = self
            .found
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone()
            .filter(|ffmpeg| ffmpeg.path.is_file());
        if known.is_some() {
            return known;
        }
        let folder = self.folder.clone();
        let found = tokio::task::spawn_blocking(move || locate::find(folder.as_deref()))
            .await
            .unwrap_or_default();
        *self.found.lock().unwrap_or_else(|error| error.into_inner()) = found.clone();
        found
    }

    pub async fn status(&self) -> FfmpegStatus {
        let found = self.find().await;
        let mut status = self
            .status
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone();
        status.available = found.is_some();
        if status.available && status.phase == Phase::Idle {
            status.phase = Phase::Done;
        }
        status.version = found.map(|ffmpeg| ffmpeg.version);
        status
    }

    /// Installs FFmpeg unless a current one exists. Simultaneous calls share the
    /// same download.
    pub async fn ensure(&self) -> Result<(), CommandError> {
        let _guard = self.installing.lock().await;
        if self.find().await.is_some_and(|ffmpeg| !ffmpeg.outdated) {
            return Ok(());
        }
        let result = self.install().await;
        match result {
            Ok(ffmpeg) => {
                journal::write("ffmpeg", &format!("version {} installed", ffmpeg.version));
                *self.found.lock().unwrap_or_else(|error| error.into_inner()) = Some(ffmpeg);
                self.enter(Phase::Done);
                Ok(())
            }
            Err(error) => {
                journal::write("ffmpeg", &format!("installation failed: {error:?}"));
                let advice = if cfg!(target_os = "linux") {
                    " Installez plutôt le paquet « ffmpeg » de votre distribution."
                } else {
                    ""
                };
                self.update(|status| {
                    status.phase = Phase::Error;
                    status.error = Some(format!("{}{advice}", error.message));
                });
                Err(error.code)
            }
        }
    }

    /// Replaces a copy installed by an older release. The user already agreed to
    /// that installation, and an old decoder keeps its security flaws.
    pub async fn replace_outdated(&self) {
        if self.find().await.is_some_and(|ffmpeg| ffmpeg.outdated) {
            // The outcome is logged by `ensure`; the old copy still works.
            let _ = self.ensure().await;
        }
    }

    async fn install(&self) -> Result<Ffmpeg, InstallError> {
        let (Some(folder), Some(archive)) = (&self.folder, &self.archive) else {
            return Err(InstallError::new(
                "unknown",
                "Aucune version de FFmpeg n'est prévue pour cet ordinateur.",
            ));
        };
        self.update(|status| {
            *status = FfmpegStatus {
                phase: Phase::Preparing,
                total_bytes: archive.size,
                ..FfmpegStatus::default()
            }
        });
        tokio::fs::create_dir_all(folder).await?;
        // Named after the content, so that a partial file is never completed
        // with another version.
        let download = folder.join(format!("{}.part", &archive.sha256[..16]));
        self.enter(Phase::Downloading);
        self.download(archive, &download).await?;

        self.enter(Phase::Verifying);
        let (path, expected) = (download.clone(), archive.sha256);
        let genuine = run_blocking(move || Ok(hash_file(&path)? == expected)).await?;
        if !genuine {
            tokio::fs::remove_file(&download).await?;
            return Err(InstallError::new(
                "unknown",
                "Le fichier téléchargé n'est pas celui attendu. Il a été supprimé.",
            ));
        }

        self.enter(Phase::Extracting);
        let staging = folder.join("staging");
        let (path, output) = (download.clone(), staging.clone());
        run_blocking(move || {
            remove_folder(&output)?;
            fs::create_dir_all(&output)?;
            extract(&path, &output.join(executable_name("ffmpeg")))
        })
        .await?;

        self.enter(Phase::Installing);
        let folder = folder.clone();
        run_blocking(move || {
            let target = folder.join(VERSION);
            replace_folder(&staging, &target)?;
            let ffmpeg = locate::check(&target.join(executable_name("ffmpeg")));
            if ffmpeg.is_some() {
                remove_leftovers(&folder);
            }
            Ok(ffmpeg)
        })
        .await?
        .ok_or_else(|| InstallError::new("unknown", "FFmpeg est installé mais ne démarre pas."))
    }

    async fn download(&self, archive: &Archive, target: &Path) -> Result<(), InstallError> {
        // No total time limit: a slow connection is fine while data keeps coming.
        let client = reqwest::Client::builder()
            .referer(false)
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(30))
            .build()
            .map_err(FetchError::from)?;
        let mut failures = 0;
        loop {
            let before = file_size(target).await;
            let error = match self.download_rest(&client, archive, target).await {
                Ok(()) => return Ok(()),
                Err(error) => error,
            };
            failures = if file_size(target).await > before {
                1
            } else {
                failures + 1
            };
            let refused = matches!(error.code.status, Some(400..=499));
            if refused || error.code.code == "unknown" || failures >= MAX_FAILURES {
                return Err(error);
            }
            tokio::time::sleep(Duration::from_millis(500 << failures)).await;
        }
    }

    /// Asks only for the part that is missing.
    async fn download_rest(
        &self,
        client: &reqwest::Client,
        archive: &Archive,
        target: &Path,
    ) -> Result<(), InstallError> {
        let mut received = file_size(target).await;
        if received == archive.size {
            return Ok(());
        }
        if received > archive.size {
            tokio::fs::remove_file(target).await?;
            received = 0;
        }
        let mut request = client.get(&archive.url);
        if received > 0 {
            request = request.header("Range", format!("bytes={received}-"));
        }
        let mut response = request.send().await.map_err(FetchError::from)?;
        let status = response.status();
        if !status.is_success() {
            return Err(FetchError::Status(status.as_u16()).into());
        }
        let resumed = status == reqwest::StatusCode::PARTIAL_CONTENT;
        if !resumed {
            received = 0;
        }
        let mut file = tokio::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .append(resumed)
            .truncate(!resumed)
            .open(target)
            .await?;
        self.update(|status| status.downloaded_bytes = received);
        let result = loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    received += chunk.len() as u64;
                    if received > archive.size {
                        break Err(InstallError::new(
                            "too_large",
                            "Le fichier téléchargé est plus gros que prévu.",
                        ));
                    }
                    file.write_all(&chunk).await?;
                    self.update(|status| status.downloaded_bytes = received);
                }
                Ok(None) if received == archive.size => break Ok(()),
                Ok(None) => break Err(FetchError::Network.into()),
                Err(error) => break Err(FetchError::from(error).into()),
            }
        };
        // Also on failure: the next attempt continues from what is on the disk.
        file.flush().await?;
        result
    }
}

async fn run_blocking<T: Send + 'static>(
    work: impl FnOnce() -> io::Result<T> + Send + 'static,
) -> Result<T, InstallError> {
    let result = tokio::task::spawn_blocking(work).await;
    Ok(result.map_err(io::Error::other)??)
}

async fn file_size(path: &Path) -> u64 {
    tokio::fs::metadata(path)
        .await
        .map_or(0, |metadata| metadata.len())
}

fn hash_file(path: &Path) -> io::Result<String> {
    let mut hasher = Sha256::new();
    let mut file = File::open(path)?;
    let mut buffer = vec![0u8; 1024 * 1024];
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

fn remove_folder(folder: &Path) -> io::Result<()> {
    match fs::remove_dir_all(folder) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// An antivirus often reads a program that was just written, and Windows refuses
/// to move its folder meanwhile.
fn replace_folder(source: &Path, target: &Path) -> io::Result<()> {
    let mut attempts = 1;
    loop {
        match remove_folder(target).and_then(|()| fs::rename(source, target)) {
            Err(_) if attempts < 20 => attempts += 1,
            result => return result,
        }
        std::thread::sleep(Duration::from_millis(400));
    }
}

/// Removes the archive and older versions. A program still running stays until
/// the next installation.
fn remove_leftovers(folder: &Path) {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    for entry in entries.filter(|entry| entry.file_name() != VERSION) {
        let path = entry.path();
        let removed = if path.is_dir() {
            fs::remove_dir_all(&path)
        } else {
            fs::remove_file(&path)
        };
        if let Err(error) = removed {
            journal::write("ffmpeg", &format!("old file kept: {error}"));
        }
    }
}

fn missing_program() -> io::Error {
    io::Error::new(io::ErrorKind::NotFound, "no ffmpeg program in the archive")
}

/// Writes the program to a path we chose: names inside the archive are not trusted.
fn write_program(source: &mut impl Read, target: &Path) -> io::Result<()> {
    let mut file = File::create(target)?;
    let written = io::copy(&mut source.take(MAX_PROGRAM_BYTES + 1), &mut file)?;
    if written > MAX_PROGRAM_BYTES {
        return Err(io::Error::other("the program is larger than expected"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        file.set_permissions(fs::Permissions::from_mode(0o755))?;
    }
    Ok(())
}

#[cfg(windows)]
fn extract(archive: &Path, target: &Path) -> io::Result<()> {
    let mut archive = zip::ZipArchive::new(File::open(archive)?).map_err(io::Error::other)?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(io::Error::other)?;
        let is_program = entry
            .name()
            .is_ok_and(|name| name.ends_with("/bin/ffmpeg.exe"));
        if is_program {
            return write_program(&mut entry, target);
        }
    }
    Err(missing_program())
}

#[cfg(target_os = "linux")]
fn extract(archive: &Path, target: &Path) -> io::Result<()> {
    let mut archive = tar::Archive::new(xz2::read::XzDecoder::new(File::open(archive)?));
    for entry in archive.entries()? {
        let mut entry = entry?;
        if entry.path()?.ends_with("bin/ffmpeg") {
            return write_program(&mut entry, target);
        }
    }
    Err(missing_program())
}

#[cfg(not(any(windows, target_os = "linux")))]
fn extract(_archive: &Path, _target: &Path) -> io::Result<()> {
    Err(missing_program())
}

#[tauri::command]
pub async fn get_ffmpeg_status(
    ffmpeg: tauri::State<'_, FfmpegManager>,
) -> Result<FfmpegStatus, CommandError> {
    Ok(ffmpeg.status().await)
}

#[tauri::command]
pub async fn ensure_ffmpeg(ffmpeg: tauri::State<'_, FfmpegManager>) -> Result<(), CommandError> {
    ffmpeg.ensure().await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{temp_folder, FakeProvider, Reply};
    use std::sync::Arc;

    fn sha256(bytes: &[u8]) -> &'static str {
        let folder = temp_folder(&format!("hash-{}", bytes.len()));
        fs::write(folder.join("file"), bytes).unwrap();
        hash_file(&folder.join("file")).unwrap().leak()
    }

    fn archive_at(provider: &FakeProvider, content: &[u8]) -> Archive {
        Archive {
            url: provider.url("/ffmpeg.zip"),
            sha256: sha256(content),
            size: content.len() as u64,
        }
    }

    #[test]
    fn hashes_a_known_value() {
        assert_eq!(
            sha256(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[tokio::test]
    async fn an_altered_archive_is_deleted_and_never_extracted() {
        let folder = temp_folder("altered");
        let provider = FakeProvider::start(|_| {
            Reply::file("application/zip", Arc::new(b"altered archive".to_vec()))
        });
        let mut archive = archive_at(&provider, b"genuine archive");
        archive.size = 15;
        let manager = FfmpegManager::with(Some(folder.to_owned()), Some(archive));
        let error = manager.install().await.unwrap_err();
        assert!(error.message.contains("pas celui attendu"));
        assert_eq!(fs::read_dir(&*folder).unwrap().count(), 0);
    }

    #[tokio::test]
    async fn an_interrupted_download_continues_where_it_stopped() {
        let folder = temp_folder("resume");
        let content: Arc<Vec<u8>> = Arc::new((0..100_000u32).map(|n| n as u8).collect());
        let served = content.clone();
        let provider = FakeProvider::start(move |request| {
            assert_eq!(request.header("range"), Some("bytes=40000-"));
            Reply::file("application/zip", served.clone())
        });
        let archive = archive_at(&provider, &content);
        let target = folder.join("archive.part");
        fs::write(&target, &content[..40_000]).unwrap();
        let manager = FfmpegManager::with(Some(folder.to_owned()), Some(archive.clone()));
        manager.download(&archive, &target).await.unwrap();
        assert_eq!(fs::read(&target).unwrap(), *content);
        assert_eq!(provider.bytes_sent(), 60_000);
        let status = manager.status().await;
        assert_eq!(status.downloaded_bytes, 100_000);
    }

    #[tokio::test]
    async fn a_missing_archive_is_not_requested_again() {
        let folder = temp_folder("missing");
        let provider = FakeProvider::start(|_| Reply::status(404));
        let archive = archive_at(&provider, b"x");
        let manager = FfmpegManager::with(Some(folder.to_owned()), Some(archive));
        let error = manager.install().await.unwrap_err();
        assert_eq!(error.code, CommandError::http(404));
        assert_eq!(provider.requests_to("/ffmpeg.zip"), 1);
    }

    /// Only Windows refuses to move a folder that holds an open file.
    #[cfg(windows)]
    #[test]
    fn waits_for_an_antivirus_that_reads_the_new_program() {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 1;
        let folder = temp_folder("busy");
        let (staging, target) = (folder.join("staging"), folder.join(VERSION));
        for (path, content) in [(&staging, "new"), (&target, "old")] {
            fs::create_dir(path).unwrap();
            fs::write(path.join("ffmpeg.exe"), content).unwrap();
        }
        let scanned = fs::OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(staging.join("ffmpeg.exe"))
            .unwrap();
        let scan = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(700));
            drop(scanned);
        });
        replace_folder(&staging, &target).unwrap();
        scan.join().unwrap();
        assert_eq!(
            fs::read_to_string(target.join("ffmpeg.exe")).unwrap(),
            "new"
        );
        assert!(!staging.exists());
    }

    #[test]
    fn status_uses_the_names_the_interface_expects() {
        let status = FfmpegStatus {
            phase: Phase::Verifying,
            ..FfmpegStatus::default()
        };
        assert_eq!(
            serde_json::to_string(&status).unwrap(),
            r#"{"available":false,"version":null,"phase":"verifying","downloadedBytes":0,"totalBytes":0,"error":null}"#
        );
    }

    /// Downloads nothing: give the path of the genuine archive to run it.
    #[tokio::test]
    #[ignore = "needs ZKPLAYER_FFMPEG_ARCHIVE, the pinned archive already downloaded"]
    async fn installs_the_pinned_archive() {
        let source = std::env::var_os("ZKPLAYER_FFMPEG_ARCHIVE").unwrap();
        let folder = temp_folder("install");
        // Left by a release that did not separate versions.
        let old = folder.join(executable_name("ffmpeg"));
        fs::write(&old, "old").unwrap();
        fs::write(folder.join(executable_name("ffprobe")), "old").unwrap();
        let archive = pinned_archive().unwrap();
        let part = folder.join(format!("{}.part", &archive.sha256[..16]));
        fs::copy(source, part).unwrap();
        let manager = FfmpegManager::with(Some(folder.to_owned()), Some(archive));
        let ffmpeg = manager.install().await.unwrap();
        assert_eq!(ffmpeg.version, VERSION);
        let left: Vec<_> = fs::read_dir(&*folder)
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name())
            .collect();
        assert_eq!(left, [VERSION]);
        assert_eq!(fs::read_dir(folder.join(VERSION)).unwrap().count(), 1);
    }
}
