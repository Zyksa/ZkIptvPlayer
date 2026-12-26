//! Local server between the player, FFmpeg and the provider.
//!
//! Any web page can send requests to this machine. Three things keep them out: a
//! port chosen by the system, an unguessable token in the path, and an exact
//! `Host`. Whatever a provider sends, the answer is never a document a browser
//! would run.

use crate::error::CommandError;
use crate::ffmpeg::locate::hidden_command;
use crate::ffmpeg::mp4::Rebase;
use crate::ffmpeg::output::InfoReader;
use crate::hls;
use crate::http_client::{read_limited, FetchError};
use crate::journal;
use crate::session::{random_hex, Current, Mode, Session, StreamError, Turn};
use crate::stream_url::StreamUrl;
use reqwest::header::{HeaderMap, HeaderName};
use std::collections::VecDeque;
use std::io;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::tcp::{OwnedReadHalf, OwnedWriteHalf};
use tokio::net::{TcpListener, TcpStream};
use tokio::process::{Child, ChildStderr, ChildStdout};
use tokio::sync::{mpsc, Semaphore};
use tokio::time::timeout;

const MAX_CONNECTIONS: usize = 32;
const MAX_HEAD_BYTES: usize = 16 * 1024;
const HEAD_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_PLAYLIST_BYTES: usize = 5 * 1024 * 1024;
/// From the start of FFmpeg to its first byte, connection included.
const FIRST_BYTE_TIMEOUT: Duration = Duration::from_secs(45);
const EXIT_TIMEOUT: Duration = Duration::from_secs(5);
/// Time for a dropped connection to really close before the next one opens.
const RELEASE_DELAY: Duration = Duration::from_millis(10);
const LOG_TAIL_LINES: usize = 12;

const PLAYLIST_TYPE: &str = "application/vnd.apple.mpegurl";
const BINARY_TYPE: &str = "application/octet-stream";

struct Shared {
    host: String,
    token: String,
    window_origin: String,
    current: Arc<Current>,
}

pub struct Server {
    shared: Arc<Shared>,
}

impl Server {
    pub async fn start(window_origin: String, current: Arc<Current>) -> Result<Self, CommandError> {
        let unavailable = |error: io::Error| {
            journal::write("proxy", &format!("cannot listen: {error}"));
            CommandError::new("unknown")
        };
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(unavailable)?;
        let address = listener.local_addr().map_err(unavailable)?;
        let shared = Arc::new(Shared {
            host: address.to_string(),
            token: random_hex::<32>()?,
            window_origin,
            current,
        });
        tokio::spawn(accept(listener, shared.clone()));
        Ok(Self { shared })
    }

    pub fn play_url(&self, session: &Session) -> String {
        let resource = match session.mode() {
            Mode::Hls => "index.m3u8",
            _ => "stream",
        };
        self.shared.address_of(session, resource)
    }
}

impl Shared {
    fn folder_of(&self, session: &Session) -> String {
        format!("/s/{}/{}", self.token, session.id)
    }

    fn address_of(&self, session: &Session, resource: &str) -> String {
        format!("http://{}{}/{resource}", self.host, self.folder_of(session))
    }
}

async fn accept(listener: TcpListener, shared: Arc<Shared>) {
    let connections = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    // The semaphore is never closed, so this only ends with the app.
    while let Ok(permit) = connections.clone().acquire_owned().await {
        match listener.accept().await {
            Ok((socket, _)) => {
                let shared = shared.clone();
                tokio::spawn(async move {
                    let _permit = permit;
                    handle(socket, &shared).await;
                });
            }
            Err(error) => {
                journal::write("proxy", &format!("accept: {error}"));
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        }
    }
}

// ───── Requests ─────

#[derive(Debug, Default, PartialEq)]
struct Request {
    method: String,
    path: String,
    hosts: Vec<String>,
    origin: Option<String>,
    range: Option<String>,
}

#[derive(Debug, PartialEq)]
enum Refusal {
    /// The client left without asking anything.
    Gone,
    Answer(u16),
}

async fn read_request(reader: &mut OwnedReadHalf) -> Result<Request, Refusal> {
    let mut head = Vec::with_capacity(2048);
    let mut chunk = [0u8; 2048];
    loop {
        match reader.read(&mut chunk).await {
            Ok(0) | Err(_) => return Err(Refusal::Gone),
            Ok(count) => head.extend_from_slice(&chunk[..count]),
        }
        let end = head.windows(4).position(|bytes| bytes == b"\r\n\r\n");
        match end {
            Some(end) if end <= MAX_HEAD_BYTES => {
                let text = std::str::from_utf8(&head[..end]).map_err(|_| Refusal::Answer(400))?;
                return parse_request(text).ok_or(Refusal::Answer(400));
            }
            None if head.len() <= MAX_HEAD_BYTES => {}
            _ => return Err(Refusal::Answer(431)),
        }
    }
}

fn parse_request(head: &str) -> Option<Request> {
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let mut request = Request {
        method: first.next()?.to_owned(),
        path: first.next()?.to_owned(),
        ..Request::default()
    };
    if !first.next()?.starts_with("HTTP/1.") || first.next().is_some() {
        return None;
    }
    for line in lines {
        let (name, value) = line.split_once(':')?;
        let value = value.trim();
        if name.eq_ignore_ascii_case("host") {
            request.hosts.push(value.to_owned());
        } else if name.eq_ignore_ascii_case("origin") {
            request.origin = Some(value.to_owned());
        } else if name.eq_ignore_ascii_case("range") && is_byte_range(value) {
            request.range = Some(value.to_owned());
        }
    }
    Some(request)
}

/// A single range, the only form sent by players and FFmpeg.
fn is_byte_range(value: &str) -> bool {
    value
        .strip_prefix("bytes=")
        .and_then(|range| range.split_once('-'))
        .is_some_and(|(start, end)| {
            (!start.is_empty() || !end.is_empty())
                && [start, end]
                    .iter()
                    .all(|part| part.bytes().all(|byte| byte.is_ascii_digit()))
        })
}

fn same_token(expected: &str, given: &str) -> bool {
    expected.len() == given.len()
        && expected
            .bytes()
            .zip(given.bytes())
            .fold(0, |difference, (a, b)| difference | (a ^ b))
            == 0
}

#[derive(Debug, PartialEq)]
struct Target<'a> {
    session: &'a str,
    resource: &'a str,
}

/// Decides whether the request comes from our window or our FFmpeg.
fn authorize<'a>(request: &'a Request, shared: &Shared) -> Result<Target<'a>, Refusal> {
    let forbidden = Err(Refusal::Answer(403));
    if request.hosts != [shared.host.as_str()] {
        return forbidden;
    }
    if request
        .origin
        .as_ref()
        .is_some_and(|origin| *origin != shared.window_origin)
    {
        return forbidden;
    }
    let mut parts = request
        .path
        .strip_prefix("/s/")
        .unwrap_or_default()
        .splitn(3, '/');
    match (parts.next(), parts.next(), parts.next()) {
        (Some(token), session, resource) if same_token(&shared.token, token) => {
            match (session, resource) {
                (Some(session), Some(resource)) => Ok(Target { session, resource }),
                _ => Err(Refusal::Answer(404)),
            }
        }
        _ => forbidden,
    }
}

// ───── Answers ─────

struct Client<'a> {
    writer: OwnedWriteHalf,
    window_origin: &'a str,
}

fn reason(status: u16) -> &'static str {
    reqwest::StatusCode::from_u16(status)
        .ok()
        .and_then(|status| status.canonical_reason())
        .unwrap_or("Status")
}

impl Client<'_> {
    async fn head(&mut self, status: u16, headers: &[(&str, &str)]) -> io::Result<()> {
        let mut head = format!(
            "HTTP/1.1 {status} {}\r\n\
             Access-Control-Allow-Origin: {}\r\n\
             Access-Control-Expose-Headers: Accept-Ranges, Content-Length, Content-Range\r\n\
             Vary: Origin\r\n\
             X-Content-Type-Options: nosniff\r\n\
             Content-Security-Policy: sandbox; default-src 'none'\r\n\
             Cache-Control: no-store\r\n\
             Connection: close\r\n",
            reason(status),
            self.window_origin
        );
        for (name, value) in headers {
            head.push_str(&format!("{name}: {value}\r\n"));
        }
        head.push_str("\r\n");
        self.writer.write_all(head.as_bytes()).await
    }

    async fn empty(&mut self, status: u16) -> io::Result<()> {
        self.head(status, &[("Content-Length", "0")]).await
    }

    async fn chunk(&mut self, bytes: &[u8]) -> io::Result<()> {
        if bytes.is_empty() {
            // An empty chunk would mean the end of the stream.
            return Ok(());
        }
        let mut framed = Vec::with_capacity(bytes.len() + 12);
        framed.extend_from_slice(format!("{:x}\r\n", bytes.len()).as_bytes());
        framed.extend_from_slice(bytes);
        framed.extend_from_slice(b"\r\n");
        self.writer.write_all(&framed).await
    }
}

/// Resolves when the client closes its side, even while we have nothing to send.
async fn hung_up(reader: &mut OwnedReadHalf) {
    let mut ignored = [0u8; 256];
    while matches!(reader.read(&mut ignored).await, Ok(1..)) {}
}

async fn interrupted(turn: &mut Turn, reader: &mut OwnedReadHalf) {
    tokio::select! {
        () = turn.over() => {}
        () = hung_up(reader) => {}
    }
}

async fn handle(socket: TcpStream, shared: &Shared) {
    let _ = socket.set_nodelay(true);
    let (mut reader, writer) = socket.into_split();
    let mut client = Client {
        writer,
        window_origin: &shared.window_origin,
    };
    let request = timeout(HEAD_TIMEOUT, read_request(&mut reader))
        .await
        .unwrap_or(Err(Refusal::Answer(408)));
    // Failing to answer only means that the client has left.
    let _ = match request {
        Err(Refusal::Gone) => Ok(()),
        Err(Refusal::Answer(status)) => client.empty(status).await,
        Ok(request) => match authorize(&request, shared) {
            Err(Refusal::Answer(status)) => client.empty(status).await,
            Err(Refusal::Gone) => Ok(()),
            Ok(target) => answer(&request, target, shared, &mut client, reader).await,
        },
    };
}

async fn answer(
    request: &Request,
    target: Target<'_>,
    shared: &Shared,
    client: &mut Client<'_>,
    mut reader: OwnedReadHalf,
) -> io::Result<()> {
    if request.method == "OPTIONS" {
        let headers = [
            ("Access-Control-Allow-Methods", "GET"),
            ("Access-Control-Allow-Headers", "Range"),
            ("Content-Length", "0"),
        ];
        return client.head(204, &headers).await;
    }
    if request.method != "GET" {
        return client.empty(405).await;
    }
    let Some(session) = shared.current.find(target.session) else {
        return client.empty(404).await;
    };
    let Some(_task) = session.enter() else {
        return client.empty(404).await;
    };
    let range = request.range.as_deref();
    match (session.mode(), target.resource) {
        (Mode::Direct, "stream") => {
            relay_provider(&session, range, Reader::Player, client, &mut reader).await
        }
        (Mode::Remux | Mode::H264, "stream") => {
            let extension = session.url.extension().unwrap_or("bin");
            let source = shared.address_of(&session, &format!("source.{extension}"));
            convert(&session, &source, client, &mut reader).await
        }
        (Mode::Remux | Mode::H264, resource) if resource.starts_with("source.") => {
            relay_provider(&session, range, Reader::Ffmpeg, client, &mut reader).await
        }
        (Mode::Hls, "index.m3u8") => {
            let folder = format!("{}/r", shared.folder_of(&session));
            tokio::select! {
                result = serve_first_playlist(&session, &folder, client) => result,
                () = hung_up(&mut reader) => Ok(()),
            }
        }
        (Mode::Hls, resource) => {
            let entry = resource
                .strip_prefix("r/")
                .and_then(|number| number.parse().ok())
                .and_then(|number| session.registered(number));
            let Some(url) = entry else {
                return client.empty(404).await;
            };
            let folder = format!("{}/r", shared.folder_of(&session));
            tokio::select! {
                result = serve_hls_entry(&session, &url, range, &folder, client) => result,
                () = hung_up(&mut reader) => Ok(()),
            }
        }
        _ => client.empty(404).await,
    }
}

// ───── Provider ─────

async fn request_provider(
    session: &Session,
    url: &StreamUrl,
    range: Option<&str>,
) -> Result<reqwest::Response, FetchError> {
    // Many providers refuse requests that do not seem to come from their site.
    let origin = url.origin();
    let mut request = session
        .client
        .get(url.as_url().clone())
        .header("Accept", "*/*")
        .header("Accept-Language", "en-US,en;q=0.9")
        .header("Cache-Control", "no-cache")
        .header("Referer", format!("{origin}/"))
        .header("Origin", origin);
    if let Some(range) = range {
        request = request.header("Range", range);
    }
    let response = request.send().await?;
    let status = response.status();
    if status.is_success() {
        Ok(response)
    } else {
        Err(FetchError::Status(status.as_u16()))
    }
}

/// The status given to our own client when the provider failed.
fn status_for(error: FetchError) -> u16 {
    match error {
        FetchError::Status(status @ 400..=599) => status,
        FetchError::Timeout => 504,
        _ => 502,
    }
}

fn content_type(headers: &HeaderMap) -> String {
    headers
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase()
}

fn is_playlist(content_type: &str, url: &StreamUrl) -> bool {
    content_type.contains("mpegurl") || url.extension() == Some("m3u8")
}

/// Media type to announce, always one of ours. `None` for documents: an error
/// page served as such would run its scripts on our address.
fn media_type(provider: &str, extension: Option<&str>) -> Option<&'static str> {
    const DOCUMENTS: &[&str] = &["html", "xml", "javascript", "json", "pdf"];
    if DOCUMENTS.iter().any(|kind| provider.contains(kind)) {
        return None;
    }
    let by_extension = match extension {
        Some("mp4" | "m4v" | "m4s") => Some("video/mp4"),
        Some("mkv") => Some("video/x-matroska"),
        Some("webm") => Some("video/webm"),
        Some("ts" | "m2ts") => Some("video/mp2t"),
        Some("mov") => Some("video/quicktime"),
        Some("avi") => Some("video/x-msvideo"),
        Some("m4a") => Some("audio/mp4"),
        Some("aac") => Some("audio/aac"),
        Some("mp3") => Some("audio/mpeg"),
        Some("vtt") => Some("text/vtt"),
        _ => None,
    };
    Some(by_extension.unwrap_or(match provider {
        "video/mp4" => "video/mp4",
        "video/x-matroska" => "video/x-matroska",
        "video/webm" => "video/webm",
        "video/mp2t" => "video/mp2t",
        "audio/mp4" => "audio/mp4",
        "audio/aac" => "audio/aac",
        "audio/mpeg" => "audio/mpeg",
        "text/vtt" => "text/vtt",
        _ => BINARY_TYPE,
    }))
}

async fn forward(
    client: &mut Client<'_>,
    mut response: reqwest::Response,
    media_type: &str,
) -> io::Result<()> {
    let status = response.status().as_u16();
    let source = response.headers().clone();
    let copy = |name: HeaderName| source.get(name).and_then(|value| value.to_str().ok());
    let mut headers = vec![("Content-Type", media_type)];
    if let Some(length) = copy(reqwest::header::CONTENT_LENGTH) {
        headers.push(("Content-Length", length));
    }
    if let Some(range) = copy(reqwest::header::CONTENT_RANGE) {
        headers.push(("Content-Range", range));
    }
    // Only when true: FFmpeg would otherwise try to jump in a live channel.
    if status == 206 || copy(reqwest::header::ACCEPT_RANGES) == Some("bytes") {
        headers.push(("Accept-Ranges", "bytes"));
    }
    client.head(status, &headers).await?;
    loop {
        match response.chunk().await {
            Ok(Some(bytes)) => client.writer.write_all(&bytes).await?,
            Ok(None) => return Ok(()),
            Err(error) => {
                // Logs the cause. Closing early tells the client that data is missing.
                let _: FetchError = error.into();
                return Ok(());
            }
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Reader {
    Player,
    Ffmpeg,
}

/// Passes the provider's file through. A new request replaces the previous one:
/// players and FFmpeg open a second connection before closing the first when they
/// jump, which many subscriptions refuse.
async fn relay_provider(
    session: &Session,
    range: Option<&str>,
    reader_kind: Reader,
    client: &mut Client<'_>,
    reader: &mut OwnedReadHalf,
) -> io::Result<()> {
    let Some(mut turn) = session.upstream.take(session).await else {
        return Ok(());
    };
    let work = async {
        let error = match request_provider(session, &session.url, range).await {
            Ok(response) => {
                let provider_type = content_type(response.headers());
                let media_type = media_type(&provider_type, session.url.extension())
                    .filter(|_| !is_playlist(&provider_type, &session.url));
                match media_type {
                    Some(media_type) => {
                        session.provider_answered(None);
                        if reader_kind == Reader::Player {
                            session.streaming(Some(0.0));
                        }
                        return forward(client, response, media_type).await;
                    }
                    None => {
                        report(session, reader_kind, StreamError::UNSUPPORTED);
                        return client.empty(502).await;
                    }
                }
            }
            Err(error) => error,
        };
        // A request past the end of the file is not a failure of the stream.
        if error != FetchError::Status(416) {
            report(session, reader_kind, error.into());
        }
        let network = matches!(error, FetchError::Timeout | FetchError::Network);
        if reader_kind == Reader::Ffmpeg && network && session.is_streaming() {
            // Closing without an answer makes FFmpeg try again.
            return Ok(());
        }
        client.empty(status_for(error)).await
    };
    tokio::select! {
        result = work => return result,
        () = interrupted(&mut turn, reader) => {}
    }
    tokio::time::sleep(RELEASE_DELAY).await;
    Ok(())
}

fn report(session: &Session, reader: Reader, error: StreamError) {
    match reader {
        Reader::Ffmpeg => session.provider_answered(Some(error)),
        // An error on a later jump must not hide that the film was playing.
        Reader::Player => session.fail(error),
    }
}

// ───── HLS ─────

async fn serve_playlist(
    session: &Session,
    mut response: reqwest::Response,
    folder: &str,
    client: &mut Client<'_>,
) -> Result<io::Result<()>, StreamError> {
    // Entries are relative to where redirects ended.
    let base = StreamUrl::parse(response.url().as_str()).map_err(|_| StreamError::UNSUPPORTED)?;
    let body = read_limited(&mut response, MAX_PLAYLIST_BYTES).await?;
    drop(response);
    let text = String::from_utf8_lossy(&body);
    let text = text.trim_start_matches('\u{feff}').trim_start();
    if !text.starts_with("#EXTM3U") {
        return Err(StreamError::UNSUPPORTED);
    }
    let playlist = hls::rewrite(text, &base, session, folder);
    let length = playlist.len().to_string();
    let headers = [
        ("Content-Type", PLAYLIST_TYPE),
        ("Content-Length", length.as_str()),
    ];
    Ok(match client.head(200, &headers).await {
        Ok(()) => client.writer.write_all(playlist.as_bytes()).await,
        Err(error) => Err(error),
    })
}

async fn serve_first_playlist(
    session: &Session,
    folder: &str,
    client: &mut Client<'_>,
) -> io::Result<()> {
    let response = match request_provider(session, &session.url, None).await {
        Ok(response) => response,
        Err(error) => {
            // A live playlist is requested again and again: one miss is not fatal.
            if !session.is_streaming() {
                session.fail(error.into());
            }
            return client.empty(status_for(error)).await;
        }
    };
    match serve_playlist(session, response, folder, client).await {
        Ok(result) => {
            session.streaming(Some(0.0));
            result
        }
        Err(error) => {
            if !session.is_streaming() {
                session.fail(error);
            }
            client.empty(502).await
        }
    }
}

async fn serve_hls_entry(
    session: &Session,
    url: &StreamUrl,
    range: Option<&str>,
    folder: &str,
    client: &mut Client<'_>,
) -> io::Result<()> {
    let response = match request_provider(session, url, range).await {
        Ok(response) => response,
        Err(error) => return client.empty(status_for(error)).await,
    };
    let provider_type = content_type(response.headers());
    if is_playlist(&provider_type, url) {
        return match serve_playlist(session, response, folder, client).await {
            Ok(result) => result,
            Err(_) => client.empty(502).await,
        };
    }
    match media_type(&provider_type, url.extension()) {
        Some(media_type) => forward(client, response, media_type).await,
        None => client.empty(502).await,
    }
}

// ───── FFmpeg ─────

enum Outcome {
    /// FFmpeg closed its output.
    Finished,
    /// The player left, or another request took over.
    Interrupted,
    TooSlow,
}

async fn convert(
    session: &Arc<Session>,
    source: &str,
    client: &mut Client<'_>,
    reader: &mut OwnedReadHalf,
) -> io::Result<()> {
    let Some(mut turn) = session.output.take(session).await else {
        return Ok(());
    };
    let Some(program) = &session.ffmpeg else {
        return client.empty(503).await;
    };
    session.opening();
    let job = session.job(source);
    let mut command = tokio::process::Command::from(hidden_command(program));
    command
        .args(crate::ffmpeg::args::build(&job))
        // FFmpeg would send requests for our own relay through this proxy.
        .env_remove("http_proxy")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            journal::write("ffmpeg", &format!("cannot start: {error}"));
            session.fail(StreamError::FFMPEG_MISSING);
            return client.empty(503).await;
        }
    };
    let log = child
        .stderr
        .take()
        .map(|stderr| tokio::spawn(read_log(stderr, session.clone())));

    let mut started = false;
    let outcome = match child.stdout.take() {
        Some(stdout) => {
            let rebase = job.keeps_timestamps().then(Rebase::default);
            tokio::select! {
                () = interrupted(&mut turn, reader) => Outcome::Interrupted,
                outcome = pump(session, stdout, rebase, job.start_at, client, &mut started) => outcome,
            }
        }
        None => Outcome::Finished,
    };

    let succeeded = match outcome {
        Outcome::Finished => exit_status(&mut child).await,
        _ => false,
    };
    // Waits for the end of the process, so that the next one starts alone.
    if let Err(error) = child.kill().await {
        journal::write("ffmpeg", &format!("cannot stop: {error}"));
    }
    let tail = match log {
        Some(log) => timeout(EXIT_TIMEOUT, log)
            .await
            .ok()
            .and_then(Result::ok)
            .unwrap_or_default(),
        None => VecDeque::new(),
    };

    let error = match outcome {
        Outcome::Interrupted => {
            session.ended();
            return Ok(());
        }
        Outcome::Finished if succeeded => {
            session.ended();
            return if started {
                client.writer.write_all(b"0\r\n\r\n").await
            } else {
                client.empty(502).await
            };
        }
        Outcome::Finished => session.provider_error().unwrap_or(if started {
            StreamError::NETWORK
        } else {
            StreamError::UNSUPPORTED
        }),
        Outcome::TooSlow => session.provider_error().unwrap_or(StreamError::TIMEOUT),
    };
    for line in tail {
        journal::write("ffmpeg", &line);
    }
    session.fail(error);
    if started {
        // Closing without the final chunk tells the player that data is missing.
        Ok(())
    } else {
        client.empty(502).await
    }
}

async fn exit_status(child: &mut Child) -> bool {
    matches!(timeout(EXIT_TIMEOUT, child.wait()).await, Ok(Ok(status)) if status.success())
}

/// Reads FFmpeg ahead of the player, up to the size of the buffer, so that a cut
/// connection to the provider goes unnoticed.
async fn pump(
    session: &Session,
    mut stdout: ChildStdout,
    mut rebase: Option<Rebase>,
    requested_start: f64,
    client: &mut Client<'_>,
    started: &mut bool,
) -> Outcome {
    const READ_BYTES: usize = 64 * 1024;
    let budget = Arc::new(Semaphore::new(session.buffer_bytes as usize));
    let (sender, mut receiver) = mpsc::unbounded_channel();
    let fill = async move {
        let mut buffer = vec![0u8; READ_BYTES];
        while let Ok(count @ 1..) = stdout.read(&mut buffer).await {
            let Ok(room) = budget.clone().acquire_many_owned(count as u32).await else {
                break;
            };
            if sender.send((buffer[..count].to_vec(), room)).is_err() {
                break;
            }
        }
        drop(sender);
        std::future::pending::<()>().await;
    };
    let drain = async {
        let Ok(first) = timeout(FIRST_BYTE_TIMEOUT, receiver.recv()).await else {
            return Outcome::TooSlow;
        };
        let mut next = first;
        let mut announced = false;
        while let Some((bytes, room)) = next {
            let bytes = match &mut rebase {
                Some(rebase) => rebase.push(&bytes),
                None => bytes,
            };
            if !*started {
                let headers = [
                    ("Content-Type", "video/mp4"),
                    ("Transfer-Encoding", "chunked"),
                ];
                if client.head(200, &headers).await.is_err() {
                    return Outcome::Interrupted;
                }
                *started = true;
            }
            if !announced {
                let start = match &rebase {
                    None => Some(0.0),
                    Some(rebase) if rebase.is_lost() => Some(requested_start),
                    Some(rebase) => rebase.start().map(|start| start.max(0.0)),
                };
                if start.is_some() {
                    session.streaming(start);
                    announced = true;
                }
            }
            if client.chunk(&bytes).await.is_err() {
                return Outcome::Interrupted;
            }
            drop(room);
            next = receiver.recv().await;
        }
        Outcome::Finished
    };
    tokio::select! {
        outcome = drain => outcome,
        () = fill => Outcome::Finished,
    }
}

/// Publishes the duration and tracks, and keeps the last lines for the log file.
async fn read_log(stderr: ChildStderr, session: Arc<Session>) -> VecDeque<String> {
    let mut lines = BufReader::new(stderr).split(b'\n');
    let mut reader = InfoReader::default();
    let mut tail = VecDeque::with_capacity(LOG_TAIL_LINES);
    while let Ok(Some(line)) = lines.next_segment().await {
        let line = String::from_utf8_lossy(&line);
        if let Some(info) = reader.read(&line) {
            session.describe(info);
        }
        if tail.len() == LOG_TAIL_LINES {
            tail.pop_front();
        }
        tail.push_back(line.trim_end().to_owned());
    }
    tail
}

#[cfg(test)]
#[path = "proxy_tests.rs"]
mod tests;
