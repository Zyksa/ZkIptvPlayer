//! One playback at a time.
//!
//! Many subscriptions allow a single connection, so opening a stream first ends
//! the previous one: its FFmpeg is dead and its connection is closed before the
//! provider hears from us again.

use crate::error::CommandError;
use crate::ffmpeg::args::Job;
use crate::ffmpeg::install::FfmpegManager;
use crate::ffmpeg::output::{AudioTrack, InputInfo};
use crate::http_client::{stream_client, FetchError, Reach};
use crate::journal;
use crate::proxy::Server;
use crate::stream_url::StreamUrl;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tokio::sync::{watch, OnceCell, OwnedMutexGuard, OwnedSemaphorePermit, Semaphore};

const MAX_TASKS: u32 = 64;
const CLOSE_TIMEOUT: Duration = Duration::from_secs(5);
/// A live playlist adds an entry every few seconds; old ones are forgotten.
const MAX_HLS_ADDRESSES: usize = 20_000;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|error| error.into_inner())
}

pub fn random_hex<const BYTES: usize>() -> Result<String, CommandError> {
    let mut bytes = [0u8; BYTES];
    getrandom::fill(&mut bytes).map_err(|error| {
        journal::write("player", &format!("no random source: {error}"));
        CommandError::new("unknown")
    })?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Live,
    Vod,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Direct,
    Remux,
    H264,
    Hls,
}

impl Mode {
    fn needs_ffmpeg(self) -> bool {
        matches!(self, Self::Remux | Self::H264)
    }
}

/// `DesktopStreamRequest` in `src/contracts/desktop.ts`. No `Debug`: the address
/// holds the user's password.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamRequest {
    pub url: String,
    pub kind: Kind,
    pub mode: Mode,
    pub start_at: f64,
    pub audio_track: Option<u32>,
    pub copy_audio: bool,
    pub buffer_mb: f64,
    pub hardware_decoding: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStream {
    pub session_id: String,
    pub play_url: String,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    #[default]
    Opening,
    Streaming,
    Ended,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct StreamError {
    pub code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
}

impl StreamError {
    pub const UNSUPPORTED: Self = Self::new("unsupported");
    pub const TIMEOUT: Self = Self::new("timeout");
    pub const NETWORK: Self = Self::new("network");
    pub const FFMPEG_MISSING: Self = Self::new("ffmpeg_missing");

    const fn new(code: &'static str) -> Self {
        Self { code, status: None }
    }
}

impl From<FetchError> for StreamError {
    fn from(error: FetchError) -> Self {
        match error {
            FetchError::Status(status) => Self {
                code: "http",
                status: Some(status),
            },
            FetchError::Timeout => Self::TIMEOUT,
            FetchError::Network => Self::NETWORK,
            FetchError::TooLarge => Self::UNSUPPORTED,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamStatus {
    pub phase: Phase,
    pub duration_sec: Option<f64>,
    pub start_offset_sec: Option<f64>,
    pub audio_tracks: Vec<AudioTrack>,
    pub error: Option<StreamError>,
}

/// Work that only one request may do at a time. The newest request wins, and
/// starts only when the previous one has finished cleaning up.
#[derive(Default)]
pub struct Slot {
    latest: watch::Sender<u64>,
    busy: Arc<tokio::sync::Mutex<()>>,
}

pub struct Turn {
    number: u64,
    latest: watch::Receiver<u64>,
    closed: watch::Receiver<bool>,
    _busy: OwnedMutexGuard<()>,
}

impl Slot {
    /// `None` if a newer request arrived, or the session closed, while waiting.
    pub async fn take(&self, session: &Session) -> Option<Turn> {
        let mut number = 0;
        self.latest.send_modify(|latest| {
            *latest += 1;
            number = *latest;
        });
        let turn = Turn {
            number,
            latest: self.latest.subscribe(),
            closed: session.closed.subscribe(),
            _busy: self.busy.clone().lock_owned().await,
        };
        (!turn.is_over()).then_some(turn)
    }
}

impl Turn {
    fn is_over(&self) -> bool {
        *self.latest.borrow() != self.number || *self.closed.borrow()
    }

    pub async fn over(&mut self) {
        let number = self.number;
        tokio::select! {
            _ = self.latest.wait_for(|latest| *latest != number) => {}
            _ = self.closed.wait_for(|closed| *closed) => {}
        }
    }
}

/// Playlist entries, known to the window only by number.
#[derive(Default)]
struct HlsAddresses {
    first: u64,
    addresses: VecDeque<StreamUrl>,
    numbers: HashMap<StreamUrl, u64>,
}

impl HlsAddresses {
    fn number_of(&mut self, url: StreamUrl) -> u64 {
        if let Some(number) = self.numbers.get(&url) {
            return *number;
        }
        if self.addresses.len() >= MAX_HLS_ADDRESSES {
            if let Some(oldest) = self.addresses.pop_front() {
                self.numbers.remove(&oldest);
                self.first += 1;
            }
        }
        let number = self.first + self.addresses.len() as u64;
        self.addresses.push_back(url.clone());
        self.numbers.insert(url, number);
        number
    }

    fn get(&self, number: u64) -> Option<&StreamUrl> {
        let index = number.checked_sub(self.first)?;
        self.addresses.get(usize::try_from(index).ok()?)
    }
}

#[derive(Default)]
struct State {
    status: StreamStatus,
    /// Last answer of the provider, when it was an error. FFmpeg only knows that
    /// its input failed; this tells why.
    provider_error: Option<StreamError>,
}

pub struct Session {
    pub id: String,
    pub url: StreamUrl,
    pub client: reqwest::Client,
    pub ffmpeg: Option<PathBuf>,
    pub buffer_bytes: u32,
    /// The request that feeds the player.
    pub output: Slot,
    /// The connection to the provider.
    pub upstream: Slot,
    request: StreamRequest,
    reach: Reach,
    state: Mutex<State>,
    hls: Mutex<HlsAddresses>,
    closed: watch::Sender<bool>,
    tasks: Arc<Semaphore>,
}

impl Session {
    fn new(
        url: StreamUrl,
        reach: Reach,
        request: StreamRequest,
        ffmpeg: Option<PathBuf>,
    ) -> Result<Self, CommandError> {
        let buffer_mb = request.buffer_mb.clamp(1.0, 256.0);
        let session = Self {
            id: random_hex::<16>()?,
            url,
            client: stream_client(reach)?,
            buffer_bytes: (buffer_mb * 1024.0 * 1024.0) as u32,
            output: Slot::default(),
            upstream: Slot::default(),
            reach,
            state: Mutex::default(),
            hls: Mutex::default(),
            closed: watch::Sender::new(false),
            tasks: Arc::new(Semaphore::new(MAX_TASKS as usize)),
            request,
            ffmpeg,
        };
        if session.mode().needs_ffmpeg() && session.ffmpeg.is_none() {
            session.fail(StreamError::FFMPEG_MISSING);
        }
        Ok(session)
    }

    pub fn mode(&self) -> Mode {
        self.request.mode
    }

    pub fn job<'a>(&self, source: &'a str) -> Job<'a> {
        let live = self.request.kind == Kind::Live;
        let start_at = self.request.start_at;
        Job {
            source,
            live,
            encode_video: self.request.mode == Mode::H264,
            copy_audio: self.request.copy_audio,
            audio_track: self.request.audio_track,
            hardware_decoding: self.request.hardware_decoding,
            start_at: if live || !start_at.is_finite() {
                0.0
            } else {
                start_at.max(0.0)
            },
        }
    }

    /// Keeps the session's resources until dropped. `None` once closed.
    pub fn enter(&self) -> Option<OwnedSemaphorePermit> {
        let task = self.tasks.clone().try_acquire_owned().ok()?;
        (!*self.closed.borrow()).then_some(task)
    }

    async fn close(&self) {
        self.closed.send_replace(true);
        let finished = self.tasks.acquire_many(MAX_TASKS);
        if tokio::time::timeout(CLOSE_TIMEOUT, finished).await.is_err() {
            journal::write("player", "the previous stream did not stop in time");
        }
    }

    pub fn status(&self) -> StreamStatus {
        lock(&self.state).status.clone()
    }

    pub fn is_streaming(&self) -> bool {
        lock(&self.state).status.phase == Phase::Streaming
    }

    pub fn opening(&self) {
        let mut state = lock(&self.state);
        state.provider_error = None;
        state.status.phase = Phase::Opening;
        state.status.start_offset_sec = None;
        state.status.error = None;
    }

    pub fn streaming(&self, start_offset: Option<f64>) {
        let mut state = lock(&self.state);
        state.status.phase = Phase::Streaming;
        state.status.start_offset_sec = start_offset;
        state.status.error = None;
    }

    pub fn ended(&self) {
        lock(&self.state).status.phase = Phase::Ended;
    }

    pub fn fail(&self, error: StreamError) {
        journal::write("player", &format!("stream failed: {error:?}"));
        let mut state = lock(&self.state);
        state.status.phase = Phase::Failed;
        state.status.error = Some(error);
    }

    pub fn describe(&self, info: InputInfo) {
        let mut state = lock(&self.state);
        // Some servers announce a size for a channel, hence a made-up duration.
        state.status.duration_sec = info.duration.filter(|_| self.request.kind == Kind::Vod);
        state.status.audio_tracks = info.audio_tracks;
    }

    pub fn provider_answered(&self, error: Option<StreamError>) {
        lock(&self.state).provider_error = error;
    }

    pub fn provider_error(&self) -> Option<StreamError> {
        lock(&self.state).provider_error
    }

    /// Gives a playlist entry a number, or nothing if it may not be opened.
    pub fn register(&self, url: StreamUrl) -> Option<u64> {
        self.reach
            .allows(&url)
            .then(|| lock(&self.hls).number_of(url))
    }

    pub fn registered(&self, number: u64) -> Option<StreamUrl> {
        lock(&self.hls).get(number).cloned()
    }
}

/// The current session, shared with the proxy.
#[derive(Default)]
pub struct Current(Mutex<Option<Arc<Session>>>);

impl Current {
    pub fn find(&self, id: &str) -> Option<Arc<Session>> {
        lock(&self.0)
            .as_ref()
            .filter(|session| session.id == id)
            .cloned()
    }
}

pub struct Player {
    window_origin: String,
    current: Arc<Current>,
    server: OnceCell<Server>,
    opening: tokio::sync::Mutex<()>,
}

impl Player {
    pub fn new(window_origin: String) -> Self {
        Self {
            window_origin,
            current: Arc::default(),
            server: OnceCell::new(),
            opening: tokio::sync::Mutex::default(),
        }
    }

    pub async fn open(
        &self,
        request: StreamRequest,
        ffmpeg: &FfmpegManager,
    ) -> Result<DesktopStream, CommandError> {
        let url = StreamUrl::parse(&request.url)?;
        let _opening = self.opening.lock().await;
        self.close_current().await;
        let server = self
            .server
            .get_or_try_init(|| Server::start(self.window_origin.clone(), self.current.clone()))
            .await?;
        let program = if request.mode.needs_ffmpeg() {
            ffmpeg.find().await.map(|found| found.path)
        } else {
            None
        };
        let reach = Reach::of_entry(&url).await;
        journal::write(
            "player",
            &format!("open {:?} {:?}, {reach:?}", request.kind, request.mode),
        );
        let session = Arc::new(Session::new(url, reach, request, program)?);
        let stream = DesktopStream {
            session_id: session.id.clone(),
            play_url: server.play_url(&session),
        };
        *lock(&self.current.0) = Some(session);
        Ok(stream)
    }

    /// `cancelled` when the session was closed or replaced.
    pub fn status(&self, id: &str) -> Result<StreamStatus, CommandError> {
        self.current
            .find(id)
            .map(|session| session.status())
            .ok_or(CommandError::new("cancelled"))
    }

    pub async fn close(&self, id: &str) {
        let _opening = self.opening.lock().await;
        if self.current.find(id).is_some() {
            self.close_current().await;
        }
    }

    /// Ends the current session, if any, and waits until nothing is left of it.
    pub async fn close_current(&self) {
        let session = lock(&self.current.0).take();
        if let Some(session) = session {
            session.close().await;
        }
    }
}

#[tauri::command]
pub async fn open_stream(
    request: StreamRequest,
    player: tauri::State<'_, Player>,
    ffmpeg: tauri::State<'_, FfmpegManager>,
) -> Result<DesktopStream, CommandError> {
    player.open(request, &ffmpeg).await
}

#[tauri::command]
pub async fn stream_status(
    session_id: String,
    player: tauri::State<'_, Player>,
) -> Result<StreamStatus, CommandError> {
    player.status(&session_id)
}

#[tauri::command]
pub async fn close_stream(
    session_id: String,
    player: tauri::State<'_, Player>,
) -> Result<(), CommandError> {
    player.close(&session_id).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_request_and_writes_the_status_of_the_contract() {
        let request: StreamRequest = serde_json::from_str(
            r#"{"url":"http://a.test/1.mkv","kind":"vod","mode":"h264","startAt":12,
                "audioTrack":null,"copyAudio":false,"bufferMb":16,"hardwareDecoding":true}"#,
        )
        .unwrap();
        assert_eq!((request.kind, request.mode), (Kind::Vod, Mode::H264));
        assert_eq!(
            serde_json::to_string(&StreamStatus::default()).unwrap(),
            r#"{"phase":"opening","durationSec":null,"startOffsetSec":null,"audioTracks":[],"error":null}"#
        );
        assert_eq!(
            serde_json::to_string(&StreamError::from(FetchError::Status(403))).unwrap(),
            r#"{"code":"http","status":403}"#
        );
    }

    #[test]
    fn a_playlist_cannot_name_this_machine_or_the_home_network() {
        let request: StreamRequest = serde_json::from_str(
            r#"{"url":"","kind":"live","mode":"hls","startAt":1800,"audioTrack":null,
                "copyAudio":false,"bufferMb":0,"hardwareDecoding":true}"#,
        )
        .unwrap();
        let entry = StreamUrl::parse("http://a.test/index.m3u8").unwrap();
        let session = Session::new(entry.clone(), Reach::Public, request, None).unwrap();
        for host in ["127.0.0.1:8080", "localhost", "[::1]", "192.168.1.1"] {
            let url = StreamUrl::parse(&format!("http://{host}/x.ts")).unwrap();
            assert_eq!(session.register(url), None, "{host}");
        }
        assert_eq!(session.register(entry), Some(0));
        // A channel has no past to jump to, and the buffer is never empty.
        assert_eq!(session.job("x").start_at, 0.0);
        assert_eq!(session.buffer_bytes, 1024 * 1024);
    }

    #[test]
    fn hls_numbers_are_stable_and_bounded() {
        let mut addresses = HlsAddresses::default();
        let url = |number: usize| StreamUrl::parse(&format!("http://a.test/{number}.ts")).unwrap();
        assert_eq!(addresses.number_of(url(0)), 0);
        assert_eq!(addresses.number_of(url(1)), 1);
        assert_eq!(addresses.number_of(url(0)), 0);
        for number in 2..=MAX_HLS_ADDRESSES {
            addresses.number_of(url(number));
        }
        assert_eq!(addresses.get(0), None);
        assert_eq!(addresses.get(1), Some(&url(1)));
        assert_eq!(
            addresses.get(MAX_HLS_ADDRESSES as u64),
            Some(&url(MAX_HLS_ADDRESSES))
        );
        assert_eq!(addresses.numbers.len(), MAX_HLS_ADDRESSES);
    }

    #[test]
    fn tokens_are_long_and_different() {
        let token = random_hex::<32>().unwrap();
        assert_eq!(token.len(), 64);
        assert_ne!(token, random_hex::<32>().unwrap());
    }
}
