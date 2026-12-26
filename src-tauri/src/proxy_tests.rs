use super::*;
use crate::ffmpeg::install::FfmpegManager;
use crate::session::{Phase, Player, StreamRequest, StreamStatus};
use crate::test_support::{ffmpeg, run_ffmpeg, temp_folder, FakeProvider, Reply};
use std::path::Path;
use std::sync::OnceLock;
use std::time::Instant;

const WINDOW: &str = "http://tauri.localhost";

struct Bench {
    player: Player,
    ffmpeg: FfmpegManager,
}

struct Opened {
    id: String,
    url: String,
}

impl Bench {
    fn new() -> Self {
        Self {
            player: Player::new(WINDOW.to_owned()),
            ffmpeg: FfmpegManager::with(None, None),
        }
    }

    async fn open(&self, url: &str, kind: &str, mode: &str, start_at: f64) -> Opened {
        let request: StreamRequest = serde_json::from_value(serde_json::json!({
            "url": url, "kind": kind, "mode": mode, "startAt": start_at, "audioTrack": null,
            "copyAudio": false, "bufferMb": 8, "hardwareDecoding": false,
        }))
        .unwrap();
        let stream = self.player.open(request, &self.ffmpeg).await.unwrap();
        Opened {
            id: stream.session_id,
            url: stream.play_url,
        }
    }

    fn status(&self, stream: &Opened) -> StreamStatus {
        self.player.status(&stream.id).unwrap()
    }

    async fn wait_for(&self, stream: &Opened, phase: Phase) -> StreamStatus {
        for _ in 0..600 {
            let status = self.status(stream);
            if status.phase == phase {
                return status;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("still {:?}", self.status(stream));
    }
}

async fn get(url: &str) -> reqwest::Response {
    reqwest::get(url).await.unwrap()
}

/// Sends exact bytes and returns the whole answer.
async fn send_raw(url: &str, request: &str) -> String {
    let address = url.split('/').nth(2).unwrap();
    let mut socket = TcpStream::connect(address).await.unwrap();
    socket.write_all(request.as_bytes()).await.unwrap();
    let mut answer = Vec::new();
    // A reset after the answer is fine: the server closes without reading the rest.
    let _ = socket.read_to_end(&mut answer).await;
    String::from_utf8_lossy(&answer).into_owned()
}

/// Waits for a condition that depends on sockets closing.
async fn eventually(what: &str, condition: impl Fn() -> bool) {
    for _ in 0..100 {
        if condition() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("never happened: {what}");
}

/// Command lines of running FFmpeg processes that read from this proxy.
fn ffmpeg_processes(play_url: &str) -> usize {
    let proxy = play_url.split('/').nth(2).unwrap();
    #[cfg(windows)]
    let lines = {
        let script = "Get-CimInstance Win32_Process -Filter \"Name='ffmpeg.exe'\" | % CommandLine";
        let output = hidden_command("powershell")
            .args(["-NoProfile", "-Command", script])
            .output()
            .unwrap();
        String::from_utf8_lossy(&output.stdout).into_owned()
    };
    #[cfg(not(windows))]
    let lines: String = std::fs::read_dir("/proc")
        .unwrap()
        .flatten()
        .filter_map(|entry| std::fs::read(entry.path().join("cmdline")).ok())
        .map(|line| String::from_utf8_lossy(&line).replace('\0', " ") + "\n")
        .collect();
    lines
        .lines()
        .filter(|line| line.contains("-protocol_whitelist") && line.contains(proxy))
        .count()
}

/// Seventeen minutes. The brightness of the image gives the second it belongs to.
const FILM_SECONDS: f64 = 1020.0;

fn film(ffmpeg: &Path) -> Arc<Vec<u8>> {
    static FILM: OnceLock<Arc<Vec<u8>>> = OnceLock::new();
    FILM.get_or_init(|| {
        let folder = temp_folder("film");
        let path = folder.join("film.mkv");
        run_ffmpeg(
            ffmpeg,
            &[
                "-f",
                "lavfi",
                "-i",
                "nullsrc=s=64x64:r=5,format=gray,geq=lum='16+mod(floor(T)\\,200)',format=yuv420p",
                "-f",
                "lavfi",
                "-i",
                "sine=440:r=48000",
                "-f",
                "lavfi",
                "-i",
                "sine=880:r=48000",
                "-t",
                "1020",
                "-map",
                "0",
                "-map",
                "1",
                "-map",
                "2",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-crf",
                "1",
                "-g",
                "35",
                "-c:a",
                "ac3",
                "-b:a",
                "192k",
                "-metadata:s:a:0",
                "language=fre",
                "-metadata:s:a:1",
                "language=eng",
                path.to_str().unwrap(),
            ],
        );
        Arc::new(std::fs::read(path).unwrap())
    })
    .clone()
}

fn film_provider(ffmpeg: &Path, bytes_per_second: usize) -> FakeProvider {
    let film = film(ffmpeg);
    FakeProvider::start(move |_| {
        Reply::file("video/x-matroska", film.clone()).throttled(bytes_per_second)
    })
}

/// Second of the film shown by the first image, modulo 200.
fn second_shown(ffmpeg: &Path, video: &[u8], name: &str) -> f64 {
    let folder = temp_folder(name);
    let path = folder.join("part.mp4");
    std::fs::write(&path, video).unwrap();
    let arguments = ["-v", "error", "-i", path.to_str().unwrap()];
    let image = ["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"];
    let (pixels, _) = run_ffmpeg(ffmpeg, &[&arguments[..], &image[..]].concat());
    f64::from(pixels[0]) - 16.0
}

async fn read_bytes(response: &mut reqwest::Response, count: usize) -> Vec<u8> {
    let mut bytes = Vec::new();
    while bytes.len() < count {
        match response.chunk().await.unwrap() {
            Some(chunk) => bytes.extend_from_slice(&chunk),
            None => break,
        }
    }
    bytes
}

// ───── Access ─────

#[tokio::test]
async fn refuses_requests_that_do_not_come_from_the_window() {
    let provider = FakeProvider::start(|_| Reply::bytes("video/mp4", b"film".to_vec()));
    let bench = Bench::new();
    let stream = bench
        .open(&provider.url("/1.mp4"), "vod", "direct", 0.0)
        .await;
    let host = stream.url.split('/').nth(2).unwrap();
    let path = &stream.url[stream.url.find("/s/").unwrap()..];
    let port = host.split(':').nth(1).unwrap();
    let no_token = path.replacen(path.split('/').nth(2).unwrap(), "0", 1);
    let wrong_token = path.replacen(path.split('/').nth(2).unwrap(), &"0".repeat(64), 1);

    let old = "/proxy?url=http%3A%2F%2F192.168.1.1%2F".to_owned();
    for (case, target, headers) in [
        ("no token", "/".to_owned(), format!("Host: {host}\r\n")),
        ("old proxy", old, format!("Host: {host}\r\n")),
        ("short token", no_token, format!("Host: {host}\r\n")),
        ("wrong token", wrong_token, format!("Host: {host}\r\n")),
        (
            "foreign host",
            path.to_owned(),
            "Host: evil.test\r\n".into(),
        ),
        (
            "rebound host",
            path.to_owned(),
            format!("Host: evil.test:{port}\r\n"),
        ),
        (
            "other name",
            path.to_owned(),
            format!("Host: localhost:{port}\r\n"),
        ),
        ("no host", path.to_owned(), String::new()),
        (
            "two hosts",
            path.to_owned(),
            format!("Host: {host}\r\nHost: evil.test\r\n"),
        ),
        (
            "foreign origin",
            path.to_owned(),
            format!("Host: {host}\r\nOrigin: https://evil.test\r\n"),
        ),
        (
            "null origin",
            path.to_owned(),
            format!("Host: {host}\r\nOrigin: null\r\n"),
        ),
    ] {
        let answer = send_raw(
            &stream.url,
            &format!("GET {target} HTTP/1.1\r\n{headers}\r\n"),
        )
        .await;
        assert!(answer.starts_with("HTTP/1.1 403 "), "{case}: {answer}");
    }
    assert_eq!(provider.requests_to("/1.mp4"), 0);

    let accepted = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\nOrigin: {WINDOW}\r\n\r\n");
    let answer = send_raw(&stream.url, &accepted).await;
    assert!(answer.starts_with("HTTP/1.1 200 "), "{answer}");
    assert!(answer.contains("\r\nAccess-Control-Allow-Origin: http://tauri.localhost\r\n"));
    assert!(!answer.contains("Allow-Origin: *"));
}

#[tokio::test]
async fn refuses_malformed_or_endless_requests() {
    let provider = FakeProvider::start(|_| Reply::status(404));
    let bench = Bench::new();
    let stream = bench
        .open(&provider.url("/1.mp4"), "vod", "direct", 0.0)
        .await;
    let long = format!("GET / HTTP/1.1\r\nX: {}\r\n\r\n", "a".repeat(20_000));
    assert!(send_raw(&stream.url, &long)
        .await
        .starts_with("HTTP/1.1 431 "));
    let garbage = send_raw(&stream.url, "hello\r\n\r\n").await;
    assert!(garbage.starts_with("HTTP/1.1 400 "), "{garbage}");

    let start = Instant::now();
    let silent = send_raw(&stream.url, "GET / HTTP/1.1\r\n").await;
    assert!(silent.starts_with("HTTP/1.1 408 "), "{silent}");
    assert!(start.elapsed() < Duration::from_secs(7));
}

#[tokio::test]
async fn never_serves_more_than_32_connections_at_once() {
    let bench = Bench::new();
    let provider = FakeProvider::start(|_| Reply::status(404));
    let stream = bench
        .open(&provider.url("/1.mp4"), "vod", "direct", 0.0)
        .await;
    let address = stream.url.split('/').nth(2).unwrap();
    let mut idle = Vec::new();
    for _ in 0..MAX_CONNECTIONS {
        idle.push(TcpStream::connect(address).await.unwrap());
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    let next = send_raw(&stream.url, "GET / HTTP/1.1\r\nHost: x\r\n\r\n");
    tokio::pin!(next);
    assert!(timeout(Duration::from_secs(1), &mut next).await.is_err());
    idle.clear();
    let answer = timeout(Duration::from_secs(2), next).await.unwrap();
    assert!(answer.starts_with("HTTP/1.1 403 "));
}

// ───── Direct ─────

#[tokio::test]
async fn direct_mode_passes_ranges_through() {
    let film: Arc<Vec<u8>> = Arc::new((0..200u8).collect());
    let served = film.clone();
    let provider =
        FakeProvider::start(move |_| Reply::file("application/octet-stream", served.clone()));
    let bench = Bench::new();
    let stream = bench
        .open(
            &provider.url("/movie/a/b/1.mp4?t=1&u=2"),
            "vod",
            "direct",
            0.0,
        )
        .await;
    assert!(!stream.url.contains("movie"));
    let response = reqwest::Client::new()
        .get(&stream.url)
        .header("Range", "bytes=100-149")
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 206);
    let headers = response.headers().clone();
    assert_eq!(headers["content-type"], "video/mp4");
    assert_eq!(headers["content-range"], "bytes 100-149/200");
    assert_eq!(headers["content-length"], "50");
    assert_eq!(headers["accept-ranges"], "bytes");
    assert_eq!(headers["x-content-type-options"], "nosniff");
    assert!(headers["content-security-policy"]
        .to_str()
        .unwrap()
        .starts_with("sandbox"));
    assert_eq!(response.bytes().await.unwrap(), film[100..150]);
    assert_eq!(provider.requests_to("/movie/a/b/1.mp4?t=1&u=2"), 1);
    assert_eq!(bench.status(&stream).phase, Phase::Streaming);
}

#[tokio::test]
async fn a_remote_page_is_never_served_as_a_page() {
    for content_type in [
        "text/html; charset=utf-8",
        "TEXT/HTML",
        "application/xhtml+xml",
        "image/svg+xml",
        "text/javascript",
    ] {
        let provider = FakeProvider::start(move |request| {
            if request.path == "/index.m3u8" {
                Reply::text(PLAYLIST_TYPE, "#EXTM3U\n#EXTINF:1,\n/page.ts\n")
            } else {
                Reply::text(content_type, "<script>alert(1)</script>")
            }
        });
        let bench = Bench::new();
        let direct = bench
            .open(&provider.url("/page.mp4"), "vod", "direct", 0.0)
            .await;
        let response = get(&direct.url).await;
        assert_eq!(response.status(), 502, "{content_type}");
        assert_eq!(response.text().await.unwrap(), "");
        assert_eq!(
            bench.status(&direct).error,
            Some(StreamError::UNSUPPORTED),
            "{content_type}"
        );

        let hls = bench
            .open(&provider.url("/index.m3u8"), "live", "hls", 0.0)
            .await;
        let playlist = get(&hls.url).await.text().await.unwrap();
        let segment = playlist.lines().last().unwrap();
        let host = hls.url.split('/').nth(2).unwrap();
        let response = get(&format!("http://{host}{segment}")).await;
        assert_eq!(response.status(), 502, "{content_type}");
        assert_eq!(response.text().await.unwrap(), "");
    }
    // A page announced as something else is still not a page.
    let provider = FakeProvider::start(|_| Reply::text("image/jpeg", "<script></script>"));
    let bench = Bench::new();
    let stream = bench.open(&provider.url("/x"), "vod", "direct", 0.0).await;
    let response = get(&stream.url).await;
    assert_eq!(response.headers()["content-type"], BINARY_TYPE);
    assert_eq!(response.headers()["x-content-type-options"], "nosniff");
}

#[tokio::test]
async fn provider_errors_are_reported() {
    let provider = FakeProvider::start(|request| {
        Reply::status(request.path.trim_start_matches('/').parse().unwrap())
    });
    let bench = Bench::new();
    for status in [401, 403, 404, 503] {
        for mode in ["direct", "hls"] {
            let url = provider.url(&format!("/{status}"));
            let stream = bench.open(&url, "vod", mode, 0.0).await;
            assert_eq!(get(&stream.url).await.status(), status);
            let state = bench.status(&stream);
            assert_eq!(state.phase, Phase::Failed);
            assert_eq!(state.error, Some(FetchError::Status(status).into()));
        }
    }
    let stream = bench
        .open("http://127.0.0.1:1/x.mp4", "vod", "direct", 0.0)
        .await;
    assert_eq!(get(&stream.url).await.status(), 502);
    assert_eq!(bench.status(&stream).error, Some(StreamError::NETWORK));
}

#[tokio::test]
async fn a_silent_provider_ends_in_a_timeout() {
    let provider = FakeProvider::start(|_| Reply::silence());
    let bench = Bench::new();
    let stream = bench
        .open(&provider.url("/1.mp4"), "vod", "direct", 0.0)
        .await;
    let start = Instant::now();
    assert_eq!(get(&stream.url).await.status(), 504);
    assert_eq!(bench.status(&stream).error, Some(StreamError::TIMEOUT));
    assert!(start.elapsed() < Duration::from_secs(15));
}

#[tokio::test]
async fn direct_jumps_keep_a_single_connection() {
    let film = Arc::new(vec![7u8; 4_000_000]);
    let provider =
        FakeProvider::start(move |_| Reply::file("video/mp4", film.clone()).throttled(200_000));
    let bench = Bench::new();
    let stream = bench
        .open(&provider.url("/1.mp4"), "vod", "direct", 0.0)
        .await;
    let client = reqwest::Client::new();
    let mut responses = Vec::new();
    for start in [0, 1_000_000, 2_000_000, 3_000_000] {
        let mut response = client
            .get(&stream.url)
            .header("Range", format!("bytes={start}-"))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 206);
        read_bytes(&mut response, 1).await;
        // Kept open on purpose: players close the old connection late.
        responses.push(response);
    }
    eventually("one connection", || provider.open_connections() == 1).await;
    bench.player.close(&stream.id).await;
    eventually("no connection", || provider.open_connections() == 0).await;
}

// ───── HLS ─────

#[tokio::test]
async fn hls_hides_provider_addresses() {
    let provider = FakeProvider::start(|request| {
        match request.path.as_str() {
        "/live/alice/s3cret/1.m3u8" => Reply::redirect("/cdn/master.m3u8?token=abc"),
        "/cdn/master.m3u8?token=abc" => Reply::text(
            "application/x-mpegURL",
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow/index.m3u8\n",
        ),
        "/cdn/low/index.m3u8" => Reply::text(
            PLAYLIST_TYPE,
            "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\n#EXTINF:6,\n1.ts?u=alice\nfile:///C:/x.ts\n",
        ),
        "/cdn/low/1.ts?u=alice" => Reply::bytes("image/png", vec![0x47; 188]),
        "/cdn/low/key.bin" => Reply::bytes("application/octet-stream", vec![1; 16]),
        _ => Reply::status(404),
    }
    });
    let bench = Bench::new();
    let stream = bench
        .open(
            &provider.url("/live/alice/s3cret/1.m3u8"),
            "live",
            "hls",
            0.0,
        )
        .await;
    let root = stream.url[..stream.url.find("/s/").unwrap()].to_owned();

    let master = get(&stream.url).await;
    assert_eq!(master.headers()["content-type"], PLAYLIST_TYPE);
    let master = master.text().await.unwrap();
    let variant = master.lines().last().unwrap();
    let playlist = get(&format!("{root}{variant}")).await.text().await.unwrap();
    for text in [&master, &playlist] {
        assert!(
            !text.contains("alice") && !text.contains("http") && !text.contains("cdn"),
            "{text}"
        );
    }
    let lines: Vec<_> = playlist.lines().collect();
    let segment = get(&format!("{root}{}", lines[3])).await;
    assert_eq!(segment.headers()["content-type"], "video/mp2t");
    assert_eq!(segment.bytes().await.unwrap().len(), 188);
    let key = lines[1].split('"').nth(1).unwrap();
    let key = get(&format!("{root}{key}")).await;
    assert_eq!(key.bytes().await.unwrap().len(), 16);
    assert_eq!(get(&format!("{root}{}", lines[4])).await.status(), 404);
    assert_eq!(bench.status(&stream).phase, Phase::Streaming);
}

#[tokio::test]
async fn refuses_huge_or_fake_playlists() {
    let provider = FakeProvider::start(|request| {
        if request.path == "/huge.m3u8" {
            Reply::endless(PLAYLIST_TYPE, Arc::new(b"#EXTM3U\n".repeat(8192)))
        } else {
            Reply::text(PLAYLIST_TYPE, "not a playlist")
        }
    });
    let bench = Bench::new();
    for path in ["/huge.m3u8", "/fake.m3u8"] {
        let stream = bench.open(&provider.url(path), "live", "hls", 0.0).await;
        assert_eq!(get(&stream.url).await.status(), 502);
        assert_eq!(bench.status(&stream).error, Some(StreamError::UNSUPPORTED));
    }
    assert!(provider.bytes_sent() < 3 * MAX_PLAYLIST_BYTES);
}

// ───── FFmpeg ─────

#[tokio::test]
async fn a_jump_to_15_minutes_is_fast_and_knows_where_it_landed() {
    let Some(ffmpeg) = ffmpeg() else { return };
    // Reading everything up to there would take more than 20 seconds.
    let provider = film_provider(&ffmpeg, 2_000_000);
    let bench = Bench::new();
    for (mode, target) in [("remux", 900.0), ("h264", 903.3), ("remux", 3.0)] {
        let start = Instant::now();
        let stream = bench
            .open(&provider.url("/1.mkv"), "vod", mode, target)
            .await;
        let mut response = get(&stream.url).await;
        assert_eq!(response.status(), 200);
        assert_eq!(response.headers()["content-type"], "video/mp4");
        let video = read_bytes(&mut response, 60_000).await;
        let elapsed = start.elapsed();
        assert!(elapsed < Duration::from_secs(2), "{mode} {elapsed:?}");

        let status = bench.status(&stream);
        assert_eq!(status.phase, Phase::Streaming);
        let landed = status.start_offset_sec.unwrap();
        // Key frames are 7 seconds apart.
        assert!((target - 7.5..=target + 0.1).contains(&landed), "{landed}");
        let shown = second_shown(&ffmpeg, &video, "landed");
        let gap = landed - (landed / 200.0).floor() * 200.0 - shown;
        assert!(gap.abs() < 1.0, "{mode}: shows {shown}, claims {landed}");
        let duration = status.duration_sec.unwrap();
        assert!((duration - FILM_SECONDS).abs() < 1.0, "{duration}");
        let languages: Vec<_> = status
            .audio_tracks
            .iter()
            .map(|track| track.language.as_deref())
            .collect();
        assert_eq!(languages, [Some("fre"), Some("eng")]);
        println!("{mode} {target}s: {elapsed:?}, starts at {landed:.3}, gap {gap:.3}");
    }
}

#[tokio::test]
async fn four_jumps_leave_one_ffmpeg_and_one_connection() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let provider = film_provider(&ffmpeg, 100_000);
    let bench = Bench::new();
    let mut players = Vec::new();
    let mut last = None;
    for target in [100.0, 300.0, 500.0, 700.0] {
        let stream = bench
            .open(&provider.url("/1.mkv"), "vod", "remux", target)
            .await;
        let url = stream.url.clone();
        // Never closed by the player, as when it is busy.
        players.push(tokio::spawn(async move {
            if let Ok(mut response) = reqwest::get(&url).await {
                while let Ok(Some(_)) = response.chunk().await {}
            }
        }));
        tokio::time::sleep(Duration::from_millis(300)).await;
        last = Some(stream);
    }
    let last = last.unwrap();
    bench.wait_for(&last, Phase::Streaming).await;
    let processes = ffmpeg_processes(&last.url);
    println!(
        "after four jumps: {processes} FFmpeg, {} connection, at most {} at any time",
        provider.open_connections(),
        provider.most_open_connections()
    );
    assert_eq!(processes, 1);
    assert_eq!(provider.open_connections(), 1);
    // Also while switching: some subscriptions refuse a second connection.
    assert_eq!(provider.most_open_connections(), 1);
    bench.player.close(&last.id).await;
    assert_eq!(ffmpeg_processes(&last.url), 0);
    eventually("no connection", || provider.open_connections() == 0).await;
}

#[tokio::test]
async fn ffmpeg_stops_when_the_player_leaves_before_the_first_byte() {
    let Some(_) = ffmpeg() else { return };
    let provider = FakeProvider::start(|_| Reply::silence());
    let bench = Bench::new();
    let stream = bench
        .open(&provider.url("/1.ts"), "live", "remux", 0.0)
        .await;
    let waiting = tokio::spawn(reqwest::get(stream.url.clone()));
    eventually("provider reached", || provider.open_connections() == 1).await;
    waiting.abort();
    eventually("provider released", || provider.open_connections() == 0).await;
    bench.wait_for(&stream, Phase::Ended).await;
    assert_eq!(ffmpeg_processes(&stream.url), 0);
}

#[tokio::test]
async fn ffmpeg_failures_say_what_the_provider_answered() {
    let Some(_) = ffmpeg() else { return };
    let provider = FakeProvider::start(|request| match request.path.as_str() {
        "/noise.ts" => Reply::text("video/mp2t", "this is not a video"),
        "/list.ts" => Reply::text(
            "video/mp2t",
            "#EXTM3U\n#EXTINF:1,\nhttp://127.0.0.1:1/x.ts\n",
        ),
        path => Reply::status(path.trim_start_matches('/').parse().unwrap()),
    });
    let bench = Bench::new();
    for (path, error) in [
        ("/403", FetchError::Status(403).into()),
        ("/404", FetchError::Status(404).into()),
        ("/noise.ts", StreamError::UNSUPPORTED),
        ("/list.ts", StreamError::UNSUPPORTED),
    ] {
        let start = Instant::now();
        let stream = bench.open(&provider.url(path), "vod", "remux", 0.0).await;
        assert_eq!(get(&stream.url).await.status(), 502, "{path}");
        let status = bench.status(&stream);
        assert_eq!(status.phase, Phase::Failed, "{path}");
        assert_eq!(status.error, Some(error), "{path}");
        assert!(start.elapsed() < Duration::from_secs(5), "{path}");
    }
}

#[tokio::test]
async fn a_live_channel_plays_without_a_length() {
    let Some(ffmpeg) = ffmpeg() else { return };
    let folder = temp_folder("channel");
    let path = folder.join("channel.ts");
    run_ffmpeg(
        &ffmpeg,
        &[
            "-f",
            "lavfi",
            "-i",
            "testsrc=s=320x180:r=25",
            "-f",
            "lavfi",
            "-i",
            "sine=440",
            "-t",
            "20",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-g",
            "50",
            "-c:a",
            "mp2",
            path.to_str().unwrap(),
        ],
    );
    let channel = Arc::new(std::fs::read(path).unwrap());
    let provider = FakeProvider::start(move |_| {
        Reply::endless("video/mp2t", channel.clone()).throttled(400_000)
    });
    let bench = Bench::new();
    let stream = bench
        .open(&provider.url("/1.ts"), "live", "remux", 1800.0)
        .await;
    let mut response = get(&stream.url).await;
    assert_eq!(read_bytes(&mut response, 30_000).await[4..8], *b"ftyp");
    let status = bench.status(&stream);
    assert_eq!(status.phase, Phase::Streaming);
    assert_eq!(status.duration_sec, None);
    assert_eq!(status.start_offset_sec, Some(0.0));
}

#[tokio::test]
async fn a_replaced_session_no_longer_answers() {
    let provider = FakeProvider::start(|_| Reply::bytes("video/mp4", b"film".to_vec()));
    let bench = Bench::new();
    let first = bench
        .open(&provider.url("/1.mp4"), "vod", "direct", 0.0)
        .await;
    let second = bench
        .open(&provider.url("/2.mp4"), "vod", "direct", 0.0)
        .await;
    assert_eq!(get(&first.url).await.status(), 404);
    assert_eq!(
        bench.player.status(&first.id).unwrap_err(),
        CommandError::new("cancelled")
    );
    // Closing an old session leaves the current one alone.
    bench.player.close(&first.id).await;
    assert_eq!(get(&second.url).await.status(), 200);
}

#[test]
fn reads_only_simple_ranges() {
    for range in ["bytes=0-", "bytes=5-10", "bytes=-500"] {
        assert!(is_byte_range(range), "{range}");
    }
    for range in ["bytes=-", "bytes=0-1,5-6", "items=0-1", "bytes=a-b"] {
        assert!(!is_byte_range(range), "{range}");
    }
}
