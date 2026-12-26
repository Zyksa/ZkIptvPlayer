//! A fake provider on the loopback interface, for tests only.

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Clone, Debug)]
pub struct Request {
    pub path: String,
    headers: Vec<(String, String)>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    }
}

enum Body {
    Bytes(Arc<Vec<u8>>),
    /// Repeats the bytes without announcing a length, like a live channel.
    Endless(Arc<Vec<u8>>),
    /// Accepts the request and never answers.
    Silence,
}

pub struct Reply {
    status: u16,
    headers: Vec<String>,
    body: Body,
    ranges: bool,
    bytes_per_second: Option<usize>,
}

impl Reply {
    fn new(status: u16, body: Body) -> Self {
        Self {
            status,
            headers: Vec::new(),
            body,
            ranges: false,
            bytes_per_second: None,
        }
    }

    pub fn status(status: u16) -> Self {
        Self::new(status, Body::Bytes(Arc::default()))
    }

    pub fn bytes(content_type: &str, body: Vec<u8>) -> Self {
        Self::new(200, Body::Bytes(Arc::new(body)))
            .with_header(&format!("Content-Type: {content_type}"))
    }

    pub fn text(content_type: &str, body: &str) -> Self {
        Self::bytes(content_type, body.as_bytes().to_vec())
    }

    /// A media file that supports `Range`.
    pub fn file(content_type: &str, body: Arc<Vec<u8>>) -> Self {
        let mut reply =
            Self::new(200, Body::Bytes(body)).with_header(&format!("Content-Type: {content_type}"));
        reply.ranges = true;
        reply
    }

    pub fn endless(content_type: &str, body: Arc<Vec<u8>>) -> Self {
        Self::new(200, Body::Endless(body)).with_header(&format!("Content-Type: {content_type}"))
    }

    pub fn redirect(location: &str) -> Self {
        Self::status(302).with_header(&format!("Location: {location}"))
    }

    pub fn silence() -> Self {
        Self::new(200, Body::Silence)
    }

    pub fn with_header(mut self, header: &str) -> Self {
        self.headers.push(header.to_owned());
        self
    }

    pub fn throttled(mut self, bytes_per_second: usize) -> Self {
        self.bytes_per_second = Some(bytes_per_second);
        self
    }
}

#[derive(Default)]
struct Counters {
    open: AtomicUsize,
    most_open: AtomicUsize,
    sent: AtomicUsize,
    requests: Mutex<Vec<Request>>,
}

pub struct FakeProvider {
    address: SocketAddr,
    counters: Arc<Counters>,
}

impl FakeProvider {
    pub fn start(answer: impl Fn(&Request) -> Reply + Send + Sync + 'static) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let counters = Arc::new(Counters::default());
        let answer = Arc::new(answer);
        let shared = counters.clone();
        std::thread::spawn(move || {
            for socket in listener.incoming().flatten() {
                let (answer, counters) = (answer.clone(), shared.clone());
                std::thread::spawn(move || {
                    let _ = serve(socket, &counters, &*answer);
                });
            }
        });
        Self { address, counters }
    }

    pub fn url(&self, path: &str) -> String {
        format!("http://{}{path}", self.address)
    }

    pub fn open_connections(&self) -> usize {
        self.counters.open.load(Ordering::SeqCst)
    }

    pub fn most_open_connections(&self) -> usize {
        self.counters.most_open.load(Ordering::SeqCst)
    }

    pub fn bytes_sent(&self) -> usize {
        self.counters.sent.load(Ordering::SeqCst)
    }

    pub fn requests_to(&self, path: &str) -> usize {
        let requests = self.counters.requests.lock().unwrap();
        requests
            .iter()
            .filter(|request| request.path == path)
            .count()
    }

    pub fn last_request(&self) -> Option<Request> {
        self.counters.requests.lock().unwrap().last().cloned()
    }
}

fn read_request(socket: &mut TcpStream) -> std::io::Result<Request> {
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        socket.read_exact(&mut byte)?;
        head.push(byte[0]);
    }
    let head = String::from_utf8_lossy(&head);
    let mut lines = head.lines();
    let path = lines
        .next()
        .and_then(|line| line.split(' ').nth(1))
        .unwrap_or_default()
        .to_owned();
    let headers = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name.to_ascii_lowercase(), value.trim().to_owned()))
        .collect();
    Ok(Request { path, headers })
}

fn requested_range(request: &Request, length: usize) -> Option<(usize, usize)> {
    let (start, end) = request
        .header("range")?
        .strip_prefix("bytes=")?
        .split_once('-')?;
    let start = start.parse().ok()?;
    let end = end.parse::<usize>().map_or(length, |last| last + 1);
    Some((start, end.min(length)))
}

fn serve(
    mut socket: TcpStream,
    counters: &Arc<Counters>,
    answer: &dyn Fn(&Request) -> Reply,
) -> std::io::Result<()> {
    let request = read_request(&mut socket)?;
    counters.requests.lock().unwrap().push(request.clone());
    // The thread that watches the previous connection may see it leave a little late.
    // Two connections that really overlap are still counted.
    for _ in 0..20 {
        if counters.open.load(Ordering::SeqCst) == 0 {
            break;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    let open = counters.open.fetch_add(1, Ordering::SeqCst) + 1;
    counters.most_open.fetch_max(open, Ordering::SeqCst);
    // Watched apart, so that a departure is seen at once and not at the next write.
    let mut watched = socket.try_clone()?;
    let shared = counters.clone();
    std::thread::spawn(move || {
        let _ = watched.read(&mut [0u8; 1]);
        shared.open.fetch_sub(1, Ordering::SeqCst);
    });
    let reply = answer(&request);
    let mut head = Vec::new();
    let (body, start, end, endless) = match &reply.body {
        Body::Silence => {
            while counters.open.load(Ordering::SeqCst) > 0 {
                std::thread::sleep(Duration::from_millis(20));
            }
            return Ok(());
        }
        Body::Endless(body) => (body.clone(), 0, body.len(), true),
        Body::Bytes(body) => {
            let range = reply
                .ranges
                .then(|| requested_range(&request, body.len()))
                .flatten();
            let (start, end) = range.unwrap_or((0, body.len()));
            if range.is_some() {
                write!(
                    head,
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {start}-{}/{}\r\n",
                    end.saturating_sub(1),
                    body.len()
                )?;
            }
            (body.clone(), start, end, false)
        }
    };
    if head.is_empty() {
        write!(head, "HTTP/1.1 {} Test\r\n", reply.status)?;
    }
    if !endless {
        write!(head, "Content-Length: {}\r\n", end - start)?;
    }
    if reply.ranges {
        head.extend_from_slice(b"Accept-Ranges: bytes\r\n");
    }
    for header in &reply.headers {
        write!(head, "{header}\r\n")?;
    }
    head.extend_from_slice(b"Connection: close\r\n\r\n");
    socket.write_all(&head)?;

    let started = Instant::now();
    let mut sent = 0;
    loop {
        for chunk in body[start..end].chunks(16 * 1024) {
            socket.write_all(chunk)?;
            sent += chunk.len();
            counters.sent.fetch_add(chunk.len(), Ordering::SeqCst);
            if let Some(rate) = reply.bytes_per_second {
                let due = Duration::from_secs_f64(sent as f64 / rate as f64);
                std::thread::sleep(due.saturating_sub(started.elapsed()));
            }
        }
        if !endless {
            break;
        }
    }
    socket.shutdown(std::net::Shutdown::Write)
}

/// An empty folder, unique to one test and deleted at its end.
pub struct TempFolder(PathBuf);

impl std::ops::Deref for TempFolder {
    type Target = Path;

    fn deref(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempFolder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

pub fn temp_folder(name: &str) -> TempFolder {
    let folder = std::env::temp_dir().join(format!("zkplayer-test-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(&folder).unwrap();
    TempFolder(folder)
}

/// FFmpeg from the `PATH`. Tests that need it are skipped when it is missing,
/// unless `ZKPLAYER_REQUIRE_FFMPEG` is set.
pub fn ffmpeg() -> Option<PathBuf> {
    let found = crate::ffmpeg::locate::find_in_path("ffmpeg");
    if found.is_none() {
        assert!(
            std::env::var_os("ZKPLAYER_REQUIRE_FFMPEG").is_none(),
            "FFmpeg is required but missing"
        );
        eprintln!("skipped: FFmpeg is not installed");
    }
    found
}

/// Runs FFmpeg to build or inspect a sample and returns its two outputs.
pub fn run_ffmpeg(ffmpeg: &Path, arguments: &[&str]) -> (Vec<u8>, String) {
    let output = std::process::Command::new(ffmpeg)
        .args(["-hide_banner", "-nostdin", "-y"])
        .args(arguments)
        .output()
        .unwrap();
    let log = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(output.status.success(), "{log}");
    (output.stdout, log)
}
