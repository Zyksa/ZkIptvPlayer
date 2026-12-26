//! The only types that carry a playback address to the HTTP client, FFmpeg or VLC.
//!
//! Addresses come from providers and playlists, so they are hostile: a network
//! path would leak the user's Windows credentials, a local path would expose
//! files, and a leading dash would be read as a command-line option.

use reqwest::Url;
use std::fmt;

const MAX_URL_LENGTH: usize = 8 * 1024;
const PROXY_SCHEMES: &[&str] = &["http", "https"];
const VLC_SCHEMES: &[&str] = &["http", "https", "rtmp", "rtsp", "udp", "rtp", "mms"];

/// Extensions we agree to repeat in a local address or to map to a media type.
const KNOWN_EXTENSIONS: &[&str] = &[
    "aac", "avi", "flv", "m2ts", "m3u8", "m4a", "m4s", "m4v", "mkv", "mov", "mp3", "mp4", "mpeg",
    "mpg", "ts", "vtt", "webm", "wmv",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct InvalidUrl;

/// An `http` or `https` address, for the proxy, the HTTP client and FFmpeg.
#[derive(Clone, PartialEq, Eq, Hash)]
pub struct StreamUrl(Url);

/// An address VLC may open. Kept apart from `StreamUrl` so that `rtmp` or `udp`
/// can never reach the proxy.
#[derive(Clone, PartialEq, Eq)]
pub struct VlcUrl(String);

fn parse(raw: &str, schemes: &[&str]) -> Result<Url, InvalidUrl> {
    let raw = raw.trim();
    if raw.len() > MAX_URL_LENGTH || raw.chars().any(char::is_control) {
        return Err(InvalidUrl);
    }
    // Checked before the parser runs: it would accept `http:\\host` and rewrite it.
    let (scheme, rest) = raw.split_once("://").ok_or(InvalidUrl)?;
    let known = schemes
        .iter()
        .any(|allowed| scheme.eq_ignore_ascii_case(allowed));
    if !known || rest.starts_with(['/', '\\']) {
        return Err(InvalidUrl);
    }
    let url = Url::parse(raw).map_err(|_| InvalidUrl)?;
    match url.host_str() {
        Some(host) if !host.is_empty() => Ok(url),
        _ => Err(InvalidUrl),
    }
}

impl StreamUrl {
    pub fn parse(raw: &str) -> Result<Self, InvalidUrl> {
        parse(raw, PROXY_SCHEMES).map(Self)
    }

    /// Resolves a playlist entry against the playlist address.
    pub fn join(&self, reference: &str) -> Result<Self, InvalidUrl> {
        let joined = self.0.join(reference.trim()).map_err(|_| InvalidUrl)?;
        Self::parse(joined.as_str())
    }

    pub fn as_url(&self) -> &Url {
        &self.0
    }

    /// Scheme, host and port only: safe to log, and safe to compute because the
    /// scheme is known (`Url::origin` recurses on nested `blob:` addresses).
    pub fn origin(&self) -> String {
        self.0.origin().ascii_serialization()
    }

    pub fn extension(&self) -> Option<&'static str> {
        let (_, extension) = self.0.path().rsplit_once('.')?;
        KNOWN_EXTENSIONS
            .iter()
            .find(|known| extension.eq_ignore_ascii_case(known))
            .copied()
    }
}

// Playback addresses contain the user's password.
impl fmt::Debug for StreamUrl {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "StreamUrl({})", self.origin())
    }
}

impl VlcUrl {
    pub fn parse(raw: &str) -> Result<Self, InvalidUrl> {
        let url = parse(raw, VLC_SCHEMES)?;
        // VLC reads `udp://@group:port` as "listen to this multicast group", and
        // the parser drops that lone `@`.
        let multicast = matches!(url.scheme(), "udp" | "rtp") && raw.contains("://@");
        let text = if multicast {
            url.as_str().replacen("://", "://@", 1)
        } else {
            url.to_string()
        };
        Ok(Self(text))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for VlcUrl {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("VlcUrl(…)")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DANGEROUS: &[&str] = &[
        r"\\hote\x",
        r"\\127.0.0.1\partage\x.mp4",
        "//hote/x",
        r"C:\x",
        "C:/x.mp4",
        "/etc/passwd",
        "file:///C:/x.mp4",
        "file://hote/partage/x.mp4",
        "tcp://127.0.0.1:14498",
        "tcp://127.0.0.1:14497?listen=1",
        "--option",
        "-i",
        " --extraintf=http",
        "blob:blob:http://a.test/x",
        "gopher://a.test/x",
        "concat:http://a.test/a|C:/b",
        "data:text/html,x",
        "javascript:alert(1)",
        r"http:\\hote\x",
        "http://",
        "http:///x",
        "http://a.test/x\r\nHost: b.test",
        "",
    ];

    #[test]
    fn refuses_every_dangerous_input_for_ffmpeg_and_vlc() {
        for input in DANGEROUS {
            assert_eq!(StreamUrl::parse(input).err(), Some(InvalidUrl), "{input}");
            assert_eq!(VlcUrl::parse(input).err(), Some(InvalidUrl), "{input}");
        }
    }

    #[test]
    fn refuses_deeply_nested_blob_without_overflowing_the_stack() {
        let nested = format!("{}http://a.test/", "blob:".repeat(10_000));
        assert!(StreamUrl::parse(&nested).is_err());
        assert!(VlcUrl::parse(&nested).is_err());
        let short = format!("{}http://a.test/", "blob:".repeat(1_000));
        assert!(StreamUrl::parse(&short).is_err());
    }

    #[test]
    fn keeps_shell_metacharacters_as_data() {
        let raw = "http://a.test/a.mp4?x=1&ver>pwned.txt&rem.mp4";
        let url = StreamUrl::parse(raw).unwrap();
        assert_eq!(url.as_url().query(), Some("x=1&ver%3Epwned.txt&rem.mp4"));
        assert_eq!(
            VlcUrl::parse("http://a.test/a.mp4?x=1&y=2")
                .unwrap()
                .as_str(),
            "http://a.test/a.mp4?x=1&y=2"
        );
    }

    #[test]
    fn only_vlc_accepts_streaming_schemes() {
        for raw in [
            "rtmp://a.test/live",
            "rtsp://a.test/live",
            "udp://239.0.0.1:1234",
            "rtp://239.0.0.1:1234",
            "mms://a.test/live",
        ] {
            assert!(VlcUrl::parse(raw).is_ok(), "{raw}");
            assert!(StreamUrl::parse(raw).is_err(), "{raw}");
        }
        assert_eq!(
            VlcUrl::parse("udp://@239.0.0.1:1234").unwrap().as_str(),
            "udp://@239.0.0.1:1234"
        );
    }

    #[test]
    fn playlist_entries_cannot_leave_http() {
        let base = StreamUrl::parse("https://a.test/live/index.m3u8?token=1").unwrap();
        assert_eq!(
            base.join("seg-1.ts").unwrap().as_url().as_str(),
            "https://a.test/live/seg-1.ts"
        );
        for entry in [
            "file:///C:/x.ts",
            "blob:blob:http://a.test/x",
            "tcp://127.0.0.1:1",
        ] {
            assert!(base.join(entry).is_err(), "{entry}");
        }
    }

    #[test]
    fn debug_output_never_shows_credentials() {
        let url = StreamUrl::parse("http://a.test/live/alice/s3cret/1.ts").unwrap();
        assert_eq!(format!("{url:?}"), "StreamUrl(http://a.test)");
        assert_eq!(url.extension(), Some("ts"));
        let vlc = VlcUrl::parse("http://a.test/live/alice/s3cret/1.ts").unwrap();
        assert!(!format!("{vlc:?}").contains("s3cret"));
    }
}
